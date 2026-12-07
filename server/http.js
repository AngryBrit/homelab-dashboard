// Minimal HTTP client built on node:http/https so we can:
//  - skip TLS verification for self-signed homelab certs (per request)
//  - talk to the Docker Engine API over a unix socket
//  - keep zero npm dependencies
import http from 'node:http';
import https from 'node:https';

const DEFAULT_TIMEOUT = 10_000;

export class HttpError extends Error {
  constructor(message, status, body) {
    super(message);
    this.status = status;
    this.body = body;
  }
}

/**
 * request(url, opts)
 *  opts.method, opts.headers, opts.body (string|object -> JSON), opts.form (object -> urlencoded)
 *  opts.insecure (default true: homelab certs are usually self-signed)
 *  opts.socketPath (unix socket; url then only supplies the path)
 *  opts.timeout (ms)
 *  opts.raw (return text instead of parsed JSON)
 *  opts.buffer (return the body as a Buffer, for images)
 * Resolves { status, headers, data, cookies } and rejects with HttpError on >= 400.
 */
export function request(url, opts = {}) {
  const u = new URL(url);
  const isHttps = u.protocol === 'https:';
  const lib = isHttps && !opts.socketPath ? https : http;
  const headers = { 'User-Agent': 'homelab-dashboard', Accept: 'application/json', ...(opts.headers || {}) };

  let body = opts.body;
  if (opts.form) {
    body = new URLSearchParams(opts.form).toString();
    headers['Content-Type'] = 'application/x-www-form-urlencoded';
  } else if (body !== undefined && typeof body !== 'string') {
    body = JSON.stringify(body);
    headers['Content-Type'] = headers['Content-Type'] || 'application/json';
  }
  if (body !== undefined) headers['Content-Length'] = Buffer.byteLength(body);

  const reqOpts = {
    method: opts.method || (body !== undefined ? 'POST' : 'GET'),
    headers,
    path: u.pathname + u.search,
    timeout: opts.timeout || DEFAULT_TIMEOUT,
  };
  if (opts.socketPath) {
    reqOpts.socketPath = opts.socketPath;
  } else {
    reqOpts.hostname = u.hostname.replace(/^\[|\]$/g, '');
    reqOpts.port = u.port || (isHttps ? 443 : 80);
    if (u.username) reqOpts.auth = `${decodeURIComponent(u.username)}:${decodeURIComponent(u.password)}`;
  }
  if (isHttps) reqOpts.rejectUnauthorized = opts.insecure === false;

  return new Promise((resolve, reject) => {
    const req = lib.request(reqOpts, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const buf = Buffer.concat(chunks);
        const text = opts.buffer ? '' : buf.toString('utf8');
        let data = opts.buffer ? buf : text;
        if (!opts.raw && !opts.buffer) {
          const type = res.headers['content-type'] || '';
          if (type.includes('json') || /^\s*[[{]/.test(text)) {
            try { data = JSON.parse(text); } catch { /* leave as text */ }
          }
        }
        const cookies = parseSetCookie(res.headers['set-cookie']);
        const result = { status: res.statusCode, headers: res.headers, data, cookies };
        if (res.statusCode >= 400) {
          reject(new HttpError(`HTTP ${res.statusCode} from ${u.host}${u.pathname}`, res.statusCode, data));
        } else {
          resolve(result);
        }
      });
    });
    req.on('timeout', () => req.destroy(new Error(`Timed out after ${reqOpts.timeout} ms (${u.host})`)));
    req.on('error', (err) => reject(friendlyError(err, u)));
    if (body !== undefined) req.write(body);
    req.end();
  });
}

export async function getJson(url, opts = {}) {
  return (await request(url, opts)).data;
}

function parseSetCookie(list) {
  const out = {};
  for (const line of list || []) {
    const [pair] = line.split(';');
    const i = pair.indexOf('=');
    if (i > 0) out[pair.slice(0, i).trim()] = pair.slice(i + 1).trim();
  }
  return out;
}

export function cookieHeader(jar) {
  return Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ');
}

function friendlyError(err, u) {
  const map = {
    ECONNREFUSED: 'Connection refused',
    EHOSTUNREACH: 'Host unreachable',
    ENOTFOUND: 'Host not found',
    ETIMEDOUT: 'Connection timed out',
    ECONNRESET: 'Connection reset',
    ENOENT: 'Socket not found',
    EACCES: 'Permission denied',
  };
  const msg = map[err.code] ? `${map[err.code]} (${u.host || 'socket'})` : err.message;
  const e = new Error(msg);
  e.code = err.code;
  return e;
}

/** Join a base URL and a path without doubling slashes. */
export function join(base, path) {
  return base.replace(/\/+$/, '') + '/' + path.replace(/^\/+/, '');
}
