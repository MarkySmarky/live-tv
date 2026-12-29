// Source checks on the workflows (they can only really run on GitHub): the merge gate and the releases.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const wf = () => readFileSync(new URL('../.github/workflows/release.yml', import.meta.url), 'utf8');
const job = (name) => {
  const found = wf().split(/^jobs:$/m)[1].split(/^  (?=[a-z]+:$)/m).find((j) => j.startsWith(name + ':'));
  assert.ok(found, `no ${name} job`);
  return found;
};

test('merging a new version releases it by itself, with both packages and its notes, only from main', () => {
  assert.match(wf(), /^on:\n  push:\n    branches: \[main\]\n  workflow_dispatch:\n\n/m);
  const t = job('publish');
  assert.match(t, /^    needs: \[apk, ipk\]$/m);                        // a package that fails to build stops the release
  assert.match(t, /^    if: github\.ref == 'refs\/heads\/main'$/m);
  assert.match(t, /release-notes\.mjs > "\$RUNNER_TEMP\/notes\.md"/);
  assert.match(t, /gh release create "v\$VERSION" LiveTV\.apk LiveTV\.ipk --target "\$GITHUB_SHA" --latest /);
  assert.ok(t.indexOf('gh release create "v$VERSION"') < t.indexOf('gh release upload latest'), 'the release comes before the preview');
});

test('a version that is out is never replaced: later merges only refresh the preview', () => {
  const t = job('publish');
  assert.match(t, /if gh api "repos\/\$GH_REPO\/releases\/tags\/v\$VERSION" --silent 2>"\$RUNNER_TEMP\/err"; then/);
  assert.match(t, /grep -q 'HTTP 404'/);                                // GitHub being down isn't "not released yet"
  assert.doesNotMatch(t, /(edit|upload|delete) "?v\$/);
  assert.match(t, /release-notes\.mjs --preview/);
  assert.match(t, /gh release upload latest LiveTV\.apk LiveTV\.ipk --clobber/);
  assert.match(t, /gh release create latest --prerelease/);
});

test('the packages are made without a channel list', () => {
  assert.doesNotMatch(wf(), /npm run catalog|catalog\.json/);
  for (const [name, brand] of [['apk', 'android'], ['ipk', 'lg']]) assert.ok(job(name).includes(`if [ -e dist/${brand}/data ]`), name);
});

test('only the Android job sees the two keystore secrets, and never echoes them', () => {
  const t = job('apk');
  const names = [...t.matchAll(/secrets\.([A-Z0-9_]+)/g)].map((m) => m[1]);
  assert.deepEqual([...new Set(names)].sort(), ['ANDROID_KEYSTORE_B64', 'ANDROID_KEYSTORE_PWD']);
  assert.doesNotMatch(t, /echo[^\n]*\$\{?(KEYSTORE_B64|KEYSTORE_PWD|ANDROID_KEYSTORE)/);
  assert.match(t, /set ANDROID_KEYSTORE_B64\/ANDROID_KEYSTORE_PWD \(see platforms\/android\/AGENTS\.md\)/);
  assert.doesNotMatch(wf().replace(t, ''), /secrets\./);
});

test('the APK is packaged with the app\'s version and a number that always goes up', () => {
  assert.match(job('apk'), /PACKAGE_ONLY=1/);
  assert.match(job('apk'), /VERSION_CODE="\$\(\( \$\(date \+%s\) \/ 60 - 29453760 \)\)/);
  assert.match(job('apk'), /VERSION_NAME="\$\(node scripts\/release-notes\.mjs --version\)"/);
});

test('the LG package is made with the same webOS tools version as the installer', () => {
  const version = readFileSync(new URL('../platforms/lg/installer.mjs', import.meta.url), 'utf8').match(/TOOLS = '([\d.]+)'/)[1];
  assert.ok(job('ipk').includes(`@webos-tools/cli@${version}`), version);
});

test('only the job that builds nothing may write to the repo', () => {
  assert.match(job('ipk'), /ares-package/);
  for (const name of ['apk', 'ipk']) assert.doesNotMatch(job(name), /github\.token|contents: write/, name);
  assert.match(job('publish'), /contents: write/);
  assert.doesNotMatch(job('publish'), /ares-|npm |docker /);
});

test('the merge gate runs every scenario and the performance checks on each pull request', () => {
  const ci = readFileSync(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8');
  assert.match(ci, /^on:\s*\n\s+pull_request:\s*\n\s+push:/m);          // no path or branch filter
  const jobs = ci.split(/^  (?=[a-z0-9]+:$)/m);
  for (const [name, cmd] of [['test', 'npm test'], ['e2e', 'npm run e2e'], ['performance', 'npm run perf']]) {  // main requires these names
    const job = jobs.find((j) => j.startsWith(name + ':'));
    assert.ok(job, `no ${name} job`);
    assert.match(job, new RegExp(`run: ${cmd}$`, 'm'));
    assert.doesNotMatch(job, /^    (if|needs):/m);                         // a skipped job counts as passed
  }
  assert.doesNotMatch(ci, /continue-on-error|\|\| true/);
});

test('the linter runs in the test job, which main requires', () => {
  const ci = readFileSync(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8');
  assert.match(ci.split(/^  e2e:$/m)[0], /run: npm run lint$/m);
});

test('a leftover test.only fails CI instead of skipping the other scenarios', async () => {
  const before = process.env.CI;
  process.env.CI = 'true';
  try {
    const { default: config } = await import('../playwright.config.mjs?in-ci');
    assert.equal(config.forbidOnly, true);
  } finally {
    if (before === undefined) delete process.env.CI; else process.env.CI = before;
  }
});
