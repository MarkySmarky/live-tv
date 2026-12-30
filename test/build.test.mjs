// scripts/build.mjs: one package folder per TV brand.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { tokenizer } from 'acorn';
import { brands, build, withoutComments } from '../scripts/build.mjs';

const tmp = () => mkdtempSync(join(tmpdir(), 'livetv-build-'));
const repo = (p) => new URL('../' + p, import.meta.url);

test('brands() lists the brand folders', () => {
  for (const b of ['browser', 'lg', 'samsung']) assert.ok(brands().includes(b), b);
});

test('lg build: the shared app, the LG adapter as js/platform.js, and appinfo.json', () => {
  const out = build('lg', { outDir: join(tmp(), 'lg') });
  assert.ok(existsSync(join(out, 'index.html')));
  assert.equal(readFileSync(join(out, 'js/platform.js'), 'utf8'), withoutComments(readFileSync(repo('platforms/lg/platform.js'), 'utf8')));
  assert.equal(JSON.parse(readFileSync(join(out, 'appinfo.json'), 'utf8')).id, 'com.family.livetv');
});

test('the notes for coding agents stay out of the package', () => {
  const out = build('lg', { outDir: join(tmp(), 'lg') });
  assert.ok(existsSync(repo('app/AGENTS.md')));
  assert.deepEqual(readdirSync(out, { recursive: true }).filter((f) => f.endsWith('.md')), []);
});

test('the package has no comment lines and no indents, and is otherwise the same code', () => {
  const out = build('browser', { outDir: join(tmp(), 'browser') });
  const files = readdirSync(repo('app/'), { recursive: true }).map(String);
  const tokens = (text) => Array.from(tokenizer(text, { ecmaVersion: 2017 }), (t) => [t.type.label, t.value && t.value.pattern || t.value]);
  for (const f of files.filter((x) => x.endsWith('.js'))) {
    const was = readFileSync(repo('app/' + f), 'utf8'), is = readFileSync(join(out, f), 'utf8');
    assert.doesNotMatch(is, /^\s*\/\//m, f);
    assert.doesNotMatch(is, /^ /m, f);
    assert.deepEqual(tokens(is), tokens(was), f);
  }
  const bare = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/;\s*}/g, '}').replace(/\s+/g, ' ').trim();
  for (const f of files.filter((x) => x.endsWith('.css'))) {
    const is = readFileSync(join(out, f), 'utf8');
    assert.ok(!is.includes('/*'), f);
    assert.ok(bare(is) === bare(readFileSync(repo('app/' + f), 'utf8')), f);
  }
});

test('samsung build has config.xml and no LG manifest', () => {
  const out = build('samsung', { outDir: join(tmp(), 'samsung') });
  assert.ok(existsSync(join(out, 'config.xml')));
  assert.ok(!existsSync(join(out, 'appinfo.json')));
});

test('the speed readout is only in a build that asks for it, under the same app id', () => {
  const plain = build('lg', { outDir: join(tmp(), 'lg') }), speed = build('lg', { outDir: join(tmp(), 'lg'), speed: true });
  const page = (out) => readFileSync(join(out, 'index.html'), 'utf8');
  assert.ok(!existsSync(join(plain, 'js/speed.js')));
  assert.ok(!page(plain).includes('speed.js'));
  assert.ok(existsSync(join(speed, 'js/speed.js')));
  assert.ok(page(speed).indexOf('js/speed.js') > page(speed).indexOf('js/app.js'));
  assert.ok(page(speed).indexOf('js/speed.js') < page(speed).indexOf('js/main.js'), 'it is there before the app starts');
  assert.equal(readFileSync(join(speed, 'appinfo.json'), 'utf8'), readFileSync(join(plain, 'appinfo.json'), 'utf8'));
});

// A new id installs a second app, with empty favorites.
test('the app ids never change', () => {
  const file = (p) => readFileSync(new URL('../platforms/' + p, import.meta.url), 'utf8');
  assert.equal(JSON.parse(file('lg/files/appinfo.json')).id, 'com.family.livetv');
  assert.match(file('samsung/files/config.xml'), /<tizen:application id="LiveTVapp1\.LiveTV" package="LiveTVapp1"/);
  assert.match(file('samsung/container.mjs'), /APP_ID = 'LiveTVapp1\.LiveTV'/);
  assert.match(file('android/container.mjs'), /APP_ID = 'com\.family\.livetv'/);
});

test('unknown or path-like brands are refused with the known list', () => {
  for (const bad of ['nope', '../app', '']) {
    // The list comes from the folders, so adding a brand never breaks this test.
    assert.throws(() => build(bad, { outDir: join(tmp(), 'x') }), (e) => /^Unknown brand /.test(e.message) &&
      e.message.endsWith('Known: ' + brands().join(', ')));
  }
});

test('building one brand leaves the other brands\' builds alone', () => {
  const dist = tmp();
  mkdirSync(join(dist, 'samsung'));
  writeFileSync(join(dist, 'samsung', 'keep.txt'), 'x');
  build('lg', { outDir: join(dist, 'lg') });
  build('lg', { outDir: join(dist, 'lg') });
  assert.ok(existsSync(join(dist, 'samsung', 'keep.txt')));
});
