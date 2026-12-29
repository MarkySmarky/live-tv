// Speed checks, run by `npm run perf` one at a time so other tests don't disturb the timings.
// They catch the app getting slower between versions; they don't predict the speed of a real TV.
import { readdirSync, statSync } from 'node:fs';
import { test, expect } from './fixtures.mjs';

const CPU_SLOWDOWN = 6;
const RUNS = 5;                 // each timing is the median of these

// Timings are about twice the slowest run seen on GitHub, whose machines differ by up to 2.5 times;
// counts and size don't depend on the machine, so they are tighter: about 1.2 times.
// Raise one only for a slowdown you accept, and say why in the pull request.
const LIMITS = {
  'launch to a usable Home (ms)': 1500,
  'later launch to Home (ms)': 900,
  'open Countries (ms)': 240,
  'open Categories (ms)': 100,
  'open a long list (ms)': 90,
  'key press to the next frame (ms)': 55,
  'slow frames while holding Down (ms)': 80,
  'switch theme (ms)': 80,
  'layouts per key press': 2.7,
  'layouts when the menu opens': 2.7,
  'layouts per key press on Home': 1.3,
  'change channel to the next frame (ms)': 80,
  'layouts per channel change': 1.3,
  'page elements on Home': 180,
  'page elements in a long list': 755,
  'JS and CSS (KB)': 325,       // raised from 230 to 320 for radio, and to 325 for its dancing bars
};

function check(name, value, where = '') {
  const line = `${name}${where && ' in ' + where}: ${Math.round(value * 10) / 10}, limit ${LIMITS[name]}`;
  console.log(line);
  expect.soft(value, line).toBeLessThanOrEqual(LIMITS[name]);
}

// As big as the real list, but invented: 180 countries, 29 categories, 10,000 channels.
function bigCatalog() {
  const countries = [{ code: 'IL', name: 'Israel', flag: '', count: 0 }];
  for (let i = 1; i < 180; i++) countries.push({ code: 'X' + i, name: 'Country ' + i, flag: '', count: 0 });
  const categories = Array.from({ length: 29 }, (_, i) => ({ id: 'c' + i, name: 'Category ' + i, count: 0 }));
  const channels = Array.from({ length: 10000 }, (_, i) => {
    const country = countries[i % 6 ? i % 180 : 0], category = categories[i % 29];   // Israel gets the long list
    country.count++; category.count++;
    return { id: 'perf' + i, n: 'Channel ' + i, c: country.code, k: [category.id], l: '', s: [{ u: `https://s/p${i}-ok.m3u8`, q: '' }] };
  });
  return { updated: new Date().toISOString(), countries, categories, channels };
}

const median = (list) => list.slice().sort((a, b) => a - b)[Math.floor(list.length / 2)];
async function medianOf(measure) {
  const times = [];
  for (let i = 0; i < RUNS; i++) times.push(await measure());
  return median(times);
}

async function launch(page) {
  await page.goto('/');
  const ready = await page.waitForFunction(() => document.querySelector('.home .tile.focused') && performance.now());
  return ready.jsonValue();     // counted from the start of the navigation
}

// Runs act in the page and waits until the browser has drawn the result.
const drawn = (page, act) => page.evaluate(`new Promise((done) => {
  const start = performance.now();
  (${act})();
  requestAnimationFrame(() => setTimeout(() => done(performance.now() - start)));
})`);

const elements = (page) => page.evaluate(() => document.querySelectorAll('*').length);
const openLongList = () => App.ctx.openList('country', 'IL');

let cdp;
test.beforeEach(async ({ page }) => {
  const json = bigCatalog();
  await page.route('**/data/catalog.json', (r) => r.fulfill({ json }));
  await page.addInitScript(() => {
    window.__press = (keyCode, repeat) => {
      const e = new Event('keydown', { bubbles: true, cancelable: true });
      Object.defineProperty(e, 'keyCode', { value: keyCode });
      Object.defineProperty(e, 'repeat', { value: repeat });
      document.dispatchEvent(e);
    };
    window.__down = (repeat) => window.__press(40, repeat);
  });
  cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU_SLOWDOWN });
});

test('launch', async ({ page }) => {
  check('launch to a usable Home (ms)', await medianOf(() => launch(page)));
  check('page elements on Home', await elements(page));
});

// Later launches show Home from the start copy, whatever the size of the list: this one never comes.
test('a later launch', async ({ page }) => {
  await page.addInitScript(() => { if (!localStorage.getItem('livetv.v1')) localStorage.setItem('livetv.v1', JSON.stringify({ favorites: Array.from({ length: 23 }, (_, i) => 'perf' + i * 6), recent: ['perf1', 'perf2'] })); });
  await page.route('**/data/catalog.json', (r) => r.fulfill({ json: { ...bigCatalog(), v: 3 } }));
  await launch(page);
  await page.route('**/data/catalog.json', () => {});
  check('later launch to Home (ms)', await medianOf(() => launch(page)));
  await expect(page.locator('.home .row.favorites .tile')).toHaveCount(23);
});

