import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { appVersion, notes, previewNotes, releaseNotes, versions } from '../scripts/release-notes.mjs';
import { FILES, nextVersion, raise } from '../scripts/release.mjs';

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');

test('the version the app shows matches every TV manifest', () => {
  const shown = /version:\s*'([\d.]+)'/.exec(read('app/js/config.js'))[1];
  assert.equal(JSON.parse(read('platforms/lg/files/appinfo.json')).version, shown);
  assert.match(read('platforms/samsung/files/config.xml'), new RegExp('version="' + shown.replace(/\./g, '\\.') + '"'));
});

test('CHANGELOG.md says what is in the version the app shows, and keeps a place for the next one', () => {
  assert.ok(notes(read('CHANGELOG.md'), appVersion()).length > 0);
  assert.match(read('CHANGELOG.md'), /^## Unreleased$/m);
});

test('release notes: only that version, with links that work on GitHub', () => {
  const log = '# Changelog\n\n## Unreleased\n\nnext\n\n## 1.1.0\n\nnew [guide](docs/a.md#b) [site](https://x.test)\n\n## 1.0.0\n\nold\n';
  assert.equal(notes(log, '1.1.0'), 'new [guide](https://github.com/MarkySmarky/live-tv/blob/v1.1.0/docs/a.md#b) [site](https://x.test)');
  assert.equal(notes(log, '1.0.0'), 'old');
  assert.throws(() => notes(log, '2.0.0'), /says nothing about 2\.0\.0/);
});

test('every version in CHANGELOG.md is one step after the one below it, and the app has the newest', () => {
  const list = versions(read('CHANGELOG.md'));
  assert.equal(list[0], appVersion());
  assert.equal(list.at(-1), '1.0.0');
  list.slice(0, -1).forEach((v, i) => {
    assert.ok(['major', 'minor', 'patch'].some((kind) => nextVersion(list[i + 1], kind) === v), `${v} doesn't follow ${list[i + 1]}`);
  });
  assert.throws(() => versions('## Unreleased\n\n## 1.1\n'), /"1\.1".*major\.minor\.patch/);
  assert.throws(() => versions('## 01.1.0\n'), /major\.minor\.patch/);
});

const LOG = '# Changelog\n\nHow versions work.\n\n## Unreleased\n\n- new [guide](docs/a.md)\n\n## 1.0.0\n\nold\n';

test('a release says what changed and which file is for which TV', () => {
  const text = releaseNotes(LOG, '1.0.0');
  assert.match(text, /^old\n/);
  for (const s of ['LiveTV.apk', 'LiveTV.ipk', 'Samsung', '/blob/v1.0.0/docs/install.md']) assert.ok(text.includes(s), s);
});

test('the preview says which version it comes after, and what is new since', () => {
  const text = previewNotes(LOG, '1.0.0');
  assert.match(text, /after 1\.0\.0/);
  assert.ok(text.includes('- new [guide](https://github.com/MarkySmarky/live-tv/blob/main/docs/a.md)'));
  assert.doesNotMatch(text, /old/);
  assert.match(previewNotes(LOG.replace(/- new.*\n/, ''), '1.0.0'), /Nothing new since 1\.0\.0/);
});

test('the next version: major, minor or patch, and nothing else', () => {
  assert.deepEqual(['major', 'minor', 'patch'].map((k) => nextVersion('1.9.3', k)), ['2.0.0', '1.10.0', '1.9.4']);
  for (const k of [undefined, '1.2.0', 'constructor']) assert.throws(() => nextVersion('1.0.0', k), /major, minor or patch/);
});

test('npm run release raises the version everywhere and moves what is unreleased under it', () => {
  const before = Object.fromEntries(FILES.map((f) => [f, read(f)]));
  before['CHANGELOG.md'] = LOG;
  const was = appVersion(), next = nextVersion(was, 'minor');
  const { version, files } = raise(before, 'minor');
  assert.equal(version, next);
  assert.deepEqual(Object.keys(files).sort(), [...FILES].sort());
  assert.ok(files['app/js/config.js'].includes(`version: '${next}'`));
  assert.equal(JSON.parse(files['platforms/lg/files/appinfo.json']).version, next);
  const xml = files['platforms/samsung/files/config.xml'];
  assert.ok(xml.includes(` version="${next}"`));
  assert.ok(xml.startsWith('<?xml version="1.0"') && xml.includes('required_version="2.3"'), 'only the app\'s own version');
  assert.equal(files['CHANGELOG.md'], LOG.replace('## Unreleased\n', `## Unreleased\n\n## ${next}\n`));
  assert.throws(() => raise({ ...before, 'CHANGELOG.md': LOG.replace(/- new.*\n/, '') }, 'minor'), /Unreleased/);
  assert.equal(JSON.parse(read('package.json')).scripts.release, 'node scripts/release.mjs');
});
