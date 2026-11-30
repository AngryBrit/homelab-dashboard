// Spotify listening stats via a self-hosted your_spotify server, and Steam.
import { getJson, join } from '../http.js';
import { card, num, timeAgo, fmtMinutes } from '../util.js';

// ---------- Spotify (your_spotify) ----------
// your_spotify accepts a public token as ?token=… (Settings → Public token).
// Response shapes have changed between releases, so parsing is defensive.

function ysGet(cfg, path, params = {}) {
  const qs = new URLSearchParams({ ...params, token: cfg.token });
  return getJson(`${join(cfg.url, path)}?${qs}`);
}

const sumCounts = (rows, key = 'count') =>
  Array.isArray(rows) ? rows.reduce((a, r) => a + (Number(r?.[key]) || 0), 0) : Number(rows?.[key]) || 0;

export async function collectSpotify(cfg) {
  const end = new Date();
  const start = new Date(end.getTime() - 30 * 86400_000);
  const range = { start: start.toISOString(), end: end.toISOString(), timeSplit: 'all' };

  const [history, songs, time, artists] = await Promise.allSettled([
    ysGet(cfg, '/spotify/gethistory', { number: 3, offset: 0 }),
    ysGet(cfg, '/spotify/songs_per', range),
    ysGet(cfg, '/spotify/time_per', range),
    ysGet(cfg, '/spotify/different_artists_per', range),
  ]);
  if ([history, songs, time, artists].every((r) => r.status === 'rejected')) throw history.reason;

  const differentArtists = (rows) => {
    if (!Array.isArray(rows)) return null;
    return rows.reduce((a, r) => a + (Number(r?.differents) || Number(r?.count) || r?.artists?.length || 0), 0);
  };

  const listened = time.value != null ? sumCounts(time.value) : null; // milliseconds
  const items = (Array.isArray(history.value) ? history.value : history.value?.items || []).slice(0, 3).map((h) => {
    const track = h.track || h;
    const album = h.album || track.album || {};
    const artist = h.artist?.name || h.artists?.[0]?.name || track.artists?.[0]?.name || '';
    const images = album.images || [];
    return {
      title: track.name || 'Unknown track',
      subtitle: artist,
      meta: timeAgo(h.played_at),
      image: images[images.length - 1]?.url || images[0]?.url || '',
    };
  });

  return card({
    id: 'spotify',
    name: 'Spotify',
    subtitle: 'Listening stats',
    icon: 'spotify',
    url: cfg.link,
    badge: 'Last 30 days',
    stats: [
      { value: songs.value != null ? num(sumCounts(songs.value)) : '—', label: 'Songs' },
      { value: listened != null ? (listened / 3600000).toFixed(1) : '—', unit: 'h', label: 'Listened' },
      { value: artists.value != null ? num(differentArtists(artists.value)) : '—', label: 'Artists' },
    ],
    items,
    itemsStyle: 'tracks',
  });
}

// ---------- Steam ----------

const PERSONA = ['Offline', 'Online', 'Busy', 'Away', 'Snooze', 'Looking to trade', 'Looking to play'];

export async function collectSteam(cfg) {
  const base = 'https://api.steampowered.com';
  const [summary, recent] = await Promise.all([
    getJson(`${base}/ISteamUser/GetPlayerSummaries/v2/?key=${cfg.apiKey}&steamids=${cfg.steamId}`, { insecure: false }),
    getJson(`${base}/IPlayerService/GetRecentlyPlayedGames/v1/?key=${cfg.apiKey}&steamid=${cfg.steamId}&count=5`, { insecure: false }),
  ]);
  const p = summary?.response?.players?.[0];
  if (!p) throw new Error('Steam ID not found');
  const games = recent?.response?.games || [];
  const max = Math.max(1, ...games.map((g) => g.playtime_2weeks || 0));
  const persona = PERSONA[p.personastate] || 'Online';
  const statusText = p.gameextrainfo
    ? `Playing ${p.gameextrainfo}`
    : `${persona}${p.personastate ? ' · not in game' : ''}`;

  return card({
    id: 'steam',
    name: 'Steam',
    subtitle: p.personaname || 'Steam',
    icon: 'steam',
    avatar: p.avatarmedium,
    url: cfg.link || p.profileurl,
    statusText,
    presence: p.gameextrainfo ? 'playing' : p.personastate ? 'online' : 'offline',
    itemsTitle: 'Last 2 weeks',
    itemsStyle: 'bars',
    items: games.slice(0, 4).map((g) => ({
      title: g.name,
      meta: fmtMinutes(g.playtime_2weeks || 0),
      percent: ((g.playtime_2weeks || 0) / max) * 100,
    })),
    note: games.length ? undefined : { text: 'No games played in the last 2 weeks', level: 'idle' },
  });
}
