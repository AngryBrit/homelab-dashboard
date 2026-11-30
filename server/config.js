// Every setting comes from an environment variable or from the settings page.
// Environment variables win, but only when they have a value: unRAID templates
// pass every field, including blank ones, and a blank field shouldn't lock the
// setting in the UI.
import { getValue } from './store.js';
import { readLayout } from './layout.js';

/** The environment variable's value, or null when it's unset or blank. */
export function fromEnv(key) {
  const v = process.env[key];
  return v != null && v.trim() !== '' ? v.trim() : null;
}

const defaultLookup = (key) => fromEnv(key) ?? (getValue(key) ?? '').trim();

function parseChecks(raw) {
  // "Name|http://host:port|icon; Other|https://..." (icon optional)
  return raw
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((entry, i) => {
      const [name, url, icon] = entry.split('|').map((s) => s.trim());
      return { id: `check-${i}`, name: name || url, url, icon: icon || '' };
    })
    .filter((c) => c.url);
}

function parseStorage(raw) {
  // "Array=/host/mnt/user,Cache=/host/mnt/cache"
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((pair) => {
      const [label, path] = pair.includes('=') ? pair.split('=') : [pair, pair];
      return { label: label.trim(), path: path.trim() };
    });
}

/** Build the config object. `lookup(key)` returns a trimmed string ('' when unset). */
export function buildConfig(lookup = defaultLookup) {
  const env = (k, d = '') => lookup(k) || d;
  const bool = (k, d = false) => {
    const v = env(k);
    return v ? ['1', 'true', 'yes', 'on'].includes(v.toLowerCase()) : d;
  };
  const int = (k, d) => {
    const n = parseInt(env(k), 10);
    return Number.isFinite(n) ? n : d;
  };
  const list = (k, d = '') => env(k, d).split(',').map((s) => s.trim()).filter(Boolean);

  /** A service is enabled when every listed key has a value. */
  function svc(prefix, keys, extra = {}) {
    const values = {};
    for (const key of keys) values[key.toLowerCase()] = env(`${prefix}_${key}`);
    const enabled = keys.every((k) => values[k.toLowerCase()]);
    const url = values.url?.replace(/\/+$/, '');
    return { enabled, ...values, url, link: env(`${prefix}_LINK`) || url, ...extra };
  }

  return {
    port: int('PORT', 3000),
    title: env('DASHBOARD_TITLE', 'HomeLab'),
    refreshSeconds: Math.max(10, int('REFRESH_SECONDS', 30)),
    demo: bool('DEMO') || process.argv.includes('--demo'),
    timezone: env('TZ'),

    // Sections and the cards in them (see layout.js). Hidden sections aren't polled.
    layout: readLayout(env('DASHBOARD_LAYOUT')),

    unraid: {
      ...svc('UNRAID', ['URL', 'API_KEY']),
      enabled: true, // always shown: falls back to /proc and statfs without the API
      name: env('UNRAID_NAME', 'unRAID'),
      storage: parseStorage(env('STORAGE_PATHS')),
      procPath: env('HOST_PROC', '/proc'),
    },

    docker: {
      host: env('DOCKER_HOST', 'unix:///var/run/docker.sock'),
      enabled: !bool('DOCKER_DISABLED'),
      hide: list('DOCKER_HIDE', 'homelab-dashboard'), // the dashboard's own container
      showStopped: bool('DOCKER_SHOW_STOPPED'),
      updateStatusFile: env('DOCKER_UPDATE_STATUS_FILE', '/host/unraid-update-status.json'),
    },

    unifi: {
      ...svc('UNIFI', ['URL']),
      apiKey: env('UNIFI_API_KEY'),
      username: env('UNIFI_USERNAME'),
      password: env('UNIFI_PASSWORD'),
      site: env('UNIFI_SITE', 'default'),
      // "unifios" for UDM/UDR/Cloud Gateways, "classic" for a self-hosted Network application
      controller: env('UNIFI_CONTROLLER', 'unifios').toLowerCase(),
      name: env('UNIFI_NAME', ''),
    },

    plex: svc('PLEX', ['URL', 'TOKEN']),
    tautulli: svc('TAUTULLI', ['URL', 'API_KEY']),
    jellyfin: svc('JELLYFIN', ['URL', 'API_KEY']),
    sonarr: svc('SONARR', ['URL', 'API_KEY']),
    radarr: svc('RADARR', ['URL', 'API_KEY']),
    prowlarr: svc('PROWLARR', ['URL', 'API_KEY']),
    seerr: svc('SEERR', ['URL', 'API_KEY'], { name: env('SEERR_NAME', 'Seerr') }),
    bazarr: svc('BAZARR', ['URL', 'API_KEY']),
    maintainerr: svc('MAINTAINERR', ['URL'], { apiKey: env('MAINTAINERR_API_KEY') }),
    deluge: svc('DELUGE', ['URL', 'PASSWORD']),
    qbittorrent: svc('QBIT', ['URL'], { apiKey: env('QBIT_API_KEY'), username: env('QBIT_USERNAME'), password: env('QBIT_PASSWORD') }),
    sabnzbd: svc('SABNZBD', ['URL', 'API_KEY']),
    nzbget: svc('NZBGET', ['URL'], { username: env('NZBGET_USERNAME'), password: env('NZBGET_PASSWORD') }),
    spotify: svc('YOUR_SPOTIFY', ['URL', 'TOKEN'], { link: env('YOUR_SPOTIFY_LINK') }),
    steam: {
      enabled: Boolean(env('STEAM_API_KEY') && env('STEAM_ID')),
      apiKey: env('STEAM_API_KEY'),
      steamId: env('STEAM_ID'),
      link: env('STEAM_LINK'),
    },
    authentik: svc('AUTHENTIK', ['URL', 'TOKEN']),
    cloudflared: {
      enabled: Boolean(env('CLOUDFLARED_METRICS_URL')),
      metricsUrl: env('CLOUDFLARED_METRICS_URL'),
      link: env('CLOUDFLARED_LINK', 'https://one.dash.cloudflare.com/'),
    },
    checks: parseChecks(env('HTTP_CHECKS')),
  };
}

// One shared object, updated in place, so every module that imported it sees changes.
export const config = buildConfig();

export function reloadConfig() {
  const next = buildConfig();
  for (const key of Object.keys(config)) delete config[key];
  Object.assign(config, next);
}
