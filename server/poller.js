// Runs every enabled collector on its own timer and keeps the latest result,
// so the browser always gets an instant answer from /api/state. Saving the
// settings page calls start() again, which rebuilds the list and restarts the timers.
import { config } from './config.js';
import { card } from './util.js';
import { arrange, cardOf, cardsToPoll } from './layout.js';
import { collectUnraid } from './collectors/unraid.js';
import { collectDocker } from './collectors/docker.js';
import { collectUnifi, resetUnifi } from './collectors/unifi.js';
import { collectPlex, collectPlexWithTautulli, collectJellyfin, collectTautulli, resetPlex } from './collectors/media.js';
import { collectSonarr, collectRadarr, collectProwlarr, collectSeerr } from './collectors/arr.js';
import { collectDeluge, collectQbittorrent, resetDeluge, resetQbittorrent } from './collectors/torrents.js';
import { collectSabnzbd, collectNzbget } from './collectors/usenet.js';
import { collectBazarr, collectMaintainerr, resetBazarr } from './collectors/media-tools.js';
import { collectSpotify, collectSteam } from './collectors/personal.js';
import { clearArt } from './art.js';
import { collectAuthentik, collectCloudflared, collectCheck, resetCloudflared, resetChecks } from './collectors/network.js';

const COLLECTOR_TIMEOUT = 25_000;

function buildSources(c) {
  const source = (id, enabled, run, meta, intervalSeconds = c.refreshSeconds) =>
    ({ id, enabled, run, meta: { id, ...meta }, interval: intervalSeconds * 1000 });

  // With Plex and Tautulli both set up, Tautulli's figures go on the Plex card
  // (unless TAUTULLI_MERGE is off). Its own source is kept, marked as merged, so
  // Test connection still works, but start() doesn't poll or show it.
  const merged = c.plex.enabled && c.tautulli.enabled && c.tautulli.merge;

  return [
    source('unraid', c.unraid.enabled, () => collectUnraid(c.unraid), { name: c.unraid.name, subtitle: 'Storage', icon: 'unraid', url: c.unraid.link, kind: 'system' }),
    source('unifi', c.unifi.enabled, () => collectUnifi(c.unifi), { name: 'UniFi', subtitle: 'Network', icon: 'unifi', url: c.unifi.link, kind: 'unifi' }),
    source('docker', c.docker.enabled, () => collectDocker(c.docker), { name: 'Running apps', icon: 'docker', kind: 'docker' }),

    source('plex', c.plex.enabled, () => (merged ? collectPlexWithTautulli(c.plex, c.tautulli) : collectPlex(c.plex)), { name: 'Plex', subtitle: 'Media server', icon: 'plex', url: c.plex.link }),
    { ...source('tautulli', c.tautulli.enabled, () => collectTautulli(c.tautulli), { name: 'Tautulli', subtitle: 'Plex stats', icon: 'tautulli', url: c.tautulli.link }), mergedInto: merged ? 'plex' : null },
    source('deluge', c.deluge.enabled, () => collectDeluge(c.deluge), { name: 'Deluge', subtitle: 'Torrents', icon: 'deluge', url: c.deluge.link }),
    ...c.sonarr.map((s) => source(s.id, s.enabled, () => collectSonarr(s), { name: s.name, subtitle: 'TV', icon: 'sonarr', url: s.link })),
    source('spotify', c.spotify.enabled, () => collectSpotify(c.spotify), { name: 'Spotify', subtitle: 'Listening stats', icon: 'spotify', url: c.spotify.link }, 120),
    source('steam', c.steam.enabled, () => collectSteam(c.steam), { name: 'Steam', subtitle: 'Steam', icon: 'steam', url: c.steam.link }, 60),
    ...c.radarr.map((r) => source(r.id, r.enabled, () => collectRadarr(r), { name: r.name, subtitle: 'Movies', icon: 'radarr', url: r.link })),
    source('bazarr', c.bazarr.enabled, () => collectBazarr(c.bazarr), { name: 'Bazarr', subtitle: 'Subtitles', icon: 'bazarr', url: c.bazarr.link }),
    source('prowlarr', c.prowlarr.enabled, () => collectProwlarr(c.prowlarr), { name: 'Prowlarr', subtitle: 'Indexers', icon: 'prowlarr', url: c.prowlarr.link }),
    source('seerr', c.seerr.enabled, () => collectSeerr(c.seerr), { name: c.seerr.name, subtitle: 'Requests', icon: 'jellyseerr', url: c.seerr.link }),
    source('maintainerr', c.maintainerr.enabled, () => collectMaintainerr(c.maintainerr), { name: 'Maintainerr', subtitle: 'Clean-up', icon: 'maintainerr', url: c.maintainerr.link }, 120),
    source('jellyfin', c.jellyfin.enabled, () => collectJellyfin(c.jellyfin), { name: 'Jellyfin', subtitle: 'Media server', icon: 'jellyfin', url: c.jellyfin.link }),
    source('qbittorrent', c.qbittorrent.enabled, () => collectQbittorrent(c.qbittorrent), { name: 'qBittorrent', subtitle: 'Torrents', icon: 'qbittorrent', url: c.qbittorrent.link }),
    source('sabnzbd', c.sabnzbd.enabled, () => collectSabnzbd(c.sabnzbd), { name: 'SABnzbd', subtitle: 'Usenet', icon: 'sabnzbd', url: c.sabnzbd.link }),
    source('nzbget', c.nzbget.enabled, () => collectNzbget(c.nzbget), { name: 'NZBGet', subtitle: 'Usenet', icon: 'nzbget', url: c.nzbget.link }),

    source('authentik', c.authentik.enabled, () => collectAuthentik(c.authentik), { name: 'Authentik', subtitle: 'SSO', icon: 'authentik', url: c.authentik.link }),
    source('cloudflared', c.cloudflared.enabled, () => collectCloudflared(c.cloudflared), { name: 'Cloudflare', subtitle: 'Tunnel', icon: 'cloudflare', url: c.cloudflared.link }),
    ...c.checks.map((chk) =>
      source(chk.id, true, () => collectCheck(chk), { name: chk.name, subtitle: 'HTTP check', icon: chk.icon, url: chk.url }),
    ),
  ].filter((s) => s.enabled);
}

