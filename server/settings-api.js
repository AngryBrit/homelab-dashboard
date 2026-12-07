// /api/settings/* — the settings page's API.
//
// Protected by an admin password: chosen on first visit and stored as a scrypt
// hash, or set with the SETTINGS_PASSWORD environment variable. Signing in sets
// an HttpOnly, SameSite=Strict session cookie. Saved secrets are never sent
// back to the browser: the page only learns whether each one is set.
import { randomBytes, scryptSync, timingSafeEqual, createHash } from 'node:crypto';
import { GROUPS, SECTIONS, FIELDS } from './settings-schema.js';
import { fromEnv, buildConfig, reloadConfig } from './config.js';
import * as store from './store.js';
import { start, testGroup, resetState } from './poller.js';
import { CARDS, DEFAULT_LAYOUT, checkLayout, readLayout, resolveLayout } from './layout.js';

const COOKIE = 'hd_settings';
const SESSION_MS = 12 * 3600_000;
const MIN_PASSWORD = 8;
const MAX_BODY = 64 * 1024;

const sessions = new Map(); // token -> expiry time
const failures = new Map(); // ip -> { count, until }

// ---------- Helpers ----------

function send(res, status, body, headers = {}) {
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...headers,
  });
  res.end(JSON.stringify(body));
}

class ApiError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

async function readJson(req) {
  if (!String(req.headers['content-type'] || '').includes('application/json')) {
    throw new ApiError(415, 'Send JSON');
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) throw new ApiError(413, 'Too much data');
    chunks.push(chunk);
  }
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error();
    return body;
  } catch {
    throw new ApiError(400, 'That isn’t valid JSON');
  }
}

/** Refuse requests made from another site's page (on top of SameSite cookies). */
function sameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    return new URL(origin).host === req.headers.host;
  } catch {
    return false;
  }
}

function cookies(req) {
  const out = {};
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return out;
}

const clientIp = (req) => req.socket.remoteAddress || 'unknown';

// ---------- Password and sessions ----------

const sha = (s) => createHash('sha256').update(String(s)).digest();
const hashPassword = (password, salt = randomBytes(16).toString('hex')) =>
  ({ salt, hash: scryptSync(String(password), salt, 64).toString('hex') });

const passwordFromEnv = () => fromEnv('SETTINGS_PASSWORD');
const passwordSet = () => Boolean(passwordFromEnv() || store.getAdmin());

function checkPassword(password) {
  const fromEnvironment = passwordFromEnv();
  if (fromEnvironment) return timingSafeEqual(sha(password), sha(fromEnvironment));
  const admin = store.getAdmin();
  if (!admin?.salt || !admin?.hash) return false;
  const given = Buffer.from(hashPassword(password, admin.salt).hash, 'hex');
  const expected = Buffer.from(admin.hash, 'hex');
  return given.length === expected.length && timingSafeEqual(given, expected);
}

function validNewPassword(password) {
  if (typeof password !== 'string' || password.length < MIN_PASSWORD) {
    throw new ApiError(400, `Use at least ${MIN_PASSWORD} characters`);
  }
}

function newSession() {
  const token = randomBytes(32).toString('base64url');
  sessions.set(token, Date.now() + SESSION_MS);
  return { 'Set-Cookie': `${COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_MS / 1000}` };
}

const endSession = { 'Set-Cookie': `${COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0` };

function signedIn(req) {
  const token = cookies(req)[COOKIE];
  const expires = token && sessions.get(token);
  if (!expires) return false;
  if (expires < Date.now()) {
    sessions.delete(token);
    return false;
  }
  return true;
}

function throttle(req) {
  const f = failures.get(clientIp(req));
  if (f && f.until > Date.now()) {
    const minutes = Math.ceil((f.until - Date.now()) / 60_000);
    throw new ApiError(429, `Too many wrong passwords. Try again in ${minutes} min.`);
  }
}

function recordFailure(req) {
  const ip = clientIp(req);
  const f = failures.get(ip) || { count: 0, until: 0 };
  f.count += 1;
  if (f.count >= 10) {
    f.until = Date.now() + 15 * 60_000;
    f.count = 0;
  }
  failures.set(ip, f);
}

// ---------- Settings payload ----------

