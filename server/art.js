// Posters for the streams on the Plex, Jellyfin and Tautulli cards. The browser
// asks the dashboard (api/art?s=plex&k=…), and the dashboard fetches a small
// copy from the media server, so tokens and API keys never reach the page.
// Only artwork paths in each server's own format are accepted, and only from
// services that are set up, so this can't be used to fetch anything else.
// SHOW_POSTERS=false (Settings → General) turns posters off.
import { request, join } from './http.js';
import { config } from './config.js';

const WIDTH = 120;
const HEIGHT = 180;
const TTL = 6 * 3_600_000;
const RETRY_FAILED = 5 * 60_000;
const MAX_ENTRIES = 300;
const MAX_BYTES = 2_000_000;

// Plex artwork: /library/metadata/<id>/thumb/<timestamp> (also art, and without the timestamp).
const PLEX_PATH = /^\/library\/metadata\/\d+\/(thumb|art)(\/\d+)?$/;
// Jellyfin item ids: 32 hex characters.
const JELLYFIN_ID = /^[0-9a-f]{32}$/i;

/** The link a card uses for a poster. `version` changes when the artwork does, so browsers fetch the new one. */
export function artUrl(source, key, version = '') {
  if (!key || !config.showPosters) return undefined;
  return `api/art?s=${source}&k=${encodeURIComponent(key)}${version ? `&v=${encodeURIComponent(version)}` : ''}`;
}

/** Where to fetch the artwork from, or null if the request isn't allowed. */
function upstream(source, key) {
  if (!config.showPosters) return null;
  const size = { width: String(WIDTH), height: String(HEIGHT) };
  if (source === 'plex' && config.plex.enabled && PLEX_PATH.test(key)) {
    const q = new URLSearchParams({ ...size, minSize: '1', upscale: '1', url: key });
    return { url: join(config.plex.url, `/photo/:/transcode?${q}`), headers: { 'X-Plex-Token': config.plex.token } };
  }
  if (source === 'tautulli' && config.tautulli.enabled && PLEX_PATH.test(key)) {
    const q = new URLSearchParams({ apikey: config.tautulli.api_key, cmd: 'pms_image_proxy', img: key, ...size, fallback: 'poster' });
    return { url: join(config.tautulli.url, `/api/v2?${q}`) };
  }
  if (source === 'jellyfin' && config.jellyfin.enabled && JELLYFIN_ID.test(key)) {
    const q = new URLSearchParams({ fillWidth: size.width, fillHeight: size.height, quality: '85' });
    return { url: join(config.jellyfin.url, `/Items/${key}/Images/Primary?${q}`), headers: { 'X-Emby-Token': config.jellyfin.api_key } };
  }
  return null;
}

const cache = new Map(); // "source|key|version" -> { t, promise }

/** Forget cached posters, for example when a media server's settings change. */
export function clearArt() {
  cache.clear();
}

async function fetchArt(from) {
  const { data, headers } = await request(from.url, { headers: { Accept: 'image/*', ...(from.headers || {}) }, buffer: true });
  const type = String(headers['content-type'] || '').split(';')[0].trim();
  if (!type.startsWith('image/')) throw new Error(`Not an image (${type || 'no type'})`);
  if (data.length > MAX_BYTES) throw new Error('Image too large');
  return { type, body: data };
}

/** Answer GET api/art. Returns nothing: it writes the response itself. */
export async function serveArt(url, res) {
  const source = url.searchParams.get('s') || '';
  const key = url.searchParams.get('k') || '';
  const from = upstream(source, key);
  const fail = (status) => {
    res.writeHead(status, { 'Cache-Control': 'no-store', 'Content-Type': 'text/plain' });
    res.end();
  };
  if (!from) return fail(404);

  const id = `${source}|${key}|${url.searchParams.get('v') || ''}`;
  let entry = cache.get(id);
  if (!entry || Date.now() - entry.t > (entry.failed ? RETRY_FAILED : TTL)) {
    const fresh = { t: Date.now(), promise: fetchArt(from) };
    fresh.promise.catch(() => { fresh.failed = true; }); // don't ask again for a while
    cache.delete(id);
    cache.set(id, fresh);
    if (cache.size > MAX_ENTRIES) cache.delete(cache.keys().next().value); // drop the oldest
    entry = fresh;
  }
  try {
    const { type, body } = await entry.promise;
    res.writeHead(200, {
      'Content-Type': type,
      'Content-Length': body.length,
      'Cache-Control': 'private, max-age=86400',
      'X-Content-Type-Options': 'nosniff',
    });
    res.end(body);
  } catch (err) {
    if (process.env.DEBUG) console.warn(`[art] ${source}: ${err.message}`);
    fail(502);
  }
}
