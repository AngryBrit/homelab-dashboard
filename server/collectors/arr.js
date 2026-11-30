// Sonarr, Radarr, Prowlarr and Seerr (Overseerr / Jellyseerr share the same API).
import { getJson, join } from '../http.js';
import { card, num, plural } from '../util.js';

const arrGet = (cfg, path) => getJson(join(cfg.url, path), { headers: { 'X-Api-Key': cfg.api_key } });

function healthIssues(health) {
  return (health || []).filter((h) => h.type === 'error' || h.type === 'warning');
}

function queueIssue(queue) {
  const bad = (queue?.records || []).find(
    (r) => r.trackedDownloadStatus === 'warning' || r.trackedDownloadStatus === 'error' || r.status === 'failed',
  );
  if (!bad) return null;
  const msg = bad.statusMessages?.[0]?.messages?.[0] || bad.errorMessage || bad.statusMessages?.[0]?.title || 'Needs attention';
  return `${bad.title}: ${msg}`;
}

/** Turn health + queue problems into the card's note, status and issues. */
function finish(base, { health, queue, okText }) {
  const problems = healthIssues(health);
  const qIssue = queueIssue(queue);
  const issues = [...problems.map((p) => p.message), ...(qIssue ? [qIssue] : [])];
  const isError = problems.some((p) => p.type === 'error');
  const first = issues[0];
  return card({
    ...base,
    status: issues.length ? 'warning' : 'online',
    note: first
      ? { text: first, level: isError ? 'error' : 'warn' }
      : { text: okText, level: 'ok' },
    issues,
  });
}

function dayLabel(iso) {
  const d = new Date(iso);
  const today = new Date();
  const diff = Math.round((new Date(d.toDateString()) - new Date(today.toDateString())) / 86400000);
  if (diff === 0) return 'today';
  if (diff === 1) return 'tomorrow';
  return d.toLocaleDateString('en-GB', { weekday: 'short' });
}

export async function collectSonarr(cfg) {
  const start = new Date().toISOString();
  const end = new Date(Date.now() + 7 * 86400_000).toISOString();
  const [series, missing, queue, health, calendar] = await Promise.all([
    arrGet(cfg, '/api/v3/series'),
    arrGet(cfg, '/api/v3/wanted/missing?page=1&pageSize=1&monitored=true'),
    arrGet(cfg, '/api/v3/queue?page=1&pageSize=50'),
    arrGet(cfg, '/api/v3/health'),
    arrGet(cfg, `/api/v3/calendar?start=${start}&end=${end}&includeSeries=true`).catch(() => []),
  ]);
  const next = (calendar || []).find((e) => !e.hasFile);
  const okText = next
    ? `Next: ${next.series?.title ?? 'Episode'} S${String(next.seasonNumber).padStart(2, '0')}E${String(next.episodeNumber).padStart(2, '0')} · ${dayLabel(next.airDateUtc)}`
    : 'No issues';
  return finish(
    {
      id: cfg.id || 'sonarr',
      name: cfg.name || 'Sonarr',
      subtitle: 'TV',
      icon: 'sonarr',
      url: cfg.link,
      stats: [
        { value: num(series.length), label: 'Series' },
        { value: num(missing?.totalRecords ?? 0), label: 'Wanted' },
        { value: num(queue?.totalRecords ?? 0), label: 'Queued' },
      ],
    },
    { health, queue, okText },
  );
}

export async function collectRadarr(cfg) {
  const [movies, queue, health] = await Promise.all([
    arrGet(cfg, '/api/v3/movie'),
    arrGet(cfg, '/api/v3/queue?page=1&pageSize=50'),
    arrGet(cfg, '/api/v3/health'),
  ]);
  const wanted = movies.filter((m) => m.monitored && !m.hasFile && m.isAvailable).length;
  return finish(
    {
      id: cfg.id || 'radarr',
      name: cfg.name || 'Radarr',
      subtitle: 'Movies',
      icon: 'radarr',
      url: cfg.link,
      stats: [
        { value: num(movies.length), label: 'Movies' },
        { value: num(wanted), label: 'Wanted' },
        { value: num(queue?.totalRecords ?? 0), label: 'Queued' },
      ],
    },
    { health, queue, okText: 'No issues' },
  );
}

export async function collectProwlarr(cfg) {
  const [indexers, statuses, health] = await Promise.all([
    arrGet(cfg, '/api/v1/indexer'),
    arrGet(cfg, '/api/v1/indexerstatus'),
    arrGet(cfg, '/api/v1/health'),
  ]);
  const now = Date.now();
  const failingIds = new Set(
    (statuses || []).filter((s) => s.disabledTill && new Date(s.disabledTill).getTime() > now).map((s) => s.indexerId),
  );
  const failing = indexers.filter((i) => failingIds.has(i.id));
  const enabled = indexers.filter((i) => i.enable).length;
  const okText = failing.length ? '' : 'All indexers healthy';
  const result = finish(
    {
      id: 'prowlarr',
      name: 'Prowlarr',
      subtitle: 'Indexers',
      icon: 'prowlarr',
      url: cfg.link,
      stats: [
        { value: num(indexers.length), label: 'Indexers' },
        { value: num(enabled), label: 'Enabled' },
        { value: num(failing.length), label: 'Failing' },
      ],
    },
    { health, okText },
  );
  if (failing.length && result.status === 'online') {
    const text = `${plural(failing.length, 'indexer')} failing: ${failing.map((f) => f.name).join(', ')}`;
    result.status = 'warning';
    result.note = { text, level: 'warn' };
    result.issues.push(text);
  }
  return result;
}

export async function collectSeerr(cfg) {
  const c = await arrGet(cfg, '/api/v1/request/count');
  const pending = c?.pending ?? 0;
  const text = pending ? `${plural(pending, 'request')} waiting for approval` : 'No requests waiting';
  return card({
    id: 'seerr',
    name: cfg.name,
    subtitle: 'Requests',
    icon: cfg.name.toLowerCase().includes('overseerr') ? 'overseerr' : 'jellyseerr',
    url: cfg.link,
    status: pending ? 'warning' : 'online',
    stats: [
      { value: num(pending), label: 'Pending' },
      { value: num(c?.processing ?? 0), label: 'Processing' },
      { value: num(c?.available ?? 0), label: 'Available' },
    ],
    note: { text, level: pending ? 'warn' : 'ok' },
    issues: pending ? [text] : [],
  });
}
