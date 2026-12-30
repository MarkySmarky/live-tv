// What keeps the project safe to clone, build and run: its dependencies, its workflows and how to report a problem.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { fromImgur } from '../scripts/fetch-logos.mjs';

const at = (p) => new URL('../' + p, import.meta.url);
const read = (p) => readFileSync(at(p), 'utf8');
const workflows = readdirSync(at('.github/workflows')).filter((f) => /\.ya?ml$/.test(f));

test('npm install brings only what every build needs: LG\'s tools are not in it', () => {
  // They pin old packages with known vulnerabilities that this repo can't override. platforms/lg/installer.mjs
  // has the agent install them in ~/.livetv/lg/, only for an LG TV.
  assert.ok(!read('package-lock.json').includes('@webos-tools/'), 'package-lock.json');
  assert.ok(!read('package.json').includes('@webos-tools/'), 'package.json');
});

test('every action in a workflow is pinned to a commit, with its version beside it', () => {
  for (const f of workflows) {
    for (const [line] of read('.github/workflows/' + f).matchAll(/^.*\buses:.*$/gm)) {
      assert.match(line, /uses: [\w./-]+@[0-9a-f]{40} # v\d+\.\d+\.\d+$/, `${f}: ${line.trim()}`);
    }
  }
});

test('every workflow may only read, unless one job says otherwise', () => {
  for (const f of workflows) {
    assert.match(read('.github/workflows/' + f), /^permissions:\n  contents: read\n(?! )/m, f);
  }
});

test('no checkout leaves its GitHub token on disk for later steps', () => {
  for (const f of workflows) {
    const t = read('.github/workflows/' + f);
    assert.equal((t.match(/persist-credentials: false/g) || []).length, (t.match(/uses: actions\/checkout@/g) || []).length, f);
  }
});

test('code scanning and the dependency audit run on pull requests, on main and every week', () => {
  const t = read('.github/workflows/security.yml');
  for (const re of [/^  pull_request:$/m, /^  push:\n    branches: \[main\]$/m, /^  schedule:$/m]) assert.match(t, re);
  assert.match(t, /language: \[javascript-typescript, java-kotlin, actions\]/);
  assert.match(t, /run: npm audit$/m);
});

test('Dependabot watches the npm packages and the actions', () => {
  const t = read('.github/dependabot.yml');
  assert.match(t, /package-ecosystem: npm/);
  assert.match(t, /package-ecosystem: github-actions/);
});

test('SECURITY.md says how to report a vulnerability in private, and CONTRIBUTING.md links it', () => {
  assert.ok(existsSync(at('SECURITY.md')));
  assert.match(read('SECURITY.md'), /security\/advisories\/new/);
  assert.ok(read('CONTRIBUTING.md').includes('(SECURITY.md)'));
});

test('nothing from outside may run in the app: its page allows scripts only from the package', () => {
  const [, csp] = read('app/index.html').match(/http-equiv="Content-Security-Policy" content="([^"]+)"/);
  const rules = Object.fromEntries(csp.split('; ').map((r) => [r.split(' ')[0], r.split(' ').slice(1).join(' ')]));
  assert.equal(rules['default-src'], "'none'");
  assert.equal(rules['script-src'], "'self' file:");
  assert.equal(rules['base-uri'], "'none'");
  assert.equal((csp.match(/unsafe/g) || []).length, 1, 'only for styles, which run nothing');
});

test('the logo step asks only imgur, whatever address the list names', () => {
  for (const u of ['https://i.imgur.com/a.png', 'https://imgur.com/a.png']) assert.ok(fromImgur(u), u);
  for (const u of ['http://192.0.2.1/admin?imgur.com', 'https://imgur.com.example.net/a', 'https://i.imgur.com:8443/a', 'http://i.imgur.com/a.png', 'https://x@192.0.2.1/imgur.com', '', undefined]) assert.ok(!fromImgur(u), String(u));
});

test('the preview answers only this computer, not the network it is on', () => {
  assert.match(read('scripts/serve.mjs'), /\.listen\(port, 'localhost'/);
});
