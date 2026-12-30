// scripts/speed.mjs: what `tv speed` does to a TV, in which order, and what it refuses.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SAVED, quoted, speedRun, table, tryRun, versionsFor } from '../scripts/speed.mjs';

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

test('with Live TV closed it asks first; --anyway goes on', async () => {
  const shut = fakeTv({ kept: [null, same] });
  await assert.rejects(speedRun(shut.tv, [version('new')], last, quiet), (e) => e.who === 'human' && /--anyway/.test(e.message));
  assert.deepEqual(shut.done, []);
  const free = fakeTv({ kept: [null, same] });
  assert.equal((await speedRun(free.tv, [version('new')], last, { ...quiet, anyway: true })).length, 1);
});

test('--try: one install, then the app as it is and each idea from a fresh start; the normal app comes back', async () => {
  const { tv, done } = fakeTv();
  tv.traced = async (js) => { done.push(js); return { value: report(1), work: { Paint: { times: 3, ms: 9, longest: 4 } } }; };
  const evaluate = tv.evaluate;
  let saved = 'mine';
  tv.evaluate = async (js) => (js === SAVED ? saved : js.includes('// put back') ? void (saved = js.includes('"mine"') ? 'mine' : 'lost') : /createElement|spy/.test(js) ? void (saved = 'changed', done.push(js.includes('spy') ? 'js' : 'css')) : evaluate(js));
  const r = await tryRun(tv, [{ name: 'flat', css: '.a{}' }, { name: 'other', js: 'spy()' }], 'dial', version('mine').build, last, quiet);
  const tour = 'App.Speed.tour("dial")';
  assert.deepEqual(done, ['install mine', tour, 'reopen', 'css', tour, 'reopen', 'js', tour, 'install normal']);
  assert.equal(saved, 'mine', 'an idea may change a setting: the person gets theirs back');
  assert.deepEqual(r.map((x) => x.version), ['as it is', 'flat', 'other']);
  assert.equal(r[1].work.Paint.times, 3);
  assert.match(table(r), /home: press/);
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

test('text for the TV stays text, whatever it holds', () => {
  const odd = '</script> // "x" \' \\ \n \u2028 \u2029 ${1}';
  assert.equal(new Function('return ' + quoted(odd))(), odd);
  assert.doesNotMatch(quoted(odd), /[<>/\u2028\u2029]/);
});
