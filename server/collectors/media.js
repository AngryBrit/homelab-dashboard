// Media servers: Plex and Jellyfin, plus Tautulli's view of Plex.
import { getJson, request, join } from '../http.js';
import { card, num, worst } from '../util.js';
import { artUrl } from '../art.js';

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

/**
 * What a stream is, as two lines: the movie or series name, then "Movie", the
 * season and episode ("S02E02 · Name"), or a song's artist.
 */
function streamText({ type, name, show, season, episode, artist }) {
  if (type === 'episode') {
    const pad = (n) => String(n).padStart(2, '0');
    const code = season != null && episode != null ? `S${pad(season)}E${pad(episode)}` : '';
    return { title: show || name, subtitle: show ? [code, name].filter(Boolean).join(' · ') : code };
  }
  if (type === 'movie') return { title: name, subtitle: 'Movie' };
  if (type === 'track') return { title: name, subtitle: artist || '' };
  return { title: name, subtitle: '' };
}

/** "7 min left", "1 h 12 min left", or '' when the length isn't known. `unit` is how many of them make a second. */
function timeLeft(position, length, unit) {
  const left = (Number(length) - Number(position || 0)) / unit;
  if (!Number(length) || !(left >= 0)) return '';
  const min = Math.ceil(left / 60);
  if (min < 60) return `${Math.max(1, min)} min left`;
  return `${Math.floor(min / 60)} h ${min % 60} min left`;
}

/** One row per stream, the same on every media card: names, a progress bar, % watched and time left. */
function streamItem({ text, user, paused, decision, position, length, unit, percent, art }) {
  const watched = percent ?? (Number(length) ? (Number(position || 0) / Number(length)) * 100 : 0);
  return {
    title: text.title || 'Unknown',
    subtitle: text.subtitle,
    user: user || '',
    paused: Boolean(paused),
    meta: paused ? 'Paused' : decision || 'Playing',
    percent: Math.max(0, Math.min(100, watched)),
    left: timeLeft(position, length, unit),
    art,
  };
}

/** Plex and Tautulli: the show's poster for an episode, the album's for a track, otherwise the item's own. */
const plexPoster = (type, thumb, parentThumb, grandparentThumb) =>
  type === 'episode' ? grandparentThumb || thumb : type === 'track' ? parentThumb || grandparentThumb || thumb : thumb;

function plexDecision(m) {
  const t = m.TranscodeSession;
  if (t) return t.videoDecision === 'transcode' || t.audioDecision === 'transcode' ? 'Transcode' : 'Direct stream';
  return 'Direct play';
}

function plexStream(m) {
  return streamItem({
    text: streamText({ type: m.type, name: m.title, show: m.grandparentTitle, season: m.parentIndex, episode: m.index, artist: m.grandparentTitle }),
    user: m.User?.title,
    paused: m.Player?.state === 'paused',
    decision: plexDecision(m),
    position: m.viewOffset,
    length: m.duration,
    unit: 1000, // milliseconds
    art: artUrl('plex', plexPoster(m.type, m.thumb, m.parentThumb, m.grandparentThumb)),
  });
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
    itemsStyle: 'streams',
    items: playing.slice(0, 4).map(plexStream),
    note: playing.length ? undefined : { text: 'Nothing playing', level: 'idle' },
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
  const JF_DECISION = { DirectPlay: 'Direct play', DirectStream: 'Direct stream', Transcode: 'Transcode' };
  const items = playing.slice(0, 4).map((s) => {
    const i = s.NowPlayingItem;
    // The series poster for an episode, the album's for a song, otherwise the item's own.
    const [artId, artTag] = i.SeriesId && i.SeriesPrimaryImageTag ? [i.SeriesId, i.SeriesPrimaryImageTag]
      : i.AlbumId && i.AlbumPrimaryImageTag ? [i.AlbumId, i.AlbumPrimaryImageTag]
        : i.ImageTags?.Primary ? [i.Id, i.ImageTags.Primary] : [];
    const JF_TYPE = { Movie: 'movie', Episode: 'episode', Audio: 'track' };
    return streamItem({
      text: streamText({ type: JF_TYPE[i.Type] || (i.SeriesName ? 'episode' : ''), name: i.Name, show: i.SeriesName, season: i.ParentIndexNumber, episode: i.IndexNumber, artist: i.AlbumArtist || i.Artists?.[0] }),
      user: s.UserName,
      paused: Boolean(s.PlayState?.IsPaused),
      decision: JF_DECISION[s.PlayState?.PlayMethod],
      position: s.PlayState?.PositionTicks,
      length: i.RunTimeTicks,
      unit: 10_000_000, // ticks
      art: artUrl('jellyfin', artId, artTag),
    });
  });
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
    itemsStyle: 'streams',
    items,
    note: playing.length ? undefined : { text: 'Nothing playing', level: 'idle' },
  });
}

// ---------- Tautulli ----------

const tautulliError = (message) =>
  new Error(/api ?key/i.test(message || '') ? 'Tautulli rejected the API key' : `Tautulli: ${message || 'the request failed'}`);

