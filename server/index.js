import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { timingSafeEqual } from 'node:crypto';
import { config } from './config.js';
import { start, snapshot, getSources } from './poller.js';
import { demoSnapshot } from './demo.js';
import { handleSettings } from './settings-api.js';
import { version, revision } from './version.js';
import { startUpdateCheck, updateInfo } from './update-check.js';
import { serveArt } from './art.js';

const BUILD = { version, ...(revision && { revision }) };

const PUBLIC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../public');
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json',
};
// Pages use relative links, so they're served without a trailing slash.
const PAGES = { '/': 'index.html', '/settings': 'settings.html' };

// Optional HTTP basic auth for when the dashboard is reachable beyond your LAN.
const AUTH_USER = process.env.DASHBOARD_USERNAME || '';
const AUTH_PASS = process.env.DASHBOARD_PASSWORD || '';

function authorised(req) {
  if (!AUTH_PASS) return true;
  const header = req.headers.authorization || '';
  if (!header.startsWith('Basic ')) return false;
  const given = Buffer.from(header.slice(6), 'base64');
  const expected = Buffer.from(`${AUTH_USER}:${AUTH_PASS}`);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

function send(res, status, body, type = 'application/json') {
  res.writeHead(status, {
    'Content-Type': type,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');

  if (url.pathname === '/api/health') return send(res, 200, { ok: true, ...BUILD });
  if (!authorised(req)) {
    res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="Dashboard"' });
    return res.end();
  }
  if (url.pathname === '/api/state') return send(res, 200, { ...(config.demo ? demoSnapshot(config) : snapshot()), ...BUILD, update: updateInfo() });
  if (url.pathname === '/api/art' && req.method === 'GET') return serveArt(url, res);
  if (await handleSettings(req, res, url)) return;
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { error: 'Method not allowed' });

  let rel;
  try {
    rel = PAGES[url.pathname] || decodeURIComponent(url.pathname).replace(/^\/+/, '');
  } catch {
    return send(res, 400, { error: 'Bad request' });
  }
  const file = path.resolve(PUBLIC, rel);
  if (!file.startsWith(PUBLIC + path.sep)) return send(res, 403, { error: 'Forbidden' });
  try {
    const data = await fs.readFile(file);
    send(res, 200, data, TYPES[path.extname(file)] || 'application/octet-stream');
  } catch {
    send(res, 404, { error: 'Not found' });
  }
});

server.listen(config.port, () => {
  const build = `v${version}${revision ? ` (${revision})` : ''}`;
  console.log(`Dashboard ${build} listening on http://0.0.0.0:${config.port}${config.demo ? ' (demo data)' : ''}`);
  start();
  startUpdateCheck();
  if (!config.demo && getSources().length <= 1) {
    console.log('Only unRAID is enabled. Add your services on the settings page (/settings) or with environment variables.');
  }
});

for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => process.exit(0));
