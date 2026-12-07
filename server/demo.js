// Sample data with the same shape as the live snapshot. Run with DEMO=true.
import { card } from './util.js';
import { withTautulli } from './collectors/media.js';
import { arrange, cardOf, cardsToPoll } from './layout.js';

const GiB = 1024 ** 3;
const TiB = 1024 ** 4;
const jitter = (v, spread) => Math.max(0, v + (Math.random() - 0.5) * spread);

function series(hours) {
  const now = new Date();
  now.setMinutes(0, 0, 0);
  const out = [];
  for (let i = hours - 1; i >= 0; i--) {
    const t = now.getTime() - i * 3600_000;
    const h = new Date(t).getHours();
    const evening = h >= 17 && h <= 23 ? 14 : h >= 7 && h < 17 ? 6 : 3;
    out.push({ t, down: jitter(evening + 2, 8), up: jitter(evening / 6 + 0.5, 1.5) });
  }
  return out;
}

const hist7 = series(168);

/** A plain stand-in poster for demo streams: the title's first letter on a shaded panel. */
function poster(title, shade) {
  if (!demoConfig.showPosters) return undefined;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2 3" width="120" height="180">`
    + `<defs><linearGradient id="g" x2="0" y2="1"><stop offset="0" stop-color="#32A0B1" stop-opacity="${shade}"/><stop offset="1" stop-color="#1D252C"/></linearGradient></defs>`
    + `<rect width="2" height="3" fill="url(#g)"/>`
    + `<text x="1" y="1.85" font-family="Outfit, Arial, sans-serif" font-size="1.1" font-weight="600" fill="#fff" text-anchor="middle">${title[0]}</text></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

let demoConfig = {};

export function demoSnapshot(config) {
  demoConfig = config;
  const unraid = {
    id: 'unraid',
    kind: 'system',
    name: 'unRAID',
    subtitle: 'Storage · Tower · unRAID 7.2.0',
    icon: 'unraid',
    status: 'warning',
    storage: [
      { label: 'Array', used: 21.4 * TiB, total: 36.4 * TiB, percent: 58.8 },
      { label: 'Cache', used: 0.39 * TiB, total: 0.93 * TiB, percent: 42.1 },
    ],
    cpu: { percent: jitter(18, 6), model: 'AMD Ryzen 7 5700G with Radeon Graphics' },
    memory: { used: 38 * GiB, total: 64 * GiB, percent: 59.4 },
    uptimeSeconds: 12.2 * 86400,
    arrayState: 'STARTED',
    alerts: { count: 1, latest: 'Parity check finished with 0 errors' },
    issues: ['Parity check finished with 0 errors'],
  };

  const unifi = {
    id: 'unifi',
    kind: 'unifi',
    name: 'UniFi',
    subtitle: 'UniFi Dream Machine Pro',
    icon: 'unifi',
    status: 'online',
    now: { down: jitter(4.8, 2), up: jitter(0.6, 0.3) },
    peak: 31.2,
    wan: { up: true, uptimeSeconds: 9 * 86400 },
    clients: { total: 37, wired: 14, wifi: 23 },
    history: { '24h': hist7.slice(-24), '7d': hist7 },
    topWindow: 'Last 24 hours',
    topClients: [
      ['Tower', 48.2], ['Desktop-PC', 21.4], ['Living room TV', 12.9], ['Phone', 6.1], ['Xbox', 4.2],
      ['Laptop', 3.3], ['Tablet', 2.0], ['Pixel', 1.4], ['Thermostat', 0.6], ['Printer', 0.1],
    ].map(([name, gb]) => ({ name, bytes: gb * 1e9 })),
    issues: [],
  };

  const media = [
    card({ id: 'plex', name: 'Plex', subtitle: 'Media server', icon: 'plex',
      stats: [{ value: '2', label: 'Streams' }, { value: '812', label: 'Movies' }, { value: '143', label: 'TV shows' }, { value: '220', label: 'Albums' }],
      itemsStyle: 'streams', items: [
        { title: 'Severance', subtitle: 'S02E10 · Cold Harbor', user: 'alex', meta: 'Direct play', percent: 38, left: '47 min left', art: poster('Severance', 1) },
        { title: 'Arrival', subtitle: 'Movie', user: 'sam', paused: true, meta: 'Paused', percent: 71, left: '34 min left', art: poster('Arrival', 0.45) },
      ] }),
    card({ id: 'deluge', name: 'Deluge', subtitle: 'Torrents', icon: 'deluge',
      stats: [{ value: jitter(5.2, 1).toFixed(1), unit: 'MB/s', label: 'Download' }, { value: '810', unit: 'kB/s', label: 'Upload' }, { value: '1', label: 'Downloading' }, { value: '1', label: 'Seeding' }],
      progress: { label: 'debian-13.2.0-amd64-DVD-1.iso', percent: 64 } }),
    card({ id: 'sonarr', name: 'Sonarr', subtitle: 'TV', icon: 'sonarr', status: 'warning',
      stats: [{ value: '143', label: 'Series' }, { value: '12', label: 'Wanted' }, { value: '2', label: 'Queued' }],
      note: { text: 'Indexers unavailable due to failures for more than 6 hours: Nyaa', level: 'warn' },
      issues: ['Indexers unavailable due to failures for more than 6 hours: Nyaa'] }),
    card({ id: 'sonarr-2', name: 'Sonarr Anime', subtitle: 'TV', icon: 'sonarr',
      stats: [{ value: '38', label: 'Series' }, { value: '4', label: 'Wanted' }, { value: '0', label: 'Queued' }],
      note: { text: 'Next: Frieren S02E07 · tomorrow', level: 'ok' } }),
    card({ id: 'spotify', name: 'Spotify', subtitle: 'Listening stats', icon: 'spotify', badge: 'Last 30 days',
      stats: [{ value: '1,482', label: 'Songs' }, { value: '86.4', unit: 'h', label: 'Listened' }, { value: '312', label: 'Artists' }],
      itemsStyle: 'tracks',
      items: [
        { title: 'Track one', subtitle: 'Some artist', meta: '5 min ago' },
        { title: 'Second song', subtitle: 'Another band', meta: '11 min ago' },
        { title: 'Third thing', subtitle: 'Artist three', meta: '19 min ago' },
      ] }),
    card({ id: 'steam', name: 'Steam', subtitle: 'Steam', icon: 'steam', statusText: 'Online · not in game', presence: 'online',
      itemsTitle: 'Last 2 weeks', itemsStyle: 'bars',
      items: [
        { title: 'Cyberpunk 2077', meta: '12h 22m', percent: 100 },
        { title: 'Helldivers 2', meta: '6h 28m', percent: 52 },
        { title: 'Factorio', meta: '3h 25m', percent: 28 },
        { title: 'Rocket League', meta: '1h 1m', percent: 8 },
      ] }),
    card({ id: 'radarr', name: 'Radarr', subtitle: 'Movies', icon: 'radarr', status: 'warning',
      stats: [{ value: '809', label: 'Movies' }, { value: '9', label: 'Wanted' }, { value: '1', label: 'Queued' }],
      note: { text: 'Some.Movie.2025.1080p: No files found are eligible for import', level: 'warn' },
      issues: ['Some.Movie.2025.1080p: No files found are eligible for import'] }),
    card({ id: 'bazarr', name: 'Bazarr', subtitle: 'Subtitles · v1.5.3', icon: 'bazarr',
      stats: [{ value: '37', label: 'Episodes' }, { value: '4', label: 'Movies' }, { value: '0', label: 'Throttled' }],
      note: { text: 'No issues', level: 'ok' } }),
    card({ id: 'prowlarr', name: 'Prowlarr', subtitle: 'Indexers', icon: 'prowlarr',
      stats: [{ value: '8', label: 'Indexers' }, { value: '7', label: 'Enabled' }, { value: '0', label: 'Failing' }],
      note: { text: 'All indexers healthy', level: 'ok' } }),
    card({ id: 'seerr', name: 'Seerr', subtitle: 'Requests', icon: 'jellyseerr', status: 'warning',
      stats: [{ value: '3', label: 'Pending' }, { value: '2', label: 'Processing' }, { value: '44', label: 'Available' }],
      note: { text: '3 requests waiting for approval', level: 'warn' }, issues: ['3 requests waiting for approval'] }),
    card({ id: 'maintainerr', name: 'Maintainerr', subtitle: 'Clean-up · v2.19.0', icon: 'maintainerr',
      stats: [{ value: '4', label: 'Rules' }, { value: '3', label: 'Collections' }, { value: '18', label: 'Queued' }],
      note: { text: 'Next removal: Unwatched movies · in 3 days', level: 'ok' } }),
    card({ id: 'jellyfin', name: 'Jellyfin', subtitle: 'Media server', icon: 'jellyfin',
      stats: [{ value: '1', label: 'Stream' }, { value: '640', label: 'Movies' }, { value: '98', label: 'Series' }, { value: '4,211', label: 'Episodes' }],
      itemsStyle: 'streams', items: [{ title: 'Dune: Part Two', subtitle: 'Movie', user: 'alex', meta: 'Transcode', percent: 55, left: '1 h 15 min left', art: poster('Dune', 0.7) }] }),
    card({ id: 'qbittorrent', name: 'qBittorrent', subtitle: 'Torrents', icon: 'qbittorrent',
      stats: [{ value: jitter(3.4, 1).toFixed(1), unit: 'MB/s', label: 'Download' }, { value: '420', unit: 'kB/s', label: 'Upload' }, { value: '1', label: 'Downloading' }, { value: '2', label: 'Seeding' }],
      progress: { label: 'ubuntu-26.04-desktop-amd64.iso', percent: 42 } }),
    card({ id: 'sabnzbd', name: 'SABnzbd', subtitle: 'Usenet · v4.5.5', icon: 'sabnzbd',
      stats: [{ value: jitter(38, 8).toFixed(1), unit: 'MB/s', label: 'Speed' }, { value: '14.2', unit: 'GiB', label: 'Left' }, { value: '3', label: 'In queue' }, { value: '0', label: 'Failed (24 h)' }],
      progress: { label: 'Some.Show.S02E05.1080p.WEB', percent: 71 } }),
    card({ id: 'nzbget', name: 'NZBGet', subtitle: 'Usenet · v25.4', icon: 'nzbget', status: 'warning',
      stats: [{ value: '0', unit: 'kB/s', label: 'Speed' }, { value: '0', unit: 'B', label: 'Left' }, { value: '0', label: 'In queue' }, { value: '1', label: 'Failed (24 h)' }],
      note: { text: 'Failed: Another.Movie.2024.2160p', level: 'warn' },
      issues: ['NZBGet: 1 download failed in the last 24 hours, most recently Another.Movie.2024.2160p'] }),
    card({ id: 'tautulli', name: 'Tautulli', subtitle: 'Plex stats · v2.16.0', icon: 'tautulli',
      stats: [{ value: '2', label: 'Streams' }, { value: '1', label: 'Transcoding' }, { value: jitter(14, 3).toFixed(1), unit: 'Mbps', label: 'Bandwidth' }, { value: '9', label: 'Plays today' }],
      itemsStyle: 'streams',
      items: [
        { title: 'Severance', subtitle: 'S02E10 · Cold Harbor', user: 'alex', meta: 'Direct play', percent: 38, left: '47 min left', art: poster('Severance', 1) },
        { title: 'Arrival', subtitle: 'Movie', user: 'sam', paused: true, meta: 'Paused', percent: 71, left: '34 min left', art: poster('Arrival', 0.45) },
      ] }),
  ];

  // Tautulli's figures go on the Plex card unless TAUTULLI_MERGE is off, as on the live dashboard.
  if (config.tautulli.merge) {
    const i = media.findIndex((c) => c.id === 'plex');
    const t = media.findIndex((c) => c.id === 'tautulli');
    media[i] = withTautulli(media[i], media[t]);
    media.splice(t, 1);
  }

  const network = [
    card({ id: 'authentik', name: 'Authentik', subtitle: 'SSO · 2025.10.2', icon: 'authentik', status: 'warning',
      stats: [{ value: '6', label: 'Users' }, { value: '2', label: 'Outposts' }, { value: '2', label: 'Failed (24 h)' }],
      note: { text: 'Update available: 2025.12.1', level: 'warn' }, issues: ['Authentik: Update available: 2025.12.1'] }),
    card({ id: 'cloudflared', name: 'Cloudflare', subtitle: 'Tunnel · 2025.11.1', icon: 'cloudflare',
      stats: [{ value: '4', label: 'Edges' }, { value: jitter(180, 30).toFixed(1), label: 'Req/min' }, { value: '3', label: 'Errors' }],
      note: { text: 'Healthy · 4 edge connections', level: 'ok' } }),
    card({ id: 'check-0', name: 'Home Assistant', subtitle: 'HTTP check', icon: 'home-assistant',
      stats: [{ value: String(Math.round(jitter(4, 4)) + 1), unit: 'ms', label: 'Latency' }, { value: '200', label: 'Status' }, { value: '100', unit: '%', label: 'Uptime' }] }),
  ];

  const mk = (name, cpu, memGiB, rx, tx, update = false) => ({
    name, state: 'running', cpu: jitter(cpu, cpu * 0.3), mem: memGiB * GiB, rx: (rx * 1e6) / 8, tx: (tx * 1e6) / 8, update,
  });
  const containers = [
    mk('plex', 6.2, 2.4, 0.4, 18.6, true),
    mk('authentik-server', 1.6, 1.2, 0.1, 0.1),
    mk('deluge', 3.1, 0.9, 42, 6.5),
    mk('your-spotify', 0.4, 0.7, 0, 0),
    mk('sonarr', 0.8, 0.5, 0.1, 0, true),
    mk('jellyseerr', 0.3, 0.4, 0, 0),
    mk('cloudflared', 1.1, 0.3, 0.2, 0.1),
  ];
  const docker = {
    id: 'docker', kind: 'docker', name: 'Running apps', status: 'online', containers,
    running: containers.length, updates: ['plex', 'sonarr'], updateStatusKnown: true,
    totals: { cpu: containers.reduce((a, x) => a + x.cpu, 0), mem: containers.reduce((a, x) => a + x.mem, 0) },
    issues: ['plex: update available', 'sonarr: update available'],
  };

  // Follow the layout from the settings page, the same way the live snapshot does.
  const wanted = cardsToPoll(config.layout);
  const cards = [unraid, unifi, docker, ...media, ...network].filter((c) => wanted.has(cardOf(c.id)));
  const apps = wanted.has('docker') ? docker : null;
  const { sections, summary, attention } = arrange(config.layout, cards, apps);
  const shownCards = new Set(sections.flatMap((s) => s.cards.map((c) => c.id)));

  return {
    title: config.title,
    demo: true,
    refreshSeconds: config.refreshSeconds,
    cardsPerRow: config.cardsPerRow,
    generatedAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    summary,
    attention,
    system: Object.fromEntries([unraid, unifi].filter((c) => shownCards.has(c.id)).map((c) => [c.id, c])),
    sections,
    docker: apps,
  };
}
