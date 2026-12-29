// `npm run tv -- speed <brand> --tv <ip>`: how fast Live TV is on a real TV, with nobody at the remote.
// For each version: install it with the readout (tools/speed/speed.js), time its starts, press through the app, read the numbers.
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from './build.mjs';

const REPO = resolve(fileURLToPath(new URL('..', import.meta.url)));
const REOPENS = 3;
const git = (...args) => execFileSync('git', args, { cwd: REPO, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
const middle = (list) => list.slice().sort((a, b) => a - b)[Math.floor(list.length / 2)];

// Another version's app, taken from git without touching this folder.
export function buildRef(ref, brand, { speed = false } = {}) {
  const temp = mkdtempSync(join(tmpdir(), 'livetv-ref-')), root = join(temp, 'ref');
  git('worktree', 'add', '--detach', '--force', root, ref);
  try {
    if (existsSync(join(REPO, 'app/data'))) cpSync(join(REPO, 'app/data'), join(root, 'app/data'), { recursive: true });
    return { dir: build(brand, { root, outDir: join(temp, brand), speed }), remove: () => rmSync(temp, { recursive: true, force: true }) };
  } finally { git('worktree', 'remove', '--force', root); }
}

// What must be the same afterwards, and whether somebody is watching a channel or hearing a station. Works on any version of the app.
const KEPT = `(function () { var a = window.App && App.ctx, d = a && a.store.d;
  return d ? { busy: !!document.querySelector('.player') || !!(a.bar && a.bar.on), favorites: d.favorites.length, pins: d.pins.length, settings: JSON.stringify(d.settings), home: JSON.stringify(d.home) } : null; })()`;
const READY = `(function () { return !!(window.App && App.Speed && App.Speed.ready()); })()`;

async function until(tv, wait, expression) {
  for (let i = 0; i < 60; i++) {
    if (await tv.evaluate(expression).catch(() => false)) return;
    await wait(1000);
  }
  throw new Error('Live TV did not finish starting on the TV');
}

// tv: { evaluate(expression, ms), reopen(), install(dir) }.
async function measure(tv, dir, { wait, log }) {
  const start = async () => {
    await until(tv, wait, READY);
    await wait(10000);          // it keeps what the next start needs a few seconds after this one
    return (await tv.evaluate('App.Speed.report()')).start;
  };
  await tv.install(dir);
  const first = await start(), reopened = [];
  for (let i = 0; i < REOPENS; i++) { log(`Start ${i + 1} of ${REOPENS}…`); await tv.reopen(); reopened.push(await start()); }
  log('Pressing through the app (about a minute, silent)…');
  const r = await tv.evaluate('App.Speed.tour()', 240000);
  return { engine: r.engine, start: { afterInstall: first, reopened, usual: middle(reopened) }, screens: r.screens, channels: r.channels };
}

// results: filled as it goes, so that a run that breaks off keeps what it measured.
// versions: [{ name, build() → { dir, remove() } }], measured in this order. last: the normal app that stays on the TV.
export async function speedRun(tv, versions, last, { wait, log, results = [] }) {
  const before = await tv.evaluate(KEPT, 30000, 4).catch(() => null);   // null: not open
  if (before && before.busy) throw Object.assign(new Error('Somebody is watching or listening on this TV. Ask them, go back to Home and stop the radio, then run this again.'), { who: 'human' });
  let kept = before;
  try {
    for (const v of versions) {
      log(`Measuring ${v.name}…`);
      const b = v.build();
      try { results.push({ version: v.name, ...await measure(tv, b.dir, { wait, log }) }); } finally { b.remove(); }
      const now = await tv.evaluate(KEPT);
      kept = kept || now;
      for (const k of ['favorites', 'pins', 'settings', 'home']) if (now[k] !== kept[k]) throw new Error(`The person's ${k} changed during the test. Stop and look into it.`);
    }
  } finally {
    log('Putting the normal app back…');
    const b = last();
    try { await tv.install(b.dir); } finally { b.remove(); }
  }
  return results;
}

export function table(results) {
  const rows = [['', ...results.map((r) => r.version)], ['Start after installing (ms)', ...results.map((r) => r.start.afterInstall)], ['Start, reopened (ms)', ...results.map((r) => r.start.usual)]];
  for (const name of [...new Set(results.flatMap((r) => Object.keys(r.screens)))]) {
    const cell = (f) => results.map((r) => (r.screens[name] ? f(r.screens[name]) : '-'));
    rows.push([`${name}: press, usual / slowest (ms)`, ...cell((s) => `${s.usual} / ${s.slowest}`)], [`${name}: frames a second / longest stop (ms)`, ...cell((s) => `${s.fps} / ${s.stop}`)]);
  }
  rows.push(['Channel starts, usual / slowest (ms)', ...results.map((r) => `${r.channels.usual} / ${r.channels.slowest}`)]);
  return rows.map(([a, ...b]) => a.padEnd(48) + b.map((x) => String(x).padStart(16)).join('')).join('\n');
}

// The versions to measure: baseline (a git ref) first, then this folder.
export function versionsFor(brand, baseline) {
  const own = (speed) => () => ({ dir: build(brand, { speed }), remove: () => {} });
  const list = [{ name: 'this folder', build: own(true) }];
  if (baseline) {
    try { git('rev-parse', '--verify', '--quiet', '--end-of-options', `${baseline}^{commit}`); }
    catch { throw new Error(`--baseline: this folder's git doesn't know "${baseline}". Fetch it, or name a commit`); }
  }
  if (baseline) list.unshift({ name: baseline, build: () => buildRef(baseline, brand, { speed: true }) });
  return { list, last: own(false) };
}

// Kept outside the repo: ~/.livetv/<brand>/speed/. No address, no channel names.
export function save(stateDir, results) {
  const dir = join(stateDir, 'speed'), when = new Date().toISOString();
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${when.replace(/[:.]/g, '-')}.json`);
  writeFileSync(file, JSON.stringify({ when, commit: git('rev-parse', '--short', 'HEAD'), changed: git('status', '--porcelain') !== '', results }, null, 2) + '\n');
  return file;
}
