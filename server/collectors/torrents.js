// Torrent clients: Deluge (Web UI JSON-RPC) and qBittorrent (Web API v2).
import { request, join, cookieHeader } from '../http.js';
import { card, fmtRate, num } from '../util.js';

function progressFor(list) {
  // The active download that's furthest along is the most useful one to show.
  const t = list.filter((x) => x.progress < 100).sort((a, b) => b.progress - a.progress)[0];
  return t ? { label: t.name, percent: t.progress } : null;
}

function torrentCard(base, { down, up, downloading, seeding, progress }) {
  const d = fmtRate(down);
  const u = fmtRate(up);
  return card({
    ...base,
    stats: [
      { value: d.value, unit: d.unit, label: 'Download' },
      { value: u.value, unit: u.unit, label: 'Upload' },
      { value: num(downloading), label: 'Downloading' },
      { value: num(seeding), label: 'Seeding' },
    ],
    progress: progress || undefined,
    note: progress ? undefined : { text: 'No active downloads', level: 'idle' },
  });
}

// ---------- Deluge ----------

const deluge = { cookies: {}, id: 0 };

export function resetDeluge() {
  deluge.cookies = {};
}

async function delugeCall(cfg, method, params = []) {
  const res = await request(join(cfg.url, '/json'), {
    method: 'POST',
    headers: { Cookie: cookieHeader(deluge.cookies) },
    body: { method, params, id: ++deluge.id },
  });
  Object.assign(deluge.cookies, res.cookies);
  if (res.data?.error) {
    const err = new Error(res.data.error.message || 'Deluge error');
    err.code = res.data.error.code;
    throw err;
  }
  return res.data?.result;
}

async function delugeLogin(cfg) {
  const ok = await delugeCall(cfg, 'auth.login', [cfg.password]);
  if (!ok) throw new Error('Deluge rejected the password');
}

async function delugeEnsureConnected(cfg) {
  if (await delugeCall(cfg, 'web.connected')) return;
  const hosts = (await delugeCall(cfg, 'web.get_hosts')) || [];
  if (!hosts.length) throw new Error('Deluge Web UI has no daemon configured');
  await delugeCall(cfg, 'web.connect', [hosts[0][0]]);
}

export async function collectDeluge(cfg) {
  const fields = ['name', 'progress', 'state', 'download_payload_rate', 'upload_payload_rate'];
  let ui;
  try {
    ui = await delugeCall(cfg, 'web.update_ui', [fields, {}]);
  } catch {
    await delugeLogin(cfg);
    await delugeEnsureConnected(cfg);
    ui = await delugeCall(cfg, 'web.update_ui', [fields, {}]);
  }
  if (!ui?.connected) {
    await delugeEnsureConnected(cfg);
    ui = await delugeCall(cfg, 'web.update_ui', [fields, {}]);
  }
  const torrents = Object.values(ui?.torrents || {});
  const downloading = torrents.filter((t) => t.state === 'Downloading');
  return torrentCard(
    { id: 'deluge', name: 'Deluge', subtitle: 'Torrents', icon: 'deluge', url: cfg.link },
    {
      down: ui?.stats?.download_rate ?? downloading.reduce((a, t) => a + t.download_payload_rate, 0),
      up: ui?.stats?.upload_rate ?? torrents.reduce((a, t) => a + t.upload_payload_rate, 0),
      downloading: downloading.length,
      seeding: torrents.filter((t) => t.state === 'Seeding').length,
      progress: progressFor(downloading),
    },
  );
}

// ---------- qBittorrent ----------

const qbit = { cookies: {} };

export function resetQbittorrent() {
  qbit.cookies = {};
}
const QB_DOWN = ['downloading', 'metaDL', 'forcedDL', 'stalledDL', 'queuedDL', 'checkingDL', 'forcedMetaDL'];
const QB_SEED = ['uploading', 'stalledUP', 'forcedUP', 'queuedUP', 'checkingUP'];

async function qbitLogin(cfg) {
  if (!cfg.username) return; // "bypass authentication for clients on localhost / whitelisted subnets"
  const res = await request(join(cfg.url, '/api/v2/auth/login'), {
    method: 'POST',
    headers: { Referer: cfg.url, Origin: cfg.url },
    form: { username: cfg.username, password: cfg.password },
    raw: true,
  });
  if (!String(res.data).startsWith('Ok')) throw new Error('qBittorrent rejected the login');
  qbit.cookies = res.cookies;
}

// qBittorrent 5.2+ takes an API key instead of a login: no session, no cookies.
// 5.4 also reads X-API-Key, which still works when a proxy uses Authorization for itself.
async function qbitGetWithKey(cfg, path) {
  try {
    const res = await request(join(cfg.url, path), {
      headers: { Authorization: `Bearer ${cfg.apiKey}`, 'X-API-Key': cfg.apiKey },
    });
    return res.data;
  } catch (e) {
    if (e.status === 401 || e.status === 403) {
      throw new Error('qBittorrent rejected the API key. API keys need qBittorrent 5.2 or later');
    }
    throw e;
  }
}

async function qbitGet(cfg, path) {
  if (cfg.apiKey) return qbitGetWithKey(cfg, path);
  const call = () => request(join(cfg.url, path), { headers: { Cookie: cookieHeader(qbit.cookies), Referer: cfg.url } });
  if (cfg.username && !qbit.cookies.SID) await qbitLogin(cfg);
  try {
    return (await call()).data;
  } catch (e) {
    if (e.status === 403 || e.status === 401) {
      await qbitLogin(cfg);
      return (await call()).data;
    }
    throw e;
  }
}

export async function collectQbittorrent(cfg) {
  const [transfer, torrents] = await Promise.all([
    qbitGet(cfg, '/api/v2/transfer/info'),
    qbitGet(cfg, '/api/v2/torrents/info'),
  ]);
  const downloading = torrents.filter((t) => QB_DOWN.includes(t.state));
  return torrentCard(
    { id: 'qbittorrent', name: 'qBittorrent', subtitle: 'Torrents', icon: 'qbittorrent', url: cfg.link },
    {
      down: transfer.dl_info_speed,
      up: transfer.up_info_speed,
      downloading: downloading.length,
      seeding: torrents.filter((t) => QB_SEED.includes(t.state)).length,
      progress: progressFor(downloading.map((t) => ({ name: t.name, progress: t.progress * 100 }))),
    },
  );
}
