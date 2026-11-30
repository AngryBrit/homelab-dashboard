// Usenet clients: SABnzbd (API with an API key) and NZBGet (JSON-RPC with
// the control username and password). Neither keeps a session between polls.
import { request, join } from '../http.js';
import { card, fmtBytes, fmtRate, num, plural } from '../util.js';

const DAY_MS = 86_400_000;
const MiB = 1024 * 1024;

/**
 * The card both clients share.
 * { rate (bytes/s), leftBytes, queued, paused, current: { name, percent } | null,
 *   failed: [{ name, time (ms) }], version }
 */
function usenetCard(base, { rate, leftBytes, queued, paused, current, failed, version }) {
  const speed = fmtRate(paused ? 0 : rate);
  const left = fmtBytes(leftBytes);
  const recent = failed.filter((f) => Date.now() - f.time < DAY_MS).sort((a, b) => b.time - a.time);

  let note;
  if (recent.length) note = { text: `Failed: ${recent[0].name}`, level: 'warn' };
  else if (paused) note = { text: queued ? 'Queue paused' : 'Paused', level: 'warn' };
  else if (!current) note = { text: queued ? 'Waiting to download' : 'Queue empty', level: 'idle' };

  return card({
    ...base,
    subtitle: version ? `Usenet · v${version}` : 'Usenet',
    status: recent.length ? 'warning' : 'online',
    statusText: paused ? 'Paused' : undefined,
    stats: [
      { value: speed.value, unit: speed.unit, label: 'Speed' },
      { value: left.value, unit: left.unit, label: 'Left' },
      { value: num(queued), label: 'In queue' },
      { value: num(recent.length), label: 'Failed (24 h)' },
    ],
    progress: current && !paused ? { label: current.name, percent: current.percent } : undefined,
    note,
    issues: recent.length
      ? [`${base.name}: ${plural(recent.length, 'download')} failed in the last 24 hours, most recently ${recent[0].name}`]
      : [],
  });
}

// ---------- SABnzbd ----------

async function sabGet(cfg, mode, extra = {}) {
  const params = new URLSearchParams({ mode, output: 'json', apikey: cfg.api_key, ...extra });
  const { data } = await request(join(cfg.url, `/api?${params}`));
  // A wrong key still answers 200, with { status: false, error } or plain text.
  const error = data?.status === false ? data.error : typeof data === 'string' && /^error/i.test(data) ? data.replace(/^error:\s*/i, '') : null;
  if (error) {
    throw new Error(/api key/i.test(error) ? 'SABnzbd rejected the API key' : `SABnzbd: ${error.trim()}`);
  }
  if (typeof data !== 'object' || !data) throw new Error(`SABnzbd didn’t answer with its API (${new URL(cfg.url).host})`);
  return data;
}

export async function collectSabnzbd(cfg) {
  const [{ queue = {} }, history] = await Promise.all([
    sabGet(cfg, 'queue', { limit: '20' }),
    sabGet(cfg, 'history', { limit: '30' }).catch(() => null), // optional: don't fail the card over it
  ]);
  const slots = queue.slots || [];
  const active = slots.find((s) => /downloading/i.test(s.status));
  return usenetCard(
    { id: 'sabnzbd', name: 'SABnzbd', icon: 'sabnzbd', url: cfg.link },
    {
      rate: Number(queue.kbpersec || 0) * 1024,
      leftBytes: Number(queue.mbleft || 0) * MiB,
      queued: Number(queue.noofslots_total ?? queue.noofslots ?? slots.length),
      paused: Boolean(queue.paused),
      current: active ? { name: active.filename, percent: Number(active.percentage) || 0 } : null,
      failed: (history?.history?.slots || [])
        .filter((h) => h.status === 'Failed')
        .map((h) => ({ name: h.name, time: Number(h.completed) * 1000 })),
      version: queue.version,
    },
  );
}

// ---------- NZBGet ----------

let rpcId = 0;

async function nzbgetCall(cfg, method, params = []) {
  const headers = {};
  if (cfg.username) headers.Authorization = `Basic ${Buffer.from(`${cfg.username}:${cfg.password || ''}`).toString('base64')}`;
  const { data } = await request(join(cfg.url, '/jsonrpc'), { method: 'POST', headers, body: { method, params, id: ++rpcId } });
  if (data?.error) throw new Error(`NZBGet: ${data.error.message || data.error}`);
  if (!data || typeof data !== 'object' || !('result' in data)) throw new Error(`NZBGet didn’t answer with its API (${new URL(cfg.url).host})`);
  return data.result;
}

// listgroups statuses while files are still being fetched.
const NZBGET_DOWNLOADING = ['DOWNLOADING', 'FETCHING'];

export async function collectNzbget(cfg) {
  const [status, groups, history, version] = await Promise.all([
    nzbgetCall(cfg, 'status'),
    nzbgetCall(cfg, 'listgroups', [0]),
    nzbgetCall(cfg, 'history', [false]).catch(() => []),
    nzbgetCall(cfg, 'version').catch(() => null),
  ]);
  const active = (groups || []).find((g) => NZBGET_DOWNLOADING.includes(g.Status));
  const size = (g, key) => Number(g[`${key}MB`] ?? 0);
  return usenetCard(
    { id: 'nzbget', name: 'NZBGet', icon: 'nzbget', url: cfg.link },
    {
      rate: Number(status.DownloadRate || 0),
      leftBytes: Number(status.RemainingSizeMB || 0) * MiB,
      queued: (groups || []).length,
      paused: Boolean(status.DownloadPaused),
      current: active
        ? {
          name: active.NZBName,
          percent: size(active, 'FileSize') ? ((size(active, 'FileSize') - size(active, 'RemainingSize')) / size(active, 'FileSize')) * 100 : 0,
        }
        : null,
      failed: (history || [])
        .filter((h) => String(h.Status || '').startsWith('FAILURE'))
        .map((h) => ({ name: h.Name, time: Number(h.HistoryTime) * 1000 })),
      version,
    },
  );
}
