#!/usr/bin/env node
// Cuts a release: moves the "Unreleased" notes in CHANGELOG.md under a new
// version heading, bumps package.json, then commits and tags.
//
//   npm run release -- patch | minor | major | 1.4.0 | 1.4.0-rc.1
//   npm run release -- minor --dry-run      (show what would change)
//
// Push afterwards with: git push origin main --follow-tags
import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const ROOT = new URL('../', import.meta.url);
const PKG_FILE = new URL('package.json', ROOT);
const LOG_FILE = new URL('CHANGELOG.md', ROOT);
const SEMVER = /^(\d+)\.(\d+)\.(\d+)(-[0-9A-Za-z.-]+)?$/;

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const bump = args.find((a) => !a.startsWith('--'));

function fail(message) {
  console.error(`release: ${message}`);
  process.exit(1);
}

const git = (...a) => execFileSync('git', a, { cwd: ROOT, encoding: 'utf8' }).trim();

function nextVersion(current, how) {
  if (SEMVER.test(how || '')) return how;
  const m = current.match(SEMVER);
  if (!m) fail(`package.json version "${current}" isn't valid semver`);
  const [major, minor, patch] = m.slice(1, 4).map(Number);
  if (how === 'major') return `${major + 1}.0.0`;
  if (how === 'minor') return `${major}.${minor + 1}.0`;
  if (how === 'patch') return m[4] ? `${major}.${minor}.${patch}` : `${major}.${minor}.${patch + 1}`;
  fail('say which release: patch, minor, major, or an exact version such as 1.4.0');
}

const pkgText = readFileSync(PKG_FILE, 'utf8');
const current = JSON.parse(pkgText).version;
const version = nextVersion(current, bump);
const tag = `v${version}`;
const repo = JSON.parse(pkgText).repository?.url?.replace(/\.git$/, '');

if (!dryRun) {
  if (git('status', '--porcelain')) fail('commit or stash your changes first');
  if (git('tag', '--list', tag)) fail(`tag ${tag} already exists`);
}

// ---- CHANGELOG.md ----
let log = readFileSync(LOG_FILE, 'utf8');
const unreleased = log.match(/^## \[Unreleased\][^\n]*\n([\s\S]*?)(?=^## \[)/m);
if (!unreleased) fail('CHANGELOG.md needs a "## [Unreleased]" section above the previous release');
if (!unreleased[1].replace(/^\[[^\]]+\]: .*$/gm, '').trim()) fail('the Unreleased section in CHANGELOG.md is empty');
if (log.includes(`## [${version}]`)) fail(`CHANGELOG.md already has a section for ${version}`);

const today = new Date().toISOString().slice(0, 10);
log = log.replace(/^## \[Unreleased\][^\n]*\n/m, `## [Unreleased]\n\n## [${version}] - ${today}\n`);

// Compare links at the foot of the file.
if (repo) {
  const prev = `v${current}`;
  const prevExists = dryRun || git('tag', '--list', prev) !== '';
  const compare = prevExists ? `${repo}/compare/${prev}...${tag}` : `${repo}/releases/tag/${tag}`;
  const unreleasedLink = `[Unreleased]: ${repo}/compare/${tag}...HEAD`;
  log = /^\[Unreleased\]: .*$/m.test(log)
    ? log.replace(/^\[Unreleased\]: .*$/m, `${unreleasedLink}\n[${version}]: ${compare}`)
    : `${log.trimEnd()}\n\n${unreleasedLink}\n[${version}]: ${compare}\n`;
}

// ---- package.json (edit in place to keep its formatting) ----
const newPkg = pkgText.replace(/("version"\s*:\s*")[^"]+(")/, `$1${version}$2`);

if (dryRun) {
  console.log(`Would release ${current} -> ${version} (tag ${tag}).\n`);
  console.log(log.slice(0, log.indexOf('## [', log.indexOf(`## [${version}]`) + 4)).trimEnd());
  process.exit(0);
}

writeFileSync(LOG_FILE, log);
writeFileSync(PKG_FILE, newPkg);
git('add', 'CHANGELOG.md', 'package.json');
git('commit', '-m', `Release ${tag}`);
git('tag', '-a', tag, '-m', tag);

console.log(`Released ${tag}. Push it with:\n\n  git push origin ${git('branch', '--show-current')} --follow-tags\n`);