test('opening screens', async ({ page }) => {
  await launch(page);
  for (const [name, open] of [
    ['open Countries (ms)', () => App.ctx.openCountries()],
    ['open Categories (ms)', () => App.ctx.openCategories()],
    ['open a long list (ms)', openLongList]]) {
    check(name, await medianOf(async () => {
      const ms = await drawn(page, open);
      await drawn(page, () => App.ctx.back());
      return ms;
    }));
  }
});

test('moving through a long list', async ({ page }) => {
  test.setTimeout(60000);       // a slow app must reach its limits and say so, not time out
  await launch(page);
  await drawn(page, openLongList);
  await expect(page.locator('.screen:visible h1')).toHaveText('Israel');
  check('page elements in a long list', await elements(page));

  check('key press to the next frame (ms)', await medianOf(() => drawn(page, () => window.__down(false))));

  check('layouts per key press', await layoutsPer(page, () => window.__down(false)));

  const position = () => page.locator('.screen:visible .focused').innerText();
  const from = await position();
  // The 95th percentile of 60 frames: the slowest ones, without a single hiccup of the machine.
  check('slow frames while holding Down (ms)', await medianOf(() => page.evaluate(() => new Promise((done) => {
    const frames = []; let last = performance.now();
    requestAnimationFrame(function next() {
      const now = performance.now();
      frames.push(now - last); last = now;
      if (frames.length === 60) return done(frames.sort((a, b) => a - b)[56]);
      window.__down(true);
      requestAnimationFrame(next);
    });
  }))));
  expect(await position()).not.toBe(from);        // it really moved
});

async function layoutsIn(act) {
  const count = async () => (await cdp.send('Performance.getMetrics')).metrics.find((m) => m.name === 'LayoutCount').value;
  await cdp.send('Performance.enable');
  const before = await count();
  await act();
  return await count() - before;
}

// Layouts per press while act runs 20 times, one drawn frame each.
async function layoutsPer(page, act) {
  return await layoutsIn(async () => { for (let i = 0; i < 20; i++) await drawn(page, act); }) / 20;
}

test('moving around Home', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('livetv.v1', JSON.stringify({
    favorites: Array.from({ length: 30 }, (_, i) => 'perf' + i * 6), recent: ['perf1', 'perf2', 'perf3', 'perf4'] })));
  await launch(page);
  await expect(page.locator('.home .row.favorites .tile')).toHaveCount(30);
  await page.evaluate(() => { App.ctx.probe.warm = () => {}; });
  const focused = () => page.locator('.home .tile.focused').innerText();
  // Along Favorites, so the row scrolls under the focus on every press.
  await page.evaluate(() => { while (document.querySelector('.home .row.recent .focused')) window.__press(38, false); });
  const from = await focused();
  const right = () => window.__press(39, false);
  check('key press to the next frame (ms)', await medianOf(() => drawn(page, right)), 'Home');
  check('layouts per key press on Home', await layoutsPer(page, right));
  expect(await focused()).not.toBe(from);

  // The menu opens in one go: growing it frame by frame laid it out and drew it each time.
  await page.evaluate(() => { while (!document.querySelector('.menu.open')) window.__press(37, false); window.__press(39, false); });
  await page.waitForTimeout(300);
  check('layouts when the menu opens', await layoutsIn(async () => {
    await page.evaluate(() => window.__press(37, false));
    await page.waitForTimeout(300);
  }));
  await expect(page.locator('.menu.open')).toBeVisible();
});

test('changing channels in full screen', async ({ page }) => {
  await launch(page);
  await page.evaluate(() => App.ctx.play(App.ctx.catalog.listFor('country', 'IL'), 20));
  await expect.poll(() => page.evaluate(() => App.ctx.tuner.state.type)).toBe('playing');
  const next = () => window.__press(33, false);
  check('change channel to the next frame (ms)', await medianOf(async () => {
    await page.waitForTimeout(350);   // a quicker press only skips along, without tuning
    return drawn(page, next);
  }));
  check('layouts per channel change', await layoutsPer(page, next));
});

// Themes only change colours, so each must be as fast as the first: the same limit for all.
test('themes', async ({ page }) => {
  test.setTimeout(60000);
  await launch(page);
  const themes = await page.evaluate(() => App.Theme.all.map((t) => t.id));
  await drawn(page, () => App.ctx.openThemes());
  let next = 0;
  check('switch theme (ms)', await medianOf(async () => {
    await page.evaluate((id) => { window.__next = id; }, themes[next = (next + 1) % themes.length]);
    return drawn(page, () => App.Theme.apply(window.__next));
  }));
  await drawn(page, () => App.ctx.back());
  await drawn(page, openLongList);
  for (const id of themes) {
    await page.evaluate((t) => App.Theme.apply(t), id);
    await drawn(page, () => {});
    check('key press to the next frame (ms)', await medianOf(() => drawn(page, () => window.__down(false))), id);
  }
});

test('app size', () => {
  const dir = 'dist/browser';
  const files = readdirSync(dir, { recursive: true }).map(String).filter((f) => /\.(js|css)$/.test(f) && !f.startsWith('data'));
  check('JS and CSS (KB)', files.reduce((sum, f) => sum + statSync(`${dir}/${f}`).size, 0) / 1024);
});
