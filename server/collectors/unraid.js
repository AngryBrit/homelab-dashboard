// unRAID: uses the built-in GraphQL API (unRAID 7.2+, or the Unraid Connect plugin
// on older releases) when UNRAID_URL + UNRAID_API_KEY are set. Each section is a
// separate query so one schema difference between releases doesn't blank the card.
// Without the API, CPU/memory/uptime come from /proc (host values inside Docker)
// and storage from statfs() on bind-mounted shares.
import fs from 'node:fs/promises';
import { request, join } from '../http.js';
import { pct, worst } from '../util.js';

const QUERIES = {
  array: `{ array {
      state
      capacity { kilobytes { free used total } }
      disks { name status }
      parities { name status }
      caches { name status fsSize fsUsed fsFree }
  } }`,
  info: `{ info { cpu { manufacturer brand cores threads } os { hostname uptime } } }`,
  metrics: `{ metrics { cpu { percentTotal } memory { total used percentTotal } } }`,
  notifications: `{ notifications {
      overview { unread { info warning alert total } }
      list(filter: { type: UNREAD, offset: 0, limit: 20 }) { subject description importance timestamp }
  } }`,
  vars: `{ vars { version name } }`,
};

let prevCpu = null;

async function gql(cfg, query) {
  const res = await request(join(cfg.url, '/graphql'), {
    method: 'POST',
    headers: { 'x-api-key': cfg.api_key },
    body: { query },
  });
  const body = res.data;
  if (body?.errors?.length) throw new Error(body.errors[0].message);
  if (!body?.data) throw new Error('Unexpected response from unRAID API');
  return body.data;
}

// ---------- /proc + statfs fallback ----------

async function readProc(procPath) {
  const out = {};
  try {
    const stat = await fs.readFile(`${procPath}/stat`, 'utf8');
    const parts = stat.split('\n')[0].trim().split(/\s+/).slice(1).map(Number);
    const idle = parts[3] + (parts[4] || 0);
    const total = parts.slice(0, 8).reduce((a, b) => a + b, 0);
    if (prevCpu && total > prevCpu.total) {
      out.cpuPercent = (1 - (idle - prevCpu.idle) / (total - prevCpu.total)) * 100;
    }
    prevCpu = { idle, total };
  } catch { /* not Linux, or not mounted */ }

  try {
    const mem = await fs.readFile(`${procPath}/meminfo`, 'utf8');
    const kb = (k) => Number(mem.match(new RegExp(`^${k}:\\s+(\\d+)`, 'm'))?.[1] || 0) * 1024;
    const total = kb('MemTotal');
    const used = total - kb('MemAvailable');
    if (total) out.memory = { total, used, percent: pct(used, total) };
  } catch { /* ignore */ }

  try {
    const up = await fs.readFile(`${procPath}/uptime`, 'utf8');
    out.uptimeSeconds = Number(up.split(' ')[0]);
  } catch { /* ignore */ }

  try {
    const info = await fs.readFile(`${procPath}/cpuinfo`, 'utf8');
    out.cpuModel = info.match(/^model name\s*:\s*(.+)$/m)?.[1]?.trim();
  } catch { /* ignore */ }

  return out;
}

async function defaultStoragePaths() {
  const candidates = [
    { label: 'Array', path: '/host/mnt/user' },
    { label: 'Cache', path: '/host/mnt/cache' },
  ];
  const found = [];
  for (const c of candidates) {
    try { await fs.access(c.path); found.push(c); } catch { /* not mounted */ }
  }
  return found;
}

async function statfsStorage(paths) {
  const out = [];
  for (const { label, path } of paths) {
    try {
      const s = await fs.statfs(path);
      const total = s.blocks * s.bsize;
      const used = (s.blocks - s.bfree) * s.bsize;
      if (total > 0) out.push({ label, used, total, percent: pct(used, total) });
    } catch { /* skip */ }
  }
  return out;
}

// ---------- main ----------

function parseUptime(v) {
  if (v == null) return undefined;
  if (typeof v === 'number' || /^\d+(\.\d+)?$/.test(String(v))) return Number(v);
  const boot = Date.parse(v); // the API reports boot time as an ISO string
  return Number.isNaN(boot) ? undefined : (Date.now() - boot) / 1000;
}