function payload() {
  return {
    sections: SECTIONS,
    groups: GROUPS.map((g) => ({
      id: g.id,
      section: g.section,
      title: g.title,
      icon: g.icon,
      help: g.help || '',
      test: Boolean(g.test),
      always: Boolean(g.always),
      extraOf: g.extraOf || null,
      fields: g.fields.map((f) => {
        const env = fromEnv(f.key);
        const saved = store.getValue(f.key);
        const isSecret = f.type === 'secret';
        return {
          key: f.key,
          label: f.label,
          type: f.type,
          help: f.help || '',
          placeholder: f.placeholder || '',
          unit: f.unit || '',
          options: f.options,
          min: f.min,
          max: f.max,
          pattern: f.pattern,
          patternMessage: f.patternMessage,
          pairLabels: f.pairLabels,
          default: f.default,
          required: Boolean(f.required),
          advanced: Boolean(f.advanced),
          locked: env != null,
          value: isSecret ? '' : env ?? saved ?? '',
          isSet: isSecret ? Boolean(env ?? saved) : undefined,
          // The layout editor works on the complete layout, and needs the card list and the default.
          ...(f.type === 'layout' && {
            layout: readLayout(env ?? saved ?? ''),
            defaultLayout: resolveLayout(DEFAULT_LAYOUT),
            cards: CARDS,
          }),
        };
      }),
    })),
    storage: store.storageInfo(),
  };
}

// ---------- Validation ----------