// Collectors that keep sessions or history between polls. Their state is
// cleared when their settings change, so nothing carries over to a new server.
const RESETS = {
  unifi: resetUnifi,
  plex: () => { resetPlex(); clearArt(); },
  jellyfin: clearArt,
  tautulli: clearArt,
  bazarr: resetBazarr,
  deluge: resetDeluge,
  qbittorrent: resetQbittorrent,
  cloudflared: resetCloudflared,
  checks: resetChecks,
};

export function resetState(groupIds) {
  for (const id of groupIds) RESETS[id]?.();
}

let sources = [];
let generation = 0; // bumped on every start(), so timers from before a restart stop
const results = new Map(); // id -> { data, updatedAt, ms }

export const getSources = () => sources;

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

async function collect(src) {
  try {
    return { data: await withTimeout(src.run(), COLLECTOR_TIMEOUT), err: null };
  } catch (err) {
    return { data: offlineCard(src.meta, err), err };
  }
}

async function runOnce(src, gen) {
  const started = Date.now();
  const { data, err } = await collect(src);
  if (gen !== generation) return; // settings changed while this was running
  if (err) {
    if (process.env.DEBUG) console.error(`[${src.id}]`, err);
    else console.warn(`[${src.id}] ${err.message}`);
  }
  results.set(src.id, { data, updatedAt: new Date().toISOString(), ms: Date.now() - started });
}

/** (Re)build the sources from the current config and start polling them. */
export function start() {
  const gen = ++generation;
  const wanted = cardsToPoll(config.layout);
  sources = buildSources(config).filter((s) => wanted.has(cardOf(s.id)) && !s.mergedInto);
  for (const id of results.keys()) if (!sources.some((s) => s.id === id)) results.delete(id);
  if (config.demo) return;

  for (const src of sources) {
    const loop = async () => {
      if (gen !== generation) return;
      await runOnce(src, gen);
      if (gen === generation) setTimeout(loop, src.interval).unref?.();
    };
    loop();
  }
  console.log(sources.length
    ? `Polling ${sources.length} sources: ${sources.map((s) => s.id).join(', ')}`
    : 'Polling nothing: no services are set up in the sections shown');
}

/**
 * Run one settings group's collector(s) once against a candidate config,
 * without touching the live results. Returns null if the group isn't set up.
 */
export async function testGroup(candidate, groupId) {
  // Test checks under their own ids, so they don't add to the live uptime history.
  const c = { ...candidate, checks: candidate.checks.map((chk) => ({ ...chk, id: `test-${chk.id}` })) };
  const all = buildSources(c);
  const picked = groupId === 'checks' ? all.filter((s) => s.id.startsWith('test-check-')) : all.filter((s) => s.id === groupId);
  if (!picked.length) return null;
  try {
    return await Promise.all(picked.map(async (s) => (await collect(s)).data));
  } finally {
    // A test may have signed in to a different server, so drop cached sessions
    // and library counts. The live card signs in again on its next poll.
    if (['unifi', 'plex', 'bazarr', 'deluge', 'qbittorrent'].includes(groupId)) resetState([groupId]);
    if (groupId === 'checks') resetChecks('test-');
  }
}

export function snapshot() {
  const get = (id) => results.get(id)?.data;
  const cards = sources.map((s) => get(s.id) || { ...s.meta, status: 'loading', stats: [], issues: [] });
  const docker = sources.some((s) => s.id === 'docker') ? get('docker') || null : null;
  const { sections, summary, attention } = arrange(config.layout, cards, docker);
  const shownCards = new Set(sections.flatMap((s) => s.cards.map((c) => c.id)));
  const updated = [...results.values()].map((r) => r.updatedAt).sort().pop();

  return {
    title: config.title,
    demo: false,
    refreshSeconds: config.refreshSeconds,
    cardsPerRow: config.cardsPerRow,
    generatedAt: new Date().toISOString(),
    updatedAt: updated || null,
    summary,
    attention,
    // unRAID and UniFi again by id, wherever they are in the layout.
    system: Object.fromEntries(cards.filter((c) => ['unraid', 'unifi'].includes(c.id) && shownCards.has(c.id)).map((c) => [c.id, c])),
    sections,
    docker,
  };
}
