// UniFi Network: live WAN throughput, client counts, hourly WAN history and
// top clients. Works with an API key (UniFi OS / Network 9+) or a local admin
// username and password. Set UNIFI_CONTROLLER=classic for a self-hosted controller.
import { request, cookieHeader } from '../http.js';
import { mbps } from '../util.js';

const session = { cookies: {}, csrf: '' };
let history = { t: 0, data: null };
const HISTORY_TTL = 5 * 60 * 1000;
const knownNames = new Map(); // mac -> friendly name

/** Forget the session, history and client names (after the settings change). */
export function resetUnifi() {
  session.cookies = {};
  session.csrf = '';
  history = { t: 0, data: null };
  lastHistoryNote = null;
  knownNames.clear();
}

const isClassic = (cfg) => cfg.controller === 'classic';
const apiBase = (cfg) => (isClassic(cfg) ? cfg.url : `${cfg.url}/proxy/network`);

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

const hasLogin = (cfg) => Boolean(cfg.username && cfg.password);
const refused = (e) => e?.status === 401 || e?.status === 403;

/** Calls the classic API with the API key, or with a signed-in session when there's no key (or `useSession`). */
async function api(cfg, path, body, { useSession = !cfg.apiKey } = {}) {
  const url = `${apiBase(cfg)}/api/s/${encodeURIComponent(cfg.site)}/${path}`;
  const call = async () => {
    const headers = useSession ? sessionHeaders() : { 'X-API-KEY': cfg.apiKey };
    const res = await request(url, { method: body ? 'POST' : 'GET', body, headers });
    if (res.headers['x-updated-csrf-token']) session.csrf = res.headers['x-updated-csrf-token'];
    return res.data?.data ?? [];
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

// Some UniFi Network versions refuse API keys for the classic stat/report
// endpoints, while everything else works. With a username and password as well,
// the reports are fetched with a signed-in session instead.
async function report(cfg, path, body) {
  try {
    return await api(cfg, path, body);
  } catch (e) {
    if (cfg.apiKey && refused(e) && hasLogin(cfg)) return api(cfg, path, body, { useSession: true });
    throw e;
  }
}

let lastHistoryNote = null;

function historyNoteFor(cfg, hourly, series) {
  if (hourly.status === 'rejected') {
    const e = hourly.reason;
    if (cfg.apiKey && refused(e) && !hasLogin(cfg)) {
      return 'UniFi didn’t let the API key read traffic history. Add a local admin username and password in Settings → UniFi too, and the chart will use those.';
    }
    return `UniFi’s traffic history failed: ${e?.message || e}`;
  }
  return series.length ? null : 'UniFi has no traffic history for this site yet';
}

function clientName(c) {
  return c.name || c.hostname || c.oui || c.mac;
}

async function loadHistory(cfg, stations) {
  const end = Date.now();
  const hourStart = end - 7 * 86400_000;
  const dayStart = end - 86400_000;
  const attrs = ['wan-rx_bytes', 'wan-tx_bytes', 'time'];

  const [hourly, fiveMin, users] = await Promise.allSettled([
    report(cfg, 'stat/report/hourly.site', { attrs, start: hourStart, end }),
    report(cfg, 'stat/report/5minutes.site', { attrs, start: dayStart, end }),
    report(cfg, 'stat/report/hourly.user', { attrs: ['rx_bytes', 'tx_bytes', 'time'], start: dayStart, end }),
  ]);

  const series = (hourly.value || [])
    .map((p) => ({
      t: p.time,
      down: mbps((p['wan-rx_bytes'] || 0) / 3600),
      up: mbps((p['wan-tx_bytes'] || 0) / 3600),
    }))
    .sort((a, b) => a.t - b.t);

  const peak = (fiveMin.value || []).reduce((m, p) => Math.max(m, mbps((p['wan-rx_bytes'] || 0) / 300)), 0);

  // Top clients over the last 24 hours, falling back to bytes since connection.
  let totals = new Map();
  for (const r of users.value || []) {
    const mac = r.user || r.oid;
    if (!mac) continue;
    totals.set(mac, (totals.get(mac) || 0) + (r.rx_bytes || 0) + (r.tx_bytes || 0));
  }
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

  const historyNote = historyNoteFor(cfg, hourly, series);
  if (historyNote && historyNote !== lastHistoryNote) console.warn(`[unifi] ${historyNote}`);
  lastHistoryNote = historyNote;

  return {
    '24h': series.filter((p) => p.t >= dayStart),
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
