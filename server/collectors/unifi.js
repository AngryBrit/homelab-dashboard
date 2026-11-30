// UniFi Network: live WAN throughput, client counts, hourly WAN history and
// top clients. Works with an API key (UniFi OS / Network 9+) or a local admin
// username and password. Set UNIFI_CONTROLLER=classic for a self-hosted controller.
//
// History comes from one of two places. Up to Network 10 it's the classic
// stat/report endpoints. Network 11 moved it to a new statistics engine under
// /v2/api/stats, and the classic reports now answer with no data at all.
// /v2/api/stats/source says which one the controller uses (MODERN or LEGACY).
import { request, cookieHeader } from '../http.js';
import { mbps } from '../util.js';

const session = { cookies: {}, csrf: '' };
let history = { t: 0, data: null };
const HISTORY_TTL = 5 * 60 * 1000;
const SOURCE_TTL = 60 * 60 * 1000;
const knownNames = new Map(); // mac -> friendly name
let statsSource = { t: 0, value: null }; // 'MODERN' | 'LEGACY' | null (couldn't tell)
let siteUuid = null;
let lastHistoryNote = null;

/** Forget the session, history and client names (after the settings change). */
export function resetUnifi() {
  session.cookies = {};
  session.csrf = '';
  history = { t: 0, data: null };
  statsSource = { t: 0, value: null };
  siteUuid = null;
  lastHistoryNote = null;
  knownNames.clear();
}

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const isClassic = (cfg) => cfg.controller === 'classic';
const networkBase = (cfg) => (isClassic(cfg) ? cfg.url : `${cfg.url}/proxy/network`);
const hasLogin = (cfg) => Boolean(cfg.username && cfg.password);
const refused = (e) => e?.status === 401 || e?.status === 403;

async function login(cfg) {
  if (!cfg.username || !cfg.password) throw new Error('Set UNIFI_API_KEY or UNIFI_USERNAME and UNIFI_PASSWORD');
  const res = await request(`${cfg.url}${isClassic(cfg) ? '/api/login' : '/api/auth/login'}`, {
    method: 'POST',
    body: { username: cfg.username, password: cfg.password, remember: true },
  }).catch((e) => {
    if (e.status === 400 || e.status === 401 || e.status === 403) {
      throw new Error('UniFi rejected the username and password. Use a local admin account without two-factor authentication');
    }
    throw e;
  });
  session.cookies = res.cookies;
  session.csrf = res.headers['x-csrf-token'] || res.headers['x-updated-csrf-token'] || '';
}

function sessionHeaders() {
  const h = { Cookie: cookieHeader(session.cookies) };
  if (session.csrf) h['X-CSRF-Token'] = session.csrf;
  return h;
}

/** One request with the API key, or with a signed-in session when there's no key (or `useSession`). */
async function send(cfg, url, body, useSession) {
  const call = async () => {
    const headers = useSession ? sessionHeaders() : { 'X-API-KEY': cfg.apiKey };
    const res = await request(url, { method: body ? 'POST' : 'GET', body, headers });
    if (res.headers['x-updated-csrf-token']) session.csrf = res.headers['x-updated-csrf-token'];
    return res.data;
  };
  if (useSession && !Object.keys(session.cookies).length) await login(cfg);
  try {
    return await call();
  } catch (e) {
    if (useSession && refused(e)) {
      await login(cfg);
      return call();
    }
    throw e;
  }
}

/** The classic site API: /api/s/<site>/<path>. Returns the `data` list. */
async function api(cfg, path, body, { useSession = !cfg.apiKey } = {}) {
  const data = await send(cfg, `${networkBase(cfg)}/api/s/${encodeURIComponent(cfg.site)}/${path}`, body, useSession);
  return data?.data ?? [];
}

/** The v2 API: /v2/api/<path>. Returns the body as sent. */
function v2(cfg, path, { useSession = !cfg.apiKey } = {}) {
  return send(cfg, `${networkBase(cfg)}/v2/api/${path}`, undefined, useSession);
}

// Some UniFi Network versions refuse API keys for the history endpoints, while
// everything else works. With a username and password as well, history is
// fetched with a signed-in session instead.
async function keyThenLogin(cfg, run) {
  try {
    return await run({});
  } catch (e) {
    if (cfg.apiKey && refused(e) && hasLogin(cfg)) return run({ useSession: true });
    throw e;
  }
}

function clientName(c) {
  return c.name || c.hostname || c.oui || c.mac;
}

