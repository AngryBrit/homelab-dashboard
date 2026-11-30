// Network & security: Authentik, Cloudflare Tunnel (cloudflared metrics) and HTTP checks.
import { getJson, request, join } from '../http.js';
import { card, num } from '../util.js';

const DAY = 86400_000;

// ---------- Authentik ----------

export async function collectAuthentik(cfg) {
  const get = (p) => getJson(join(cfg.url, p), { headers: { Authorization: `Bearer ${cfg.token}` } });
  const [users, outposts, failed, version] = await Promise.all([
    get('/api/v3/core/users/?is_active=true&page_size=100'),
    get('/api/v3/outposts/instances/?page_size=1'),
    get('/api/v3/events/events/?action=login_failed&ordering=-created&page_size=100').catch(() => null),
    get('/api/v3/admin/version/').catch(() => null),
  ]);
  const people = (users?.results || []).filter((u) => !String(u.type || 'internal').includes('service_account'));
  const userCount = (users?.pagination?.count ?? 0) > 100 ? users.pagination.count : people.length;
  const since = Date.now() - DAY;
  const failedCount = failed ? failed.results.filter((e) => new Date(e.created).getTime() >= since).length : null;
  const outdated = Boolean(version?.outdated);
  const text = outdated ? `Update available: ${version.version_latest}` : 'Up to date';

  return card({
    id: 'authentik',
    name: 'Authentik',
    subtitle: ['SSO', version?.version_current].filter(Boolean).join(' · '),
    icon: 'authentik',
    url: cfg.link,
    status: outdated ? 'warning' : 'online',
    stats: [
      { value: num(userCount), label: 'Users' },
      { value: num(outposts?.pagination?.count ?? 0), label: 'Outposts' },
      { value: failedCount == null ? '—' : num(failedCount), label: 'Failed (24 h)' },
    ],
    note: { text, level: outdated ? 'warn' : 'ok' },
    issues: outdated ? [`Authentik: ${text}`] : [],
  });
}

// ---------- Cloudflare Tunnel ----------
// Reads cloudflared's Prometheus endpoint (run cloudflared with --metrics 0.0.0.0:2000).

const cfSamples = [];

export function resetCloudflared() {
  cfSamples.length = 0;
}

function metric(text, name) {
  let total = null;
  const re = new RegExp(`^${name}(\\{[^}]*\\})?\\s+([0-9.eE+-]+)`, 'gm');
  for (const m of text.matchAll(re)) total = (total || 0) + Number(m[2]);
  return total;
}

export async function collectCloudflared(cfg) {
  const { data: text } = await request(cfg.metricsUrl, { raw: true, headers: { Accept: 'text/plain' } });
  const edges = metric(text, 'cloudflared_tunnel_ha_connections') ?? 0;
  const total = metric(text, 'cloudflared_tunnel_total_requests') ?? 0;
  const errors = metric(text, 'cloudflared_tunnel_request_errors') ?? 0;
  const version = text.match(/^build_info\{[^}]*version="([^"]+)"/m)?.[1];

  const now = Date.now();
  const prev = cfSamples[cfSamples.length - 1];
  cfSamples.push({ t: now, total, errors });
  while (cfSamples.length && cfSamples[0].t < now - DAY) cfSamples.shift();

  let perMin = null;
  if (prev && total >= prev.total && now > prev.t) perMin = (total - prev.total) / ((now - prev.t) / 60000);
  const first = cfSamples[0];
  const errors24 = errors >= first.errors ? errors - first.errors : errors;

  const healthy = edges > 0;
  const text2 = healthy ? `Healthy · ${edges} edge connection${edges === 1 ? '' : 's'}` : 'Tunnel has no edge connections';
  return card({
    id: 'cloudflared',
    name: 'Cloudflare',
    subtitle: ['Tunnel', version].filter(Boolean).join(' · '),
    icon: 'cloudflare',
    url: cfg.link,
    status: healthy ? 'online' : 'offline',
    stats: [
      { value: num(edges), label: 'Edges' },
      { value: perMin == null ? '—' : perMin.toFixed(1), label: 'Req/min' },
      { value: num(errors24), label: 'Errors' },
    ],
    note: { text: text2, level: healthy ? 'ok' : 'error' },
    issues: healthy ? [] : [text2],
  });
}

// ---------- HTTP checks ----------

const checkHistory = new Map(); // id -> [{ t, up }]

/** Forget uptime history, for every check or only ids starting with `prefix`. */
export function resetChecks(prefix = '') {
  for (const id of [...checkHistory.keys()]) if (id.startsWith(prefix)) checkHistory.delete(id);
}

export async function collectCheck(check) {
  const started = performance.now();
  let status = 0;
  let error = '';
  try {
    const res = await request(check.url, { raw: true, headers: { Accept: '*/*' }, timeout: 8000 });
    status = res.status;
  } catch (e) {
    status = e.status || 0;
    error = e.message;
  }
  const latency = Math.round(performance.now() - started);
  // 401/403 still means the service answered; it just wants a login.
  const up = status > 0 && (status < 400 || status === 401 || status === 403);

  const hist = checkHistory.get(check.id) || [];
  hist.push({ t: Date.now(), up });
  while (hist.length && hist[0].t < Date.now() - DAY) hist.shift();
  checkHistory.set(check.id, hist);
  const uptime = (hist.filter((h) => h.up).length / hist.length) * 100;
  const uptimeText = Number.isInteger(uptime) ? String(uptime) : uptime.toFixed(1);

  return card({
    id: check.id,
    name: check.name,
    subtitle: 'HTTP check',
    icon: check.icon || check.name.toLowerCase().replace(/\s+/g, '-'),
    url: check.url,
    status: up ? 'online' : 'offline',
    stats: [
      { value: up ? num(latency) : '—', unit: up ? 'ms' : '', label: 'Latency' },
      { value: status ? String(status) : '—', label: 'Status' },
      { value: uptimeText, unit: '%', label: 'Uptime' },
    ],
    note: up ? undefined : { text: error || `HTTP ${status}`, level: 'error' },
    issues: up ? [] : [`${check.name}: ${error || `HTTP ${status}`}`],
  });
}
