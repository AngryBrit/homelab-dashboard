// Settings saved from the settings page, kept in <CONFIG_DIR>/settings.json:
//   { "values": { "SONARR_URL": "…", … }, "admin": { "salt": "…", "hash": "…" } }
// The file holds API keys, so it's written with owner-only permissions.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = path.resolve(process.env.CONFIG_DIR || fileURLToPath(new URL('../config', import.meta.url)));
const FILE = path.join(DIR, 'settings.json');

let data = { values: {}, admin: null };

function load() {
  try {
    const parsed = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    data = { values: {}, admin: null, ...parsed };
  } catch (err) {
    if (err.code !== 'ENOENT') console.warn(`Couldn't read ${FILE}: ${err.message}. Starting with no saved settings.`);
  }
}

function persist() {
  fs.mkdirSync(DIR, { recursive: true });
  const tmp = `${FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', { mode: 0o600 });
  fs.renameSync(tmp, FILE); // atomic, so a crash never leaves half a file
}

export const getValue = (key) => {
  const v = data.values[key];
  return typeof v === 'string' ? v : undefined;
};

/** Apply { KEY: 'value' | null } and save. null removes the saved value. */
export function setValues(updates) {
  const values = { ...data.values };
  for (const [k, v] of Object.entries(updates)) {
    if (v == null || v === '') delete values[k];
    else values[k] = v;
  }
  data = { ...data, values };
  persist();
}

export const getAdmin = () => data.admin;

export function setAdmin(admin) {
  data = { ...data, admin };
  persist();
}

/** Where settings live, and whether they'll survive the container being recreated. */
export function storageInfo() {
  const inDocker = fs.existsSync('/.dockerenv');
  let mounted = true;
  if (inDocker) {
    try {
      fs.mkdirSync(DIR, { recursive: true });
      mounted = fs.statSync(DIR).dev !== fs.statSync('/').dev;
    } catch {
      mounted = false;
    }
  }
  let writable = true;
  try {
    fs.mkdirSync(DIR, { recursive: true });
    fs.accessSync(DIR, fs.constants.W_OK);
  } catch {
    writable = false;
  }
  return { dir: DIR, persistent: mounted, writable };
}

load();