/** Which statistics engine the controller uses. Older controllers have no /stats/source at all. */
async function getStatsSource(cfg) {
  if (Date.now() - statsSource.t < SOURCE_TTL) return statsSource.value;
  let value = null;
  try {
    const body = await keyThenLogin(cfg, (o) => v2(cfg, 'stats/source', o));
    const raw = Array.isArray(body) ? body[0] : typeof body === 'object' && body ? body.source ?? body.data : body;
    value = typeof raw === 'string' ? raw.toUpperCase() : null;
  } catch (e) {
    if (e.status === 404) value = 'LEGACY';
  }
  statsSource = { t: Date.now(), value };
  return value;
}

// ---------- Network 10 and earlier: stat/report ----------

async function legacyHistory(cfg, end) {
  const attrs = ['wan-rx_bytes', 'wan-tx_bytes', 'time'];
  const report = (path, body) => keyThenLogin(cfg, (o) => api(cfg, path, body, o));
  const [hourly, fiveMin, users] = await Promise.allSettled([
    report('stat/report/hourly.site', { attrs, start: end - 7 * DAY, end }),
    report('stat/report/5minutes.site', { attrs, start: end - DAY, end }),
    report('stat/report/hourly.user', { attrs: ['rx_bytes', 'tx_bytes', 'time'], start: end - DAY, end }),
  ]);
  const totals = new Map();
  for (const r of users.value || []) {
    const mac = r.user || r.oid;
    if (mac) totals.set(mac, (totals.get(mac) || 0) + (r.rx_bytes || 0) + (r.tx_bytes || 0));
  }
  return {
    hourly: hourly.status === 'fulfilled'
      ? { points: hourly.value.map((p) => ({ t: p.time, rx: p['wan-rx_bytes'] || 0, tx: p['wan-tx_bytes'] || 0 })) }
      : { error: hourly.reason },
    fiveMinRx: (fiveMin.value || []).map((p) => p['wan-rx_bytes'] || 0),
    totals,
  };
}

// ---------- Network 11: /v2/api/stats ----------

/** The statistics engine keys its rows by the site's UUID, which the site's `self` record carries. */
async function getSiteUuid(cfg) {
  if (siteUuid) return siteUuid;
  try {
    const [self] = await keyThenLogin(cfg, (o) => api(cfg, 'self', undefined, o));
    siteUuid = typeof self?.site_id === 'string' ? self.site_id : null;
  } catch { /* with one site, every row is ours anyway */ }
  return siteUuid;
}

/**
 * Series points for one schema. period sets the bucket size: DAY gives
 * 5-minute points, WEEK hourly ones. Points are { timestamp, rxBytes, txBytes, ... }.
 */
async function seriesRows(cfg, schema, period, end, projection) {
  const q = `schema=${schema}&period=${period}&end=${end}${projection ? `&projection=${projection}` : ''}`;
  const body = await keyThenLogin(cfg, (o) => v2(cfg, `stats/recent/series?${q}`, o));
  const rows = (Array.isArray(body) ? body : body?.data || []).filter((r) => r && typeof r === 'object');
  const site = await getSiteUuid(cfg);
  const mine = site ? rows.filter((r) => !r.siteId || r.siteId === site) : rows;
  return mine;
}

/** Add up the points of every row by timestamp (a site can have more than one WAN). */
function sumByTime(rows, since, end) {
  const byTime = new Map();
  for (const row of rows) {
    for (const p of row.series || []) {
      if (!Number.isFinite(p?.timestamp) || p.timestamp < since || p.timestamp >= end) continue;
      const acc = byTime.get(p.timestamp) || { t: p.timestamp, rx: 0, tx: 0 };
      acc.rx += Number(p.rxBytes) || 0;
      acc.tx += Number(p.txBytes) || 0;
      byTime.set(p.timestamp, acc);
    }
  }
  return [...byTime.values()];
}

async function modernHistory(cfg, end) {
  const [week, day, clients] = await Promise.allSettled([
    seriesRows(cfg, 'wanBySite', 'WEEK', end),
    seriesRows(cfg, 'wanBySite', 'DAY', end),
    seriesRows(cfg, 'activityBySiteByClient', 'DAY', end, 'values(rxBytes,txBytes)'),
  ]);
  const totals = new Map();
  for (const row of clients.value || []) {
    const mac = typeof row.clientId === 'string' ? row.clientId.toLowerCase() : null;
    if (!mac) continue;
    const bytes = (row.series || [])
      .filter((p) => p?.timestamp >= end - DAY)
      .reduce((a, p) => a + (Number(p.rxBytes) || 0) + (Number(p.txBytes) || 0), 0);
    if (bytes) totals.set(mac, (totals.get(mac) || 0) + bytes);
  }
  return {
    hourly: week.status === 'fulfilled' ? { points: sumByTime(week.value, end - 7 * DAY, end) } : { error: week.reason },
    fiveMinRx: day.status === 'fulfilled' ? sumByTime(day.value, end - DAY, end).map((p) => p.rx) : [],
    totals,
  };
}