async function tautulliGet(cfg, cmd, extra = {}) {
  const params = new URLSearchParams({ apikey: cfg.api_key, cmd, ...extra });
  let data;
  try {
    ({ data } = await request(join(cfg.url, `/api/v2?${params}`)));
  } catch (e) {
    // Errors come back as { response: { result: 'error', message } }, sometimes with a 4xx status.
    if (e.body?.response?.message) throw tautulliError(e.body.response.message);
    throw e;
  }
  const r = data?.response;
  if (!r || typeof r !== 'object') throw new Error(`Tautulli didn’t answer with its API (${new URL(cfg.url).host})`);
  if (r.result !== 'success') throw tautulliError(r.message);
  return r.data;
}

const DECISION = { transcode: 'Transcode', copy: 'Direct stream', 'direct play': 'Direct play' };


/** Today's date where the dashboard runs, as YYYY-MM-DD. */
function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export async function collectTautulli(cfg) {
  const [activity, server, history, info] = await Promise.all([
    tautulliGet(cfg, 'get_activity'),
    // The rest are extras: don't fail the card over them.
    tautulliGet(cfg, 'server_status').catch(() => null),
    tautulliGet(cfg, 'get_history', { length: '1', after: today() }).catch(() => null),
    tautulliGet(cfg, 'get_tautulli_info').catch(() => null),
  ]);
  const sessions = activity?.sessions || [];
  const streams = Number(activity?.stream_count ?? sessions.length);
  const mbps = Number(activity?.total_bandwidth || 0) / 1000; // Tautulli reports kbps
  const lostPlex = server?.connected === false;
  const version = info?.tautulli_version ? `v${String(info.tautulli_version).replace(/^v/, '')}` : '';

  let note;
  if (lostPlex) note = { text: 'Tautulli can’t reach your Plex server', level: 'warn' };
  else if (!sessions.length) note = { text: 'Nothing playing', level: 'idle' };

  return card({
    id: 'tautulli',
    name: 'Tautulli',
    subtitle: version ? `Plex stats · ${version}` : 'Plex stats',
    icon: 'tautulli',
    url: cfg.link,
    status: lostPlex ? 'warning' : 'online',
    stats: [
      { value: num(streams), label: streams === 1 ? 'Stream' : 'Streams' },
      { value: num(activity?.stream_count_transcode ?? 0), label: 'Transcoding' },
      { value: mbps.toFixed(1), unit: 'Mbps', label: 'Bandwidth' },
      { value: num(history?.recordsFiltered), label: 'Plays today' },
    ],
    itemsStyle: 'streams',
    items: sessions.slice(0, 4).map((s) => streamItem({
      text: streamText({ type: s.media_type, name: s.title || s.full_title, show: s.grandparent_title, season: s.parent_media_index, episode: s.media_index, artist: s.grandparent_title }),
      user: s.friendly_name || s.user,
      paused: s.state === 'paused',
      decision: DECISION[s.transcode_decision],
      position: s.view_offset,
      length: s.duration,
      unit: 1000, // milliseconds
      percent: s.progress_percent != null && s.progress_percent !== '' ? Number(s.progress_percent) : undefined,
      art: artUrl('tautulli', plexPoster(s.media_type, s.thumb, s.parent_thumb, s.grandparent_thumb)),
    })),
    note,
    issues: lostPlex ? ['Tautulli has lost its connection to Plex'] : [],
  });
}

// ---------- Plex with Tautulli ----------
// With both set up, Tautulli's figures go on the Plex card, and the streams are
// listed once (Plex's own list), instead of on two cards. TAUTULLI_MERGE=false
// keeps them apart.

/** The Plex card with Tautulli's transcoding, bandwidth and plays today added. `err` is Tautulli's failure, if any. */
export function withTautulli(plex, taut, err) {
  if (err) {
    const text = /^Tautulli\b/.test(err.message) ? err.message : `Tautulli: ${err.message}`;
    return { ...plex, status: worst(plex.status, 'warning'), note: { text, level: 'warn' }, issues: [...(plex.issues || []), text] };
  }
  const stat = (list, label) => list.find((s) => s.label === label);
  const [streams, movies, shows] = plex.stats;
  const extra = ['Transcoding', 'Bandwidth', 'Plays today'].map((l) => stat(taut.stats, l)).filter(Boolean)
    // A shorter label, as the Plex card has three figures to a row.
    .map((s) => (s.label === 'Transcoding' ? { ...s, label: 'Transcodes' } : s));
  const tautWarns = taut.status !== 'online';
  return {
    ...plex,
    stats: [streams, ...extra, movies, shows],
    status: worst(plex.status, taut.status),
    note: tautWarns ? taut.note : plex.note,
    issues: [...(plex.issues || []), ...(taut.issues || [])],
  };
}

export async function collectPlexWithTautulli(plexCfg, tautCfg) {
  const [plex, taut] = await Promise.all([
    collectPlex(plexCfg),
    collectTautulli(tautCfg).then((card) => ({ card }), (err) => ({ err })),
  ]);
  return withTautulli(plex, taut.card, taut.err);
}
