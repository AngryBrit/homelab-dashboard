// Bazarr (subtitles) and Maintainerr (library clean-up).
import { getJson, join } from '../http.js';
import { card, num, plural } from '../util.js';

const DAY = 86400_000;
const asList = (v) => (Array.isArray(v) ? v : v?.data || v?.items || v?.results || []);

// ---------- Bazarr ----------
// API key: Settings → General → Security.
//
// Bazarr's database is locked while some of its own jobs run (a Sonarr or Radarr
// sync, a disk scan), and API calls wait until they finish. So it gets longer
// than other services to answer, and a busy spell shows the last figures it gave
// instead of taking the card offline.

const BAZARR_TIMEOUT = 20_000;
const BAZARR_STALE_FOR = 15 * 60_000;
let bazarrLast = null; // { badges, health, status, t }

export function resetBazarr() {
  bazarrLast = null;
}

function minutesAgo(t) {
  const m = Math.round((Date.now() - t) / 60_000);
  return m < 1 ? 'under a minute ago' : `${plural(m, 'minute')} ago`;
}

export async function collectBazarr(cfg) {
  const get = (p) => getJson(join(cfg.url, p), { headers: { 'X-API-KEY': cfg.api_key }, timeout: BAZARR_TIMEOUT });
  let badges, health, status;
  let busy = false;
  try {
    [badges, health, status] = await Promise.all([
      get('/api/badges'),
      get('/api/system/health').catch(() => null),
      get('/api/system/status').catch(() => null),
    ]);
    bazarrLast = { badges, health, status, t: Date.now() };
  } catch (e) {
    // Only a slow answer counts as busy: a refused connection or a wrong key still fails.
    const slow = /timed out/i.test(e.message);
    if (!slow || !bazarrLast || Date.now() - bazarrLast.t > BAZARR_STALE_FOR) throw e;
    ({ badges, health, status } = bazarrLast);
    busy = true;
  }

  const issues = asList(health).map((h) => [h.object, h.issue].filter(Boolean).join(': ')).filter(Boolean);
  const throttled = Number(badges?.providers) || 0;
  if (throttled) issues.push(`${plural(throttled, 'provider')} throttled`);
  const version = status?.data?.bazarr_version;

  return card({
    id: 'bazarr',
    name: 'Bazarr',
    subtitle: ['Subtitles', version && `v${String(version).replace(/^v/, '')}`].filter(Boolean).join(' · '),
    icon: 'bazarr',
    url: cfg.link,
    status: issues.length ? 'warning' : 'online',
    stats: [
      { value: num(badges?.episodes ?? 0), label: 'Episodes' },
      { value: num(badges?.movies ?? 0), label: 'Movies' },
      { value: num(throttled), label: 'Throttled' },
    ],
    note: busy
      ? { text: `Bazarr is busy, so these figures are from ${minutesAgo(bazarrLast.t)}`, level: 'idle' }
      : issues.length ? { text: issues[0], level: 'warn' } : { text: 'No issues', level: 'ok' },
    issues: issues.map((i) => `Bazarr: ${i}`),
  });
}

// ---------- Maintainerr ----------
// No API key by default; set MAINTAINERR_API_KEY only if your instance requires one.

function whenText(ms) {
  const days = Math.ceil((ms - Date.now()) / DAY);
  if (days <= 0) return 'due now';
  if (days === 1) return 'in 1 day';
  return `in ${days} days`;
}

export async function collectMaintainerr(cfg) {
  const headers = cfg.apiKey ? { 'X-Api-Key': cfg.apiKey } : {};
  const get = (p) => getJson(join(cfg.url, p), { headers });
  const [rules, collections, status] = await Promise.all([
    get('/api/rules'),
    get('/api/collections'),
    get('/api/app/status').catch(() => null),
  ]);

  const activeRules = asList(rules).filter((r) => r.isActive !== false).length;
  const active = asList(collections).filter((c) => c.isActive !== false);

  let queued = 0;
  let next = null;
  for (const c of active) {
    const media = Array.isArray(c.media) ? c.media : [];
    queued += media.length || Number(c.mediaCount) || 0;
    if (c.deleteAfterDays == null) continue;
    for (const m of media) {
      const at = new Date(m.addDate).getTime() + c.deleteAfterDays * DAY;
      if (!Number.isNaN(at) && (!next || at < next.at)) next = { at, collection: c.title };
    }
  }

  const issues = [];
  let note;
  if (status?.updateAvailable) {
    const text = `Update available${status.version ? ` (running ${status.version})` : ''}`;
    issues.push(`Maintainerr: ${text}`);
    note = { text, level: 'warn' };
  } else if (next) {
    note = { text: `Next removal: ${next.collection} · ${whenText(next.at)}`, level: 'ok' };
  } else {
    note = { text: queued ? `${plural(queued, 'item')} waiting in collections` : 'Nothing scheduled for removal', level: 'ok' };
  }

  return card({
    id: 'maintainerr',
    name: 'Maintainerr',
    subtitle: ['Clean-up', status?.version && `v${String(status.version).replace(/^v/, '')}`].filter(Boolean).join(' · '),
    icon: 'maintainerr',
    url: cfg.link,
    status: issues.length ? 'warning' : 'online',
    stats: [
      { value: num(activeRules), label: 'Rules' },
      { value: num(active.length), label: 'Collections' },
      { value: num(queued), label: 'Queued' },
    ],
    note,
    issues,
  });
}
