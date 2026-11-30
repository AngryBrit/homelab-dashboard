// Runs every enabled collector on its own timer and keeps the latest result,
// so the browser always gets an instant answer from /api/state.
import { config } from './config.js';
import { card } from './util.js';
import { collectUnraid } from './collectors/unraid.js';
import { collectDocker } from './collectors/docker.js';
import { collectUnifi } from './collectors/unifi.js';
import { collectPlex, collectJellyfin } from './collectors/media.js';
import { collectSonarr, collectRadarr, collectProwlarr, collectSeerr } from './collectors/arr.js';
import { collectDeluge, collectQbittorrent } from './collectors/torrents.js';
import { collectBazarr, collectMaintainerr } from './collectors/media-tools.js';
import { collectSpotify, collectSteam } from './collectors/personal.js';
import { collectAuthentik, collectCloudflared, collectCheck } from './collectors/network.js';

const COLLECTOR_TIMEOUT = 25_000;

function source(id, section, enabled, run, meta, intervalSeconds = config.refreshSeconds) {
  return { id, section, enabled, run, meta: { id, ...meta }, interval: intervalSeconds * 1000 };
}

const c = config;
export const sources = [
  source('unraid', 'system', c.unraid.enabled, () => collectUnraid(c.unraid), { name: c.unraid.name, subtitle: 'Storage', icon: 'unraid', url: c.unraid.link, kind: 'system' }),
  source('unifi', 'system', c.unifi.enabled, () => collectUnifi(c.unifi), { name: 'UniFi', subtitle: 'Network', icon: 'unifi', url: c.unifi.link, kind: 'unifi' }),
  source('docker', 'apps', c.docker.enabled, () => collectDocker(c.docker), { name: 'Running apps', icon: 'docker', kind: 'docker' }),

  source('plex', 'media', c.plex.enabled, () => collectPlex(c.plex), { name: 'Plex', subtitle: 'Media server', icon: 'plex', url: c.plex.link }),
  source('deluge', 'media', c.deluge.enabled, () => collectDeluge(c.deluge), { name: 'Deluge', subtitle: 'Torrents', icon: 'deluge', url: c.deluge.link }),
  source('sonarr', 'media', c.sonarr.enabled, () => collectSonarr(c.sonarr), { name: 'Sonarr', subtitle: 'TV', icon: 'sonarr', url: c.sonarr.link }),
  source('spotify', 'media', c.spotify.enabled, () => collectSpotify(c.spotify), { name: 'Spotify', subtitle: 'Listening stats', icon: 'spotify', url: c.spotify.link }, 120),
  source('steam', 'media', c.steam.enabled, () => collectSteam(c.steam), { name: 'Steam', subtitle: 'Steam', icon: 'steam', url: c.steam.link }, 60),
  source('radarr', 'media', c.radarr.enabled, () => collectRadarr(c.radarr), { name: 'Radarr', subtitle: 'Movies', icon: 'radarr', url: c.radarr.link }),
  source('bazarr', 'media', c.bazarr.enabled, () => collectBazarr(c.bazarr), { name: 'Bazarr', subtitle: 'Subtitles', icon: 'bazarr', url: c.bazarr.link }),
  source('prowlarr', 'media', c.prowlarr.enabled, () => collectProwlarr(c.prowlarr), { name: 'Prowlarr', subtitle: 'Indexers', icon: 'prowlarr', url: c.prowlarr.link }),
  source('seerr', 'media', c.seerr.enabled, () => collectSeerr(c.seerr), { name: c.seerr.name, subtitle: 'Requests', icon: 'jellyseerr', url: c.seerr.link }),
  source('maintainerr', 'media', c.maintainerr.enabled, () => collectMaintainerr(c.maintainerr), { name: 'Maintainerr', subtitle: 'Clean-up', icon: 'maintainerr', url: c.maintainerr.link }, 120),
  source('jellyfin', 'media', c.jellyfin.enabled, () => collectJellyfin(c.jellyfin), { name: 'Jellyfin', subtitle: 'Media server', icon: 'jellyfin', url: c.jellyfin.link }),
  source('qbittorrent', 'media', c.qbittorrent.enabled, () => collectQbittorrent(c.qbittorrent), { name: 'qBittorrent', subtitle: 'Torrents', icon: 'qbittorrent', url: c.qbittorrent.link }),

  source('authentik', 'network', c.authentik.enabled, () => collectAuthentik(c.authentik), { name: 'Authentik', subtitle: 'SSO', icon: 'authentik', url: c.authentik.link }),
  source('cloudflared', 'network', c.cloudflared.enabled, () => collectCloudflared(c.cloudflared), { name: 'Cloudflare', subtitle: 'Tunnel', icon: 'cloudflare', url: c.cloudflared.link }),
  ...c.checks.map((chk) =>
    source(chk.id, 'network', true, () => collectCheck(chk), { name: chk.name, subtitle: 'HTTP check', icon: chk.icon, url: chk.url }),
  ),
].filter((s) => s.enabled);

