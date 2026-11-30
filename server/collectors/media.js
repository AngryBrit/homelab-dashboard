// Media servers: Plex and Jellyfin.
import { getJson, join } from '../http.js';
import { card, num } from '../util.js';

const LIBRARY_TTL = 10 * 60 * 1000;

// ---------- Plex ----------

let plexLibrary = { t: 0, counts: null };

export function resetPlex() {
  plexLibrary = { t: 0, counts: null };
}

function plexGet(cfg, path) {
  return getJson(join(cfg.url, path), { headers: { 'X-Plex-Token': cfg.token } });
}

async function plexCount(cfg, sectionKey, type) {
  const r = await plexGet(cfg, `/library/sections/${sectionKey}/all?type=${type}&X-Plex-Container-Start=0&X-Plex-Container-Size=0`);
  return r?.MediaContainer?.totalSize ?? r?.MediaContainer?.size ?? 0;
}

async function plexLibraryCounts(cfg) {
  if (plexLibrary.counts && Date.now() - plexLibrary.t < LIBRARY_TTL) return plexLibrary.counts;
  const sections = (await plexGet(cfg, '/library/sections'))?.MediaContainer?.Directory || [];
  const counts = { movies: 0, shows: 0, episodes: 0, albums: 0, hasMusic: false };
  await Promise.all(
    sections.map(async (s) => {
      if (s.type === 'movie') counts.movies += await plexCount(cfg, s.key, 1);
      if (s.type === 'show') {
        counts.shows += await plexCount(cfg, s.key, 2);
        counts.episodes += await plexCount(cfg, s.key, 4);
      }
      if (s.type === 'artist') {
        counts.hasMusic = true;
        counts.albums += await plexCount(cfg, s.key, 9);
      }
    }),
  );
  plexLibrary = { t: Date.now(), counts };
  return counts;
}

function plexSessionText(m) {
  const title = m.type === 'episode' ? `${m.grandparentTitle} · ${m.title}` : m.type === 'track' ? `${m.grandparentTitle} · ${m.title}` : m.title;
  return [title, m.User?.title].filter(Boolean).join(' · ');
}

export async function collectPlex(cfg) {
  const [sessions, lib] = await Promise.all([plexGet(cfg, '/status/sessions'), plexLibraryCounts(cfg)]);
  const playing = sessions?.MediaContainer?.Metadata || [];
  return card({
    id: 'plex',
    name: 'Plex',
    subtitle: 'Media server',
    icon: 'plex',
    url: cfg.link,
    stats: [
      { value: num(playing.length), label: playing.length === 1 ? 'Stream' : 'Streams' },
      { value: num(lib.movies), label: 'Movies' },
      { value: num(lib.shows), label: 'TV shows' },
      lib.hasMusic ? { value: num(lib.albums), label: 'Albums' } : { value: num(lib.episodes), label: 'Episodes' },
    ],
    note: playing.length
      ? { text: playing.slice(0, 2).map(plexSessionText).join('\n'), level: 'ok' }
      : { text: 'Nothing playing', level: 'idle' },
  });
}

// ---------- Jellyfin ----------

function jfGet(cfg, path) {
  return getJson(join(cfg.url, path), {
    headers: {
      'X-Emby-Token': cfg.api_key,
      Authorization: `MediaBrowser Token="${cfg.api_key}", Client="homelab-dashboard"`,
    },
  });
}

export async function collectJellyfin(cfg) {
  const [sessions, counts] = await Promise.all([jfGet(cfg, '/Sessions?activeWithinSeconds=960'), jfGet(cfg, '/Items/Counts')]);
  const playing = (sessions || []).filter((s) => s.NowPlayingItem);
  const text = playing
    .slice(0, 2)
    .map((s) => {
      const i = s.NowPlayingItem;
      const title = i.SeriesName ? `${i.SeriesName} · ${i.Name}` : i.Name;
      return [title, s.UserName].filter(Boolean).join(' · ');
    })
    .join('\n');
  return card({
    id: 'jellyfin',
    name: 'Jellyfin',
    subtitle: 'Media server',
    icon: 'jellyfin',
    url: cfg.link,
    stats: [
      { value: num(playing.length), label: playing.length === 1 ? 'Stream' : 'Streams' },
      { value: num(counts?.MovieCount), label: 'Movies' },
      { value: num(counts?.SeriesCount), label: 'Series' },
      { value: num(counts?.EpisodeCount), label: 'Episodes' },
    ],
    note: playing.length ? { text, level: 'ok' } : { text: 'Nothing playing', level: 'idle' },
  });
}
