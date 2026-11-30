// Running apps: Docker Engine API over the mounted socket (or a socket proxy via
// DOCKER_HOST=tcp://host:2375). Update status comes from unRAID's own update
// checker file, so it matches what the unRAID Docker tab shows.
import fs from 'node:fs/promises';
import { getJson } from '../http.js';

const prevNet = new Map(); // container id -> { rx, tx, t }

function dockerGet(cfg, path) {
  if (cfg.host.startsWith('unix://')) {
    return getJson(`http://docker${path}`, { socketPath: cfg.host.slice('unix://'.length), timeout: 15_000 });
  }
  return getJson(cfg.host.replace(/^tcp:/, 'http:').replace(/\/+$/, '') + path, { timeout: 15_000 });
}

function normaliseImage(image = '') {
  const name = image.split('@')[0];
  const last = name.split('/').pop();
  return last.includes(':') ? name : `${name}:latest`;
}

async function readUpdateStatus(file) {
  try {
    const raw = JSON.parse(await fs.readFile(file, 'utf8'));
    const map = new Map();
    for (const [image, v] of Object.entries(raw)) map.set(normaliseImage(image), v);
    return map;
  } catch {
    return null; // file not mounted: show "—" in the version column
  }
}

function updateAvailable(entry) {
  if (!entry) return null;
  if (entry.local && entry.remote) return entry.local !== entry.remote;
  if (entry.status === 'false') return true;
  if (entry.status === 'true') return false;
  return null;
}

function cpuPercent(s) {
  const cpuDelta = (s.cpu_stats?.cpu_usage?.total_usage ?? 0) - (s.precpu_stats?.cpu_usage?.total_usage ?? 0);
  const sysDelta = (s.cpu_stats?.system_cpu_usage ?? 0) - (s.precpu_stats?.system_cpu_usage ?? 0);
  if (cpuDelta <= 0 || sysDelta <= 0) return 0;
  return (cpuDelta / sysDelta) * 100; // share of the whole host, 0-100
}

function memoryUsed(s) {
  const m = s.memory_stats || {};
  const cache = m.stats?.inactive_file ?? m.stats?.total_inactive_file ?? m.stats?.cache ?? 0;
  return Math.max(0, (m.usage ?? 0) - cache);
}

function netRates(id, s) {
  const nets = s.networks ? Object.values(s.networks) : null;
  if (!nets?.length) return { rx: null, tx: null };
  const rx = nets.reduce((a, n) => a + (n.rx_bytes || 0), 0);
  const tx = nets.reduce((a, n) => a + (n.tx_bytes || 0), 0);
  const now = Date.now();
  const prev = prevNet.get(id);
  prevNet.set(id, { rx, tx, t: now });
  if (!prev || now <= prev.t || rx < prev.rx) return { rx: 0, tx: 0 };
  const secs = (now - prev.t) / 1000;
  return { rx: (rx - prev.rx) / secs, tx: (tx - prev.tx) / secs };
}

export async function collectDocker(cfg) {
  const [list, updates] = await Promise.all([
    dockerGet(cfg, '/containers/json?all=1'),
    readUpdateStatus(cfg.updateStatusFile),
  ]);

  const hide = new Set(cfg.hide.map((h) => h.toLowerCase()));
  const wanted = list
    .map((c) => ({ ...c, name: (c.Names?.[0] || c.Id.slice(0, 12)).replace(/^\//, '') }))
    .filter((c) => !hide.has(c.name.toLowerCase()))
    .filter((c) => cfg.showStopped || c.State === 'running');

  const containers = await Promise.all(
    wanted.map(async (c) => {
      const base = {
        name: c.name,
        image: c.Image,
        state: c.State,
        statusText: c.Status,
        icon: c.Labels?.['net.unraid.docker.icon'] || '',
        webui: c.Labels?.['net.unraid.docker.webui'] || '',
        update: updates ? updateAvailable(updates.get(normaliseImage(c.Image))) : null,
      };
      if (c.State !== 'running') return { ...base, cpu: 0, mem: 0, rx: null, tx: null };
      try {
        const s = await dockerGet(cfg, `/containers/${c.Id}/stats?stream=false`);
        const { rx, tx } = netRates(c.Id, s);
        return { ...base, cpu: cpuPercent(s), mem: memoryUsed(s), rx, tx };
      } catch {
        return { ...base, cpu: null, mem: null, rx: null, tx: null };
      }
    }),
  );

  containers.sort((a, b) => (b.state === 'running') - (a.state === 'running') || (b.mem || 0) - (a.mem || 0));
  const running = containers.filter((c) => c.state === 'running');
  const withUpdates = containers.filter((c) => c.update === true).map((c) => c.name);

  return {
    id: 'docker',
    kind: 'docker',
    name: 'Running apps',
    status: 'online',
    containers,
    running: running.length,
    updates: withUpdates,
    updateStatusKnown: Boolean(updates),
    totals: {
      cpu: running.reduce((a, c) => a + (c.cpu || 0), 0),
      mem: running.reduce((a, c) => a + (c.mem || 0), 0),
    },
    issues: withUpdates.map((n) => `${n}: update available`),
  };
}