const HTTP_URL = /^https?:\/\/[^\s/?#]+[^\s]*$/i;

function validate(field, raw) {
  if (raw === null || raw === '') return null; // clear it
  if (typeof raw !== 'string') throw new Error('Enter text');
  if (field.type === 'layout') {
    if (raw.length > 20_000) throw new Error('That layout is too large');
    let parsed;
    try { parsed = JSON.parse(raw); } catch { throw new Error('The layout isn’t valid'); }
    return JSON.stringify(checkLayout(parsed));
  }
  const v = raw.trim();
  if (/[\r\n\0]/.test(v)) throw new Error('Use a single line');
  if (v.length > 4000) throw new Error('That’s too long');

  switch (field.type) {
    case 'url':
      if (!HTTP_URL.test(v)) throw new Error('Enter a full address starting with http:// or https://');
      new URL(v); // throws on anything malformed
      break;
    case 'dockerhost':
      if (!/^(unix:\/\/\/\S+|tcp:\/\/\S+|https?:\/\/\S+)$/i.test(v)) throw new Error('Use unix:///path/to/docker.sock or tcp://host:port');
      break;
    case 'number': {
      if (!/^\d+$/.test(v)) throw new Error('Enter a whole number');
      const n = Number(v);
      if (field.min != null && n < field.min) throw new Error(`The lowest is ${field.min}`);
      if (field.max != null && n > field.max) throw new Error(`The highest is ${field.max}`);
      break;
    }
    case 'bool':
      if (v !== 'true' && v !== 'false') throw new Error('Choose on or off');
      break;
    case 'select':
      if (!field.options.some(([value]) => value === v)) throw new Error('Choose one of the options');
      break;
    case 'checks':
      for (const entry of v.split(';').map((s) => s.trim()).filter(Boolean)) {
        const [name, url] = entry.split('|').map((s) => s.trim());
        if (!url || !HTTP_URL.test(url)) throw new Error(`Check “${name || entry}” needs an address starting with http:// or https://`);
      }
      break;
    case 'pairs':
      for (const pair of v.split(',').map((s) => s.trim()).filter(Boolean)) {
        const path = pair.includes('=') ? pair.split('=')[1].trim() : pair;
        if (!path.startsWith('/')) throw new Error(`“${pair}” needs a path starting with /`);
      }
      break;
  }
  if (field.pattern && !new RegExp(field.pattern).test(v)) throw new Error(field.patternMessage || 'That doesn’t look right');
  return v;
}

/** Check { KEY: value } edits. Returns the cleaned edits, or throws with per-field errors. */
function cleanEdits(values) {
  if (!values || typeof values !== 'object') throw new ApiError(400, 'Nothing to save');
  const clean = {};
  const errors = {};
  for (const [key, raw] of Object.entries(values)) {
    const field = FIELDS.get(key);
    if (!field) {
      errors[key] = 'Not a setting this page can change';
      continue;
    }
    if (fromEnv(key) != null) {
      errors[key] = `Set by the ${key} environment variable`;
      continue;
    }
    try {
      clean[key] = validate(field, raw);
    } catch (err) {
      errors[key] = err.message;
    }
  }
  if (Object.keys(errors).length) throw new ApiError(400, 'Some settings need fixing', { errors });
  return clean;
}

function summarise(card) {
  if (card.status === 'offline') return { ok: false, message: card.error || 'Couldn’t connect' };
  const parts = [];
  if (card.kind === 'docker') parts.push(`${card.running} running`);
  else if (card.kind === 'unifi') parts.push(`${card.clients?.total ?? 0} clients`, card.subtitle);
  else if (card.kind === 'system') parts.push(card.subtitle, card.hint);
  else {
    const unit = (u) => (!u ? '' : u === '%' ? '%' : ` ${u}`);
    parts.push(...(card.stats || []).slice(0, 3).map((s) => `${s.label} ${s.value}${unit(s.unit)}`));
  }
  const issue = card.issues?.[0];
  return {
    ok: true,
    warning: Boolean(issue),
    message: ['Connected', ...parts.filter(Boolean)].join(' · ') + (issue ? `. Needs attention: ${issue}` : ''),
  };
}

// ---------- Routes ----------

function requireSignIn(req) {
  if (!passwordSet()) throw new ApiError(403, 'Choose an admin password first');
  if (!signedIn(req)) throw new ApiError(401, 'Sign in to change settings');
}

const routes = {
  'GET /api/settings/status': (req) => ({
    passwordSet: passwordSet(),
    passwordFromEnv: Boolean(passwordFromEnv()),
    signedIn: passwordSet() && signedIn(req),
  }),

  'POST /api/settings/setup': async (req) => {
    const { password } = await readJson(req);
    if (passwordSet()) throw new ApiError(409, 'An admin password has already been chosen');
    validNewPassword(password);
    store.setAdmin(hashPassword(password));
    return [{ ok: true }, newSession()];
  },

  'POST /api/settings/login': async (req) => {
    throttle(req);
    const { password } = await readJson(req);
    if (!passwordSet()) throw new ApiError(403, 'Choose an admin password first');
    if (!checkPassword(password)) {
      recordFailure(req);
      throw new ApiError(401, 'That password isn’t right');
    }
    failures.delete(clientIp(req));
    return [{ ok: true }, newSession()];
  },

  'POST /api/settings/logout': (req) => {
    sessions.delete(cookies(req)[COOKIE]);
    return [{ ok: true }, endSession];
  },

  'POST /api/settings/password': async (req) => {
    requireSignIn(req);
    if (passwordFromEnv()) throw new ApiError(409, 'The password is set by the SETTINGS_PASSWORD environment variable');
    const { current, next } = await readJson(req);
    if (!checkPassword(current)) throw new ApiError(400, 'Your current password isn’t right', { errors: { current: 'That isn’t right' } });
    validNewPassword(next);
    store.setAdmin(hashPassword(next));
    sessions.clear(); // sign out everywhere else
    return [{ ok: true }, newSession()];
  },

  'GET /api/settings': (req) => {
    requireSignIn(req);
    return payload();
  },

  'PUT /api/settings': async (req) => {
    requireSignIn(req);
    const { values } = await readJson(req);
    const edits = cleanEdits(values);
    if (!store.storageInfo().writable) throw new ApiError(500, `Can’t write to ${store.storageInfo().dir}`);
    store.setValues(edits);
    reloadConfig();
    resetState(new Set(Object.keys(edits).map((k) => FIELDS.get(k).group)));
    start();
    console.log(`Settings saved: ${Object.keys(edits).join(', ')}`);
    return payload();
  },

  'POST /api/settings/test': async (req) => {
    requireSignIn(req);
    const { group, values = {} } = await readJson(req);
    const def = GROUPS.find((g) => g.id === group && g.test);
    if (!def) throw new ApiError(400, 'That can’t be tested');
    const edits = cleanEdits(Object.fromEntries(Object.entries(values).filter(([k]) => FIELDS.get(k)?.group === group)));
    // Unsaved edits on top of what's in force now. Secrets left out keep their saved value.
    const lookup = (key) => fromEnv(key) ?? (key in edits ? edits[key] ?? '' : (store.getValue(key) ?? '').trim());
    const cards = await testGroup(buildConfig(lookup), group);
    if (!cards) {
      // "Address" -> "address", but "API key" and "SteamID64" keep their capitals.
      const lower = (s) => (/^[A-Z][a-z]+(\s|$)/.test(s) ? s[0].toLowerCase() + s.slice(1) : s);
      const missing = def.fields.filter((f) => f.required).map((f) => lower(f.label));
      const message = missing.length ? `Fill in the ${missing.join(' and ')} first` : 'This is turned off';
      return { results: [{ ok: false, message }] };
    }
    return { results: cards.map((c) => ({ name: c.name, ...summarise(c) })) };
  },
};

/** Handles /api/settings/* requests. Returns false for any other path. */
export async function handleSettings(req, res, url) {
  if (url.pathname !== '/api/settings' && !url.pathname.startsWith('/api/settings/')) return false;
  const route = routes[`${req.method} ${url.pathname}`];
  try {
    if (!route) throw new ApiError(404, 'Not found');
    if (req.method !== 'GET' && !sameOrigin(req)) throw new ApiError(403, 'Cross-site request refused');
    const result = await route(req);
    const [body, headers] = Array.isArray(result) ? result : [result, {}];
    send(res, 200, body, headers);
  } catch (err) {
    if (err instanceof ApiError) return send(res, err.status, { error: err.message, ...err.extra }), true;
    console.error('[settings]', err);
    send(res, 500, { error: 'Something went wrong saving the settings. The container log has details.' });
  }
  return true;
}
