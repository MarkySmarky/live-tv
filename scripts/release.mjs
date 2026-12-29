#!/usr/bin/env node
// Prepares a release: npm run release -- major|minor|patch
// Raises the version everywhere it is written and moves what is under "Unreleased" in CHANGELOG.md to it. It publishes
// nothing: merging the change to main does (.github/workflows/release.yml). Which kind to choose: CHANGELOG.md.
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { appVersion, section } from './release-notes.mjs';

const at = (p) => new URL('../' + p, import.meta.url);

// Where the app's version is written: what comes before it, and after it.
const VERSION_IN = {
  'app/js/config.js': /(\bversion: ')[\d.]+(')/,
  'platforms/lg/files/appinfo.json': /("version": ")[\d.]+(")/,
  'platforms/samsung/files/config.xml': /(<widget\b[^>]*? version=")[\d.]+(")/,
};
export const FILES = [...Object.keys(VERSION_IN), 'CHANGELOG.md'];

export function nextVersion(version, kind) {
  const [major, minor, patch] = version.split('.').map(Number);
  if (kind === 'major') return `${major + 1}.0.0`;
  if (kind === 'minor') return `${major}.${minor + 1}.0`;
  if (kind === 'patch') return `${major}.${minor}.${patch + 1}`;
  throw new Error('Say which kind of release: npm run release -- major, minor or patch (CHANGELOG.md says when to use which)');
}

// files: { path: text } → { version, files } with the next version written in each.
export function raise(files, kind) {
  const version = nextVersion(appVersion(), kind);
  const log = files['CHANGELOG.md'];
  if (!section(log, 'Unreleased')) throw new Error('CHANGELOG.md has nothing under Unreleased: a release needs notes');
  const out = { 'CHANGELOG.md': log.replace(/^## Unreleased\n/m, `## Unreleased\n\n## ${version}\n`) };
  for (const [path, re] of Object.entries(VERSION_IN)) {
    if (!re.test(files[path])) throw new Error(`${path}: no version found`);
    out[path] = files[path].replace(re, `$1${version}$2`);
  }
  return { version, files: out };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const { version, files } = raise(Object.fromEntries(FILES.map((f) => [f, readFileSync(at(f), 'utf8')])), process.argv[2]);
    for (const [path, text] of Object.entries(files)) writeFileSync(at(path), text);
    console.log(`${version} is ready: read its part of CHANGELOG.md, then open a pull request. Merging it publishes the release.`);
  } catch (e) { console.error(e.message); process.exitCode = 1; }
}