function historyNoteFor(cfg, hourly, modern) {
  if (hourly.error) {
    const e = hourly.error;
    if (refused(e) && cfg.apiKey && !hasLogin(cfg)) {
      return 'UniFi didn’t let the API key read traffic history. Add a local admin username and password in Settings → UniFi too, and the chart will use those.';
    }
    if (refused(e) && modern) {
      return 'UniFi Network 11 only shows traffic history to accounts with Full Admin access to Network. Check the account’s role in UniFi OS.';
    }
    return `UniFi’s traffic history failed: ${e?.message || e}`;
  }
  if (hourly.points.length) return null;
  return modern
    ? 'UniFi’s statistics engine has no traffic history for this site yet'
    : 'UniFi has no traffic history for this site yet';
}

async function loadHistory(cfg, stations) {
  const end = Date.now();
  const source = await getStatsSource(cfg);
  let modern = source === 'MODERN';
  let h = modern ? await modernHistory(cfg, end) : await legacyHistory(cfg, end);
  // Couldn't tell which engine it is (often because /stats/source was refused),
  // and the classic reports were empty: try the new one, and report its error if it fails.
  if (source === null && !h.hourly.error && !h.hourly.points.length) {
    const m = await modernHistory(cfg, end).catch(() => null);
    if (m && (m.hourly.error || m.hourly.points.length)) { h = m; modern = true; }
  }

  const series = (h.hourly.points || [])
    .map((p) => ({ t: p.t, down: mbps(p.rx / 3600), up: mbps(p.tx / 3600) }))
    .sort((a, b) => a.t - b.t);
  const peak = h.fiveMinRx.reduce((m, rx) => Math.max(m, mbps(rx / 300)), 0);

  // Top clients over the last 24 hours, falling back to bytes since connection.
  let totals = h.totals;
  let topWindow = 'Last 24 hours';
  if (!totals.size) {
    totals = new Map(stations.map((s) => [s.mac, (s.rx_bytes || 0) + (s.tx_bytes || 0)]));
    topWindow = 'Since connected';
  }
  const missing = [...totals.keys()].filter((m) => !knownNames.has(m));
  if (missing.length) {
    try {
      for (const u of await api(cfg, 'rest/user')) knownNames.set(u.mac, clientName(u));
    } catch { /* names fall back to MAC */ }
  }
  const topClients = [...totals.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([mac, bytes]) => ({ name: knownNames.get(mac) || mac, bytes }));

  const historyNote = historyNoteFor(cfg, h.hourly, modern);
  if (historyNote && historyNote !== lastHistoryNote) console.warn(`[unifi] ${historyNote}`);
  lastHistoryNote = historyNote;

  return {
    '24h': series.filter((p) => p.t >= end - DAY),
    '7d': series,
    peak,
    topClients,
    topWindow,
    historyNote,
  };
}

export async function collectUnifi(cfg) {
  const [health, stations] = await Promise.all([api(cfg, 'stat/health'), api(cfg, 'stat/sta').catch(() => [])]);
  for (const s of stations) knownNames.set(s.mac, clientName(s));

  const sub = (name) => health.find((h) => h.subsystem === name) || {};
  const wan = sub('wan');
  const www = sub('www');
  const lan = sub('lan');
  const wlan = sub('wlan');

  if (!history.data || Date.now() - history.t > HISTORY_TTL) {
    history = { t: Date.now(), data: await loadHistory(cfg, stations) };
  }

  const wired = lan.num_user ?? stations.filter((s) => s.is_wired).length;
  const wifi = wlan.num_user ?? stations.filter((s) => !s.is_wired).length;
  const issues = [];
  let status = 'online';
  if (wan.status && wan.status !== 'ok') { status = 'warning'; issues.push(`WAN status: ${wan.status}`); }
  if (www.status && www.status !== 'ok') { status = 'warning'; issues.push(`Internet status: ${www.status}`); }

  return {
    id: 'unifi',
    kind: 'unifi',
    name: 'UniFi',
    subtitle: cfg.name || wan.gw_name || 'UniFi gateway',
    icon: 'unifi',
    url: cfg.link,
    status,
    issues,
    now: {
      down: mbps(wan['rx_bytes-r'] ?? www['rx_bytes-r']),
      up: mbps(wan['tx_bytes-r'] ?? www['tx_bytes-r']),
    },
    peak: history.data.peak,
    wan: {
      up: (wan.status || 'ok') === 'ok',
      uptimeSeconds: www.uptime ?? wan['gw_system-stats']?.uptime,
      latency: www.latency,
    },
    clients: { total: wired + wifi, wired, wifi },
    history: { '24h': history.data['24h'], '7d': history.data['7d'] },
    historyNote: history.data.historyNote,
    topClients: history.data.topClients,
    topWindow: history.data.topWindow,
  };
}