const results = new Map(); // id -> { data, updatedAt, ms }

function withTimeout(promise, ms) {
  return Promise.race([promise, new Promise((_, reject) => setTimeout(() => reject(new Error(`No answer within ${ms / 1000} s`)), ms))]);
}

function offlineCard(meta, err) {
  let message = err?.message || String(err);
  if (err?.status === 401 || err?.status === 403) message += ' · check the API key or password';
  return card({
    ...meta,
    status: 'offline',
    error: message,
    note: { text: message, level: 'error' },
    issues: [`${meta.name}: ${message}`],
  });
}

async function runOnce(src) {
  const started = Date.now();
  let data;
  try {
    data = await withTimeout(src.run(), COLLECTOR_TIMEOUT);
  } catch (err) {
    data = offlineCard(src.meta, err);
    if (process.env.DEBUG) console.error(`[${src.id}]`, err);
    else console.warn(`[${src.id}] ${err.message}`);
  }
  results.set(src.id, { data, updatedAt: new Date().toISOString(), ms: Date.now() - started });
}

export function start() {
  for (const src of sources) {
    const loop = async () => {
      await runOnce(src);
      setTimeout(loop, src.interval).unref?.();
    };
    loop();
  }
  console.log(`Polling ${sources.length} sources: ${sources.map((s) => s.id).join(', ')}`);
}

export function snapshot() {
  const get = (id) => results.get(id)?.data;
  const bySection = (section) =>
    sources.filter((s) => s.section === section).map((s) => get(s.id) || { ...s.meta, status: 'loading', stats: [], issues: [] });

  const system = bySection('system');
  const media = bySection('media');
  const network = bySection('network');
  const docker = get('docker') || null;

  const counted = [...system, ...media, ...network].filter((x) => x.status !== 'loading');
  const attention = [];
  for (const x of [...counted, ...(docker ? [docker] : [])]) {
    for (const text of x.issues || []) attention.push({ id: x.id, name: x.name, status: x.status, text });
  }
  const updated = [...results.values()].map((r) => r.updatedAt).sort().pop();

  return {
    title: config.title,
    demo: false,
    refreshSeconds: config.refreshSeconds,
    generatedAt: new Date().toISOString(),
    updatedAt: updated || null,
    summary: {
      online: counted.filter((x) => x.status === 'online').length,
      warning: counted.filter((x) => x.status === 'warning').length,
      offline: counted.filter((x) => x.status === 'offline').length,
    },
    attention,
    system: Object.fromEntries(system.map((x) => [x.id, x])),
    sections: [
      { id: 'media', title: 'Media & apps', cards: media },
      { id: 'network', title: 'Network & security', cards: network },
    ].filter((s) => s.cards.length),
    docker,
  };
}
