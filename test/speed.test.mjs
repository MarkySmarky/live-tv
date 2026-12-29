// scripts/speed.mjs: what `tv speed` does to a TV, in which order, and what it refuses.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { speedRun, table, versionsFor } from '../scripts/speed.mjs';

const report = (start) => ({ engine: '68', start, screens: { home: { presses: 10, usual: 20, slowest: 40, fps: 55, stop: 30 } }, channels: { played: 4, usual: 900, slowest: 1500 } });
const same = { busy: false, favorites: 3, pins: 1, settings: '{}', home: '[]' };

// A TV that only remembers what was done to it.
function fakeTv({ kept = [same], tour = async () => report(700) } = {}) {
  const done = [], starts = [2300, 800, 700, 600];
  let looks = 0, n = 0;
  return { done, tv: {
    install: async (dir) => { done.push('install ' + dir); n = 0; },
    reopen: async () => { done.push('reopen'); },
    evaluate: async (js) => {
      if (js.includes('ready()')) return true;
      if (js.includes('tour()')) { done.push('tour'); return tour(); }
      if (js.includes('report()')) return report(starts[n++]);
      return kept[Math.min(looks++, kept.length - 1)];
    },
  } };
}
const version = (name, removed = []) => ({ name, build: () => ({ dir: name, remove: () => removed.push(name) }) });
const last = () => ({ dir: 'normal', remove: () => {} });
const quiet = { wait: async () => {}, log: () => {} };

test('each version: install, three reopens, the same presses; the normal app comes back last', async () => {
  const { tv, done } = fakeTv(), removed = [];
  const r = await speedRun(tv, [version('old', removed), version('new', removed)], last, quiet);
  const one = (v) => ['install ' + v, 'reopen', 'reopen', 'reopen', 'tour'];
  assert.deepEqual(done, [...one('old'), ...one('new'), 'install normal']);
  assert.deepEqual(removed, ['old', 'new']);
  assert.deepEqual(r.map((x) => x.version), ['old', 'new']);
  assert.deepEqual(r[0].start, { afterInstall: 2300, reopened: [800, 700, 600], usual: 700 });
});

test('nothing is touched while somebody watches or listens', async () => {
  const { tv, done } = fakeTv({ kept: [{ ...same, busy: true }] });
  await assert.rejects(speedRun(tv, [version('new')], last, quiet), (e) => e.who === 'human' && /watching/.test(e.message));
  assert.deepEqual(done, []);
});

test('it stops when the favorites changed, and still puts the normal app back', async () => {
  const { tv, done } = fakeTv({ kept: [same, { ...same, favorites: 2 }] });
  const results = [];
  await assert.rejects(speedRun(tv, [version('old'), version('new')], last, { ...quiet, results }), /favorites changed/);
  assert.deepEqual(results.map((r) => r.version), ['old'], 'what was measured is kept');
  assert.ok(!done.includes('install new'));
  assert.equal(done.at(-1), 'install normal');
});

test('a failure during the presses also puts the normal app back', async () => {
  const { tv, done } = fakeTv({ tour: async () => { throw new Error('The connection to the TV broke'); } });
  await assert.rejects(speedRun(tv, [version('new')], last, quiet), /broke/);
  assert.equal(done.at(-1), 'install normal');
});

test('the table puts the versions side by side, with a dash for a screen that one of them lacks', () => {
  const start = { afterInstall: 2300, reopened: [700], usual: 700 }, r = report(700);
  const text = table([{ version: 'old', ...r, start }, { version: 'new', ...r, start, screens: { ...r.screens, dial: r.screens.home } }]);
  assert.match(text, /old\s+new/);
  assert.match(text, /home: press, usual \/ slowest \(ms\)\s+20 \/ 40\s+20 \/ 40/);
  assert.match(text, /dial: press, usual \/ slowest \(ms\)\s+-\s+20 \/ 40/);
});

test('an unknown baseline is refused before anything happens', () => {
  assert.throws(() => versionsFor('lg', 'no-such-version'), /--baseline.*no-such-version/);
  assert.deepEqual(versionsFor('lg', '').list.map((v) => v.name), ['this folder']);
});