function poolsFromCaches(caches = []) {
  const pools = new Map();
  for (const c of caches) {
    const size = Number(c.fsSize || 0) * 1024; // API reports kilobytes
    if (!size) continue;
    const key = c.name.replace(/\d+$/, '');
    const used = Number(c.fsUsed ?? size / 1024 - Number(c.fsFree || 0)) * 1024;
    if (!pools.has(key) || pools.get(key).total < size) {
      pools.set(key, { label: key.charAt(0).toUpperCase() + key.slice(1), used, total: size, percent: pct(used, size) });
    }
  }
  return [...pools.values()];
}

export async function collectUnraid(cfg) {
  const result = {
    id: 'unraid',
    kind: 'system',
    name: cfg.name,
    icon: 'unraid',
    url: cfg.link,
    storage: [],
    alerts: { count: 0, latest: '' },
    issues: [],
  };
  const issues = [];
  let status = 'online';
  let api = {};

  if (cfg.url && cfg.api_key) {
    const names = Object.keys(QUERIES);
    const settled = await Promise.allSettled(names.map((n) => gql(cfg, QUERIES[n])));
    settled.forEach((s, i) => { if (s.status === 'fulfilled') api[names[i]] = s.value; });
    const core = ['array', 'info', 'notifications'];
    if (core.every((n) => !api[n])) {
      const err = settled.find((s) => s.status === 'rejected')?.reason;
      throw new Error(`unRAID API: ${err?.message || 'no data'}`);
    }
  }

  // Storage
  const arr = api.array?.array;
  if (arr) {
    const kb = arr.capacity?.kilobytes || {};
    const total = Number(kb.total) * 1024;
    const used = Number(kb.used) * 1024;
    if (total) result.storage.push({ label: 'Array', used, total, percent: pct(used, total) });
    result.storage.push(...poolsFromCaches(arr.caches));
    result.arrayState = arr.state;
    if (arr.state && arr.state !== 'STARTED') {
      status = 'warning';
      issues.push(`Array is ${arr.state.toLowerCase().replace(/_/g, ' ')}`);
    }
    const bad = [...(arr.disks || []), ...(arr.parities || []), ...(arr.caches || [])]
      .filter((d) => d.status && !['DISK_OK', 'DISK_NP', 'DISK_NP_DSBL'].includes(d.status));
    for (const d of bad) issues.push(`${d.name}: ${d.status.replace('DISK_', '').toLowerCase()}`);
    if (bad.length) status = 'warning';
  } else {
    const paths = cfg.storage.length ? cfg.storage : await defaultStoragePaths();
    result.storage = await statfsStorage(paths);
  }

  // CPU / memory / uptime
  const proc = await readProc(cfg.procPath);
  const info = api.info?.info;
  const metrics = api.metrics?.metrics;
  result.cpu = {
    percent: metrics?.cpu?.percentTotal ?? proc.cpuPercent,
    model: [info?.cpu?.manufacturer, info?.cpu?.brand].filter(Boolean).join(' ') || proc.cpuModel || '',
  };
  if (metrics?.memory?.total) {
    const total = Number(metrics.memory.total);
    const used = Number(metrics.memory.used);
    result.memory = { total, used, percent: metrics.memory.percentTotal ?? pct(used, total) };
  } else {
    result.memory = proc.memory;
  }
  result.uptimeSeconds = parseUptime(info?.os?.uptime) ?? proc.uptimeSeconds;

  const hostname = api.vars?.vars?.name || info?.os?.hostname;
  const version = api.vars?.vars?.version;
  result.subtitle = ['Storage', hostname, version && `unRAID ${version}`].filter(Boolean).join(' · ');

  // Notifications
  const notes = api.notifications?.notifications;
  if (notes) {
    const unread = notes.overview?.unread || {};
    const count = (unread.alert || 0) + (unread.warning || 0);
    const latest = (notes.list || []).find((n) => n.importance !== 'INFO');
    result.alerts = { count, latest: latest ? latest.subject || latest.description : '' };
    if (count) {
      status = worst(status, 'warning');
      issues.push(latest ? `${latest.subject}${latest.description ? ': ' + latest.description : ''}` : `${count} unread alerts`);
    }
  }

  if (!cfg.api_key) result.hint = 'Add the unRAID address and API key in Settings for array, pool and alert details.';
  result.status = status;
  result.issues = issues;
  return result;
}
