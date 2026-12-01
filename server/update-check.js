// Checks GitHub for a newer release of the dashboard, so the page can say when
// one is out. It asks GitHub's API for the latest release every 6 hours and
// sends nothing about your setup. Turn it off with UPDATE_CHECK_DISABLED.
import { getJson } from './http.js';
import { config } from './config.js';
import { version } from './version.js';

const REPO = 'AngryBrit/homelab-dashboard';
const EVERY = 6 * 3_600_000;
const RETRY = 3_600_000; // after a failed check
const TICK = 10 * 60_000;

let latest = null; // { version, url }
let lastTry = 0;
let lastOk = 0;
let timer = null;

/** "1.10.0" -> [1, 10, 0]. Anything after a hyphen (pre-releases) is ignored. */
const parts = (v) => String(v).replace(/^v/, '').split('-')[0].split('.').map((n) => parseInt(n, 10) || 0);

/** True when version a is newer than b. */
export function isNewer(a, b) {
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0);
  return false;
}

async function check() {
  lastTry = Date.now();
  try {
    const r = await getJson(`https://api.github.com/repos/${REPO}/releases/latest`, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'homelab-dashboard' },
      insecure: false,
    });
    if (!r?.tag_name) throw new Error('No release found');
    latest = { version: r.tag_name.replace(/^v/, ''), url: r.html_url || `https://github.com/${REPO}/releases` };
    lastOk = Date.now();
  } catch (err) {
    console.warn(`[update check] ${err.message}`);
  }
}

function due() {
  if (config.updateCheckDisabled) return false;
  const now = Date.now();
  return lastOk ? now - lastOk >= EVERY && now - lastTry >= RETRY : now - lastTry >= RETRY || !lastTry;
}

/** Start checking: once now, then whenever a check is due. Safe to call more than once. */
export function startUpdateCheck() {
  if (timer) return;
  const tick = () => { if (due()) check(); };
  tick();
  timer = setInterval(tick, TICK);
  timer.unref?.();
}

/** For /api/state: the newest release, when it's newer than this one. Otherwise null. */
export function updateInfo() {
  if (config.updateCheckDisabled || !latest || !isNewer(latest.version, version)) return null;
  return { version: latest.version, url: latest.url };
}
