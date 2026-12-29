#!/usr/bin/env node
// The version the app shows, and what CHANGELOG.md says about it, for .github/workflows/release.yml:
//   node scripts/release-notes.mjs --version   → 1.0.0
//   node scripts/release-notes.mjs             → the notes of that version's release
//   node scripts/release-notes.mjs --preview   → the notes of the preview: what is new since that version
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = 'https://github.com/MarkySmarky/live-tv';
const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');

export const appVersion = () => /version:\s*'([\d.]+)'/.exec(read('app/js/config.js'))[1];

// The numbered versions in the changelog, newest first.
export function versions(changelog) {
  const list = [...changelog.matchAll(/^## (.+)$/gm)].map((m) => m[1].trim()).filter((v) => v !== 'Unreleased');
  const bad = list.find((v) => !/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(v));
  if (bad) throw new Error(`CHANGELOG.md: "${bad}" is not a version: write major.minor.patch, like 1.2.0`);
  return list;
}

// What stands under "## <title>"; '' when there is nothing.
export function section(changelog, title) {
  const part = changelog.split(/^## /m).slice(1).find((p) => p.split('\n')[0].trim() === title);
  return part ? part.split('\n').slice(1).join('\n').trim() : '';
}

// On a release page, a link to a file needs its full address.
const fullLinks = (text, ref) => text.replace(/\]\((?!https?:|#)([^)]+)\)/g, `](${REPO}/blob/${ref}/$1)`);

export function notes(changelog, version) {
  const text = section(changelog, version);
  if (!text) throw new Error(`CHANGELOG.md says nothing about ${version}: add a "## ${version}" part`);
  return fullLinks(text, `v${version}`);
}

const howTo = (ref) => `**Install or update** (favorites stay)
- Android TV, Google TV, Fire TV, car head units: \`LiveTV.apk\` ([how](${REPO}/blob/${ref}/docs/install.md#android-experimental))
- LG: \`LiveTV.ipk\` ([how](${REPO}/blob/${ref}/docs/install.md#with-an-app-no-commands))
- Samsung: no ready-made file, as each one is signed for its own TV ([how](${REPO}/blob/${ref}/docs/install.md))`;

export const releaseNotes = (changelog, version) => `${notes(changelog, version)}\n\n${howTo(`v${version}`)}`;

export function previewNotes(changelog, version) {
  const news = fullLinks(section(changelog, 'Unreleased'), 'main');
  return `What comes after ${version}, rebuilt on every merge and not released yet. Most people want ` +
    `[the newest release](${REPO}/releases/latest).\n\n${news || `Nothing new since ${version}.`}\n\n${howTo('main')}`;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const version = appVersion();
  const make = { '--version': () => version, '--preview': () => previewNotes(read('CHANGELOG.md'), version) }[process.argv[2]];
  console.log(make ? make() : releaseNotes(read('CHANGELOG.md'), version));
}
