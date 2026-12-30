// tools/speed: the readout that a build with --speed shows on a real TV.
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from '../scripts/build.mjs';
import { evaluate, traced } from '../scripts/devtools.mjs';
import { test, expect, station, radioBrowser } from './fixtures.mjs';

test.beforeEach(async ({ page }) => {
  const out = build('browser', { outDir: join(mkdtempSync(join(tmpdir(), 'livetv-speed-')), 'browser'), speed: true });
  const file = (name, contentType) => (r) => r.fulfill({ contentType, body: readFileSync(join(out, name), 'utf8') });
  await page.route((url) => url.pathname === '/', file('index.html', 'text/html'));
  await page.route('**/js/speed.js', file('js/speed.js', 'text/javascript'));
  await page.goto('/');
  await expect(page.locator('.home .tile.focused')).toBeVisible();
  await expect(page.locator('#speed')).toBeAttached();   // a frame after Home: it counts no press before that
});

const line = (page, name) => page.locator('#speed div', { hasText: name });

test('the readout shows the start, and each screen\'s presses once the remote is quiet', async ({ page }) => {
  await expect(line(page, 'Start')).toHaveText(/^Start \d+\.\d s/);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(line(page, 'home')).toHaveText(/^home: 2 presses, usual \d+ ms, slowest \d+ ms, \d+ frames\/s, longest stop \d+ ms$/);
});

test('it times a channel from the choice to the picture, and never takes the focus or a click', async ({ page }) => {
  await page.keyboard.press('Enter');
  await expect(line(page, 'Channels')).toHaveText(/^Channels: 1 played, last \d+\.\d s, slowest \d+\.\d s$/);
  await page.keyboard.press('PageUp');
  await expect(line(page, 'Channels')).toHaveText(/^Channels: 2 played/);
  await expect(line(page, 'player')).toContainText('1 press,');
  expect(await page.evaluate(() => getComputedStyle(document.getElementById('speed')).pointerEvents)).toBe('none');
});

test('Radio has its own line, though it is drawn like Home', async ({ page }) => {
  await page.route(/radio-browser\.info/, (r) => r.abort());
  await page.evaluate(() => App.ctx.goSection('radio'));
  await page.keyboard.press('ArrowDown');
  await expect(line(page, 'radio')).toContainText('1 press,');
  await expect(line(page, 'home')).toHaveCount(0);
});

test('the menu has its own line, and a screen keeps its name whatever it is doing', async ({ page }) => {
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowDown');
  await expect(line(page, 'menu')).toContainText('2 presses,');    // opening it counts as the menu's
  await expect(line(page, 'home')).toHaveCount(0);
  await page.keyboard.press('ArrowRight');
  await page.evaluate(() => { App.ctx.goSection('search'); document.querySelector('.screen.search').classList.add('in-list', 'tuning'); });
  await page.keyboard.press('ArrowDown');
  await expect(line(page, 'search')).toContainText('1 press,');
});

test('the tour presses through the app by itself, silent, and leaves everything as it was', async ({ page }) => {
  test.setTimeout(90000);
  const stations = Array.from({ length: 30 }, (_, i) => station('Radio ' + i));
  await radioBrowser(page, (url) => url.endsWith('/servers') ? [{ name: 'a1.api.radio-browser.info' }] : url.includes('countrycode=') ? stations : []);
  await page.evaluate(() => { App.ctx.store.toggleFav('f24.fr'); App.ctx.store.addRecent('tv.br'); window.__loud = 0;
    setInterval(() => { if (!document.getElementById('video').muted && document.querySelector('.player')) window.__loud++; }, 50); });
  await expect.poll(() => page.evaluate(() => Object.keys(App.ctx.store.d.good))).toEqual(['kan.il']);   // Home's own picture plays, and is remembered
  const before = await page.evaluate(() => JSON.stringify(App.ctx.store.d));
  const r = await page.evaluate(() => App.Speed.tour());
  expect(Object.keys(r.screens).sort()).toEqual(['countries', 'dial', 'home', 'list', 'list, held', 'menu', 'player']);
  for (const [name, s] of Object.entries(r.screens)) {
    expect(s.presses, name).toBeGreaterThan(3);
    expect(s.slowest, name).toBeGreaterThanOrEqual(s.usual);
  }
  expect(r.channels.played).toBeGreaterThan(1);
  expect(r.start).toBeGreaterThan(0);
  expect(await page.evaluate(() => JSON.stringify(App.ctx.store.d))).toBe(before);
  expect(await page.evaluate(() => window.__loud)).toBe(0);
  await expect(page.locator('.home')).toBeVisible();
});

test('the live part waits for a picture before each press', async ({ page }) => {
  await page.evaluate(() => { Object.defineProperty(App.ctx.tuner, 'state', { get: () => ({ type: 'playing' }), set() {} }); });   // whatever Home tunes to
  const r = await page.evaluate(() => App.Speed.tour('live'));
  expect(Object.keys(r.screens)).toEqual(['home']);
  expect(r.screens.home.presses).toBe(8);
});

test('it draws nothing while a button is held: only afterwards', async ({ page }) => {
  await page.waitForTimeout(900);
  const changed = await page.evaluate(() => new Promise((done) => {
    let changes = 0, presses = 0;
    new MutationObserver(() => { changes++; }).observe(document.getElementById('speed'), { childList: true, subtree: true, characterData: true });
    const timer = setInterval(() => {
      const e = new Event('keydown', { bubbles: true, cancelable: true });
      Object.defineProperty(e, 'keyCode', { value: presses % 2 ? 37 : 39 });
      document.dispatchEvent(e);
      if (++presses === 15) { clearInterval(timer); done(changes); }
    }, 60);
  }));
  expect(changed).toBe(0);
  await expect(line(page, 'home')).toContainText('15 presses');
});

test('the numbers can be read from outside, through the browser\'s DevTools', async ({ playwright, baseURL }) => {
  const dir = mkdtempSync(join(tmpdir(), 'livetv-devtools-')), port = 9229;
  const other = await playwright.chromium.launchPersistentContext(dir, { ...test.info().project.use.launchOptions, args: [`--remote-debugging-port=${port}`] });
  try {
    const page = await other.newPage();
    await page.route('**/*', (r) => r.fulfill({ contentType: 'text/html', body: '<title>Live TV</title>' }));
    await page.goto(baseURL + '/com.family.livetv/');
    const base = `http://localhost:${port}`, match = 'com.family.livetv';
    expect(await evaluate(base, match, 'Promise.resolve({ title: document.title })')).toEqual({ title: 'Live TV' });
    const { value, work } = await traced(base, match, 'new Promise(function (go) { document.body.textContent = "x"; setTimeout(function () { go(7); }, 200); })');
    expect(value).toBe(7);
    expect(work.Paint.times).toBeGreaterThan(0);
    await expect(evaluate(base, match, 'nothing.here')).rejects.toThrow(/On the TV: ReferenceError/);
    await expect(evaluate(base, 'another.app', '1', { tries: 1 })).rejects.toThrow(/not open/);
    await expect(evaluate(base, match, 'new Promise(function () {})', { timeout: 300 })).rejects.toThrow(/in time/);
  } finally { await other.close(); }
});
