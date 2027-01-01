// The channel list comes straight from iptv-org, built on the TV in a background worker.
import { test, expect, catalog } from './fixtures.mjs';

test.use({ home: 'rows' });   // these walk over the Home with rows; full.spec.mjs has the other one

// A tiny iptv-org API: one fresh channel.
const RAW = {
  channels: [{ id: 'fresh.il', name: 'Fresh TV', country: 'IL', categories: ['news'], is_nsfw: false, closed: null }],
  streams: [{ channel: 'fresh.il', url: 'https://s.tv/fresh-ok.m3u8', quality: '720p', labels: [] }],
  logos: [], countries: [{ code: 'IL', name: 'Israel', flag: '' }], categories: [{ id: 'news', name: 'News' }], blocklist: [],
};
async function iptvOrg(page) {
  const asked = [];
  await page.route('https://iptv-org.github.io/api/*.json', (r) => {
    const f = r.request().url().split('/').pop().replace('.json', '');
    asked.push(f);
    return r.fulfill({ json: RAW[f], headers: { 'Access-Control-Allow-Origin': '*' } });
  });
  return asked;
}
// The list the TV remembers, from its IndexedDB (null when none).
const cached = (page) => page.evaluate(() => new Promise((resolve) => {
  const r = indexedDB.open('livetv', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('kv');
  r.onsuccess = () => {
    const g = r.result.transaction('kv').objectStore('kv').get('livetv.catalog');
    g.onsuccess = () => { r.result.close(); resolve(g.result ? JSON.parse(g.result) : null); };
  };
}));
// What the TV does when the person switches to another app (and back).
const setHidden = (page, hidden) => page.evaluate((h) => {
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => h });
  document.dispatchEvent(new Event('visibilitychange'));
}, hidden);

test('with no list in the package, the TV builds one from iptv-org', async ({ page }) => {
  await iptvOrg(page);
  await page.route('**/data/catalog.json', (r) => r.fulfill({ status: 404, body: '' }));
  await page.goto('/');
  await expect(page.locator('.row h2').first()).toHaveText('Israel', { timeout: 10000 });
  await expect(page.locator('.screen:visible')).toContainText('Fresh TV');
  expect((await cached(page)).channels.map((c) => c.n)).toEqual(['Fresh TV']);
});

test('an old list is refreshed from iptv-org in the background and remembered', async ({ page }) => {
  const asked = await iptvOrg(page);
  const workers = [];
  page.on('worker', (w) => workers.push(w));
  await page.goto('/');                                   // the packaged list is from 2026-01-01: stale
  await expect.poll(async () => (await cached(page)) && (await cached(page)).channels.length, { timeout: 10000 }).toBe(1);
  expect(asked.sort()).toEqual(['blocklist', 'categories', 'channels', 'countries', 'logos', 'streams']);
  expect(workers.length).toBe(1);                        // built off the screen's thread
});

test('the remembered list is used on the next launch, without asking iptv-org again', async ({ page }) => {
  const asked = await iptvOrg(page);
  await page.goto('/');
  await expect.poll(async () => !!(await cached(page)), { timeout: 10000 }).toBe(true);
  asked.length = 0;
  await page.reload();
  await expect(page.locator('.screen:visible h1')).toHaveText(/^Good /);
  await page.waitForTimeout(500);
  expect(asked).toEqual([]);                              // fresh (just built): no new download
});

test('a refreshed list waits until the app is out of sight, so the screen never jumps', async ({ page }) => {
  await iptvOrg(page);
  await page.goto('/');                                   // packaged list: Kan 11, i24 News, …
  await expect.poll(async () => !!(await cached(page)), { timeout: 10000 }).toBe(true);
  await page.waitForTimeout(200);
  await expect(page.locator('.screen:visible')).toContainText('Kan 11');   // still the list on screen
  await setHidden(page, true);
  await setHidden(page, false);
  await expect(page.locator('.screen:visible')).not.toContainText('Kan 11'); // fresh list: one channel
  await expect(page.locator('.screen:visible')).toContainText('Fresh TV');
});

test('a list an earlier version left in localStorage is removed (it crowded out favorites)', async ({ page }) => {
  await page.addInitScript(() => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('livetv.catalog', 'x'.repeat(1000)); } });
  await page.goto('/');
  await expect(page.locator('.screen:visible h1')).toHaveText(/^Good /);
  expect(await page.evaluate(() => localStorage.getItem('livetv.catalog'))).toBe(null);
});

// First launch with no list anywhere and iptv-org out of reach (TV offline): never a dead end.
async function firstLaunchOffline(page) {
  await page.route('**/data/catalog.json', (r) => r.fulfill({ status: 404, body: '' }));
  await page.goto('/');                                    // iptv-org is unreachable (fixtures)
  await expect(page.locator('#splash')).toContainText('Press OK to try again', { timeout: 10000 });
}

test('first launch offline: the message has no address or file name in it', async ({ page }) => {
  await page.addInitScript(() => { window.Worker = undefined; });   // built on the page: its errors carry the full address
  await firstLaunchOffline(page);
  await expect(page.locator('#splash .splash-text')).toHaveText('Could not get the channel list. Check that the TV is online. Press OK to try again.');
});

test('first launch offline: OK tries again once the TV is online', async ({ page }) => {
  await firstLaunchOffline(page);
  await iptvOrg(page);
  await page.keyboard.press('Enter');
  await expect(page.locator('.screen:visible')).toContainText('Israel', { timeout: 10000 });
  await expect(page.locator('#splash')).toBeHidden();
});

test('first launch offline: coming back to the app tries again', async ({ page }) => {
  await firstLaunchOffline(page);
  await iptvOrg(page);
  await setHidden(page, true);
  await setHidden(page, false);
  await expect(page.locator('.screen:visible')).toContainText('Israel', { timeout: 10000 });
});

test('a remembered list from an older app version is rebuilt at launch, not shown', async ({ page }) => {
  const asked = await iptvOrg(page);
  await page.goto('/');
  await expect.poll(async () => !!(await cached(page)), { timeout: 10000 }).toBe(true);
  await page.evaluate(() => new Promise((resolve) => {    // fresh, but without the format number
    const r = indexedDB.open('livetv', 1);
    r.onsuccess = () => {
      const old = { updated: new Date().toISOString(), countries: [{ code: 'FR', name: 'France', flag: '', count: 1 }],
        categories: [], channels: [{ id: 'old.fr', n: 'Old TV', c: 'FR', k: [], l: '', s: [{ u: 'https://s.tv/x', q: '' }] }] };
      const t = r.result.transaction('kv', 'readwrite');
      t.objectStore('kv').put(JSON.stringify(old), 'livetv.catalog');
      t.oncomplete = () => { r.result.close(); resolve(); };
    };
  }));
  asked.length = 0;
  await page.reload();
  await expect(page.locator('.screen:visible h1')).toHaveText(/^Good /, { timeout: 10000 });
  await expect(page.locator('.screen:visible')).toContainText('Israel');
  await expect(page.locator('.screen:visible')).not.toContainText('France');
  expect(asked.length).toBe(6);
});

test('the opening screen holds still; only a slow start shows a moving loader, until it waits on the person', async ({ page }) => {
  await page.route('**/data/catalog.json', (r) => r.fulfill({ status: 404, body: '' }));
  // Hold the download until the loader is checked, else it can fail first and stop the loader.
  let release;
  const held = new Promise((res) => { release = res; });
  await page.route('**/iptv-org.github.io/**', async (r) => { await held; await r.abort(); });
  await page.goto('/');
  await expect(page.locator('#splash .splash-title')).toHaveText('Live TV');
  await expect(page.locator('body')).toHaveClass(/^sky-\w+$/);   // lit like Home, by the time of day
  await expect(page.locator('#splash .app-icon')).toBeVisible();
  // Many moving things at once kept a TV busy while it had an app to start.
  expect(await page.evaluate(() => document.getAnimations().map((a) => a.animationName).sort())).toEqual(['loadsweep', 'show']);
  await expect(page.locator('#splash .loadbar')).toHaveCSS('opacity', '1');
  await expect(page.locator('#splash .splash-text')).toBeHidden();     // no status text while loading
  release();
  await expect(page.locator('#splash')).toContainText('Press OK to try again', { timeout: 10000 });
  await expect(page.locator('#splash .splash-text')).toBeVisible();
  await expect(page.locator('#splash .loadbar')).toBeHidden();
});

test('the opening screen is gone the moment Home is there', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => document.querySelector('.home'));
  expect(await page.evaluate(() => getComputedStyle(document.getElementById('splash')).display)).toBe('none');
});

// ----- the start copy: Home shows before the full list is read -----
// A second launch whose list is held back until release().
async function relaunch(page, { favorites = ['kan.il', 'f24.fr'], recent = ['tv.br'], between } = {}) {
  await page.addInitScript((d) => { if (!localStorage.getItem('livetv.v1')) localStorage.setItem('livetv.v1', JSON.stringify(d)); }, { favorites, recent });
  await page.goto('/');
  await expect(page.locator('.home .tile.focused')).toBeVisible();
  let release;
  const held = new Promise((r) => { release = r; });
  await page.route('**/data/catalog.json', async (r) => { await held; await r.fulfill({ json: { ...catalog, v: 3 } }); });
  if (between) await between();
  await page.reload();
  return { release };
}
const listIsIn = (page) => page.waitForFunction(() => App.ctx.catalog.data.channels.length > 4);

test('the next launch shows Home before the channel list is read, and keeps it when the list comes', async ({ page }) => {
  await page.route('**/data/catalog.json', (r) => r.fulfill({ json: { ...catalog, v: 3 } }));
  const list = await relaunch(page);
  await expect(page.locator('.home .row.favorites .tile')).toHaveCount(2);
  await expect(page.locator('#splash')).toBeHidden();
  await page.keyboard.press('ArrowUp');
  await expect(page.locator('.home .row.favorites .tile.focused')).toHaveCount(1);          // the focus moves already
  await page.evaluate(() => { document.querySelector('.home .tile.focused').mark = true; });
  list.release();
  await listIsIn(page);
  expect(await page.evaluate(() => document.querySelector('.home .tile.focused').mark)).toBe(true);   // nothing drawn again
});

test('a button that needs the full list waits for it, in order, and then works on all of it', async ({ page }) => {
  await page.route('**/data/catalog.json', (r) => r.fulfill({ json: { ...catalog, v: 3 } }));
  const list = await relaunch(page);
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Enter');
  await page.keyboard.press('PageUp');                                    // from Kan 11 to the next channel of its country
  await expect(page.locator('.player')).toHaveCount(0);
  list.release();
  await expect(page.locator('.player')).toBeVisible();
  await expect.poll(() => page.evaluate(() => App.ctx.tuner.channel.id)).toBe('i24.il');
});

test('a click waits for the full list too', async ({ page }) => {
  await page.route('**/data/catalog.json', (r) => r.fulfill({ json: { ...catalog, v: 3 } }));
  const list = await relaunch(page);
  const all = page.locator('.home .tile', { hasText: 'All countries' });
  await all.hover();                                                      // the pointer moves the focus, and the row comes up
  await expect(all).toHaveClass(/focused/);
  await all.click();                                                      // once it stands still
  await expect(page.locator('.countries-screen')).toHaveCount(0);
  list.release();
  await expect(page.locator('.countries-screen h1')).toHaveText('Countries');
});

test('a start copy that missed a favorite is put right when the list comes', async ({ page }) => {
  await page.route('**/data/catalog.json', (r) => r.fulfill({ json: { ...catalog, v: 3 } }));
  const list = await relaunch(page, { between: () => page.addInitScript(() => {
    const d = JSON.parse(localStorage.getItem('livetv.v1')); d.favorites = ['kan.il', 'f24.fr', 'erste.de']; localStorage.setItem('livetv.v1', JSON.stringify(d));
  }) });
  await expect(page.locator('.home .row.favorites .tile')).toHaveCount(2);
  list.release();
  await expect(page.locator('.home .row.favorites .tile')).toHaveCount(3);
});

test('without the full list, the favorites on Home still play', async ({ page }) => {
  await page.route('**/data/catalog.json', (r) => r.fulfill({ json: { ...catalog, v: 3 } }));
  await relaunch(page, { between: () => page.route('**/data/catalog.json', (r) => r.fulfill({ status: 404, body: '' })) });
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Enter');
  await expect.poll(() => page.evaluate(() => App.ctx.tuner.state.type), { timeout: 10000 }).toBe('playing');
});

test('an app set to start on the last channel, or on a theme with another Home, waits for the list', async ({ page }) => {
  await page.route('**/data/catalog.json', (r) => r.fulfill({ json: { ...catalog, v: 3 } }));
  const list = await relaunch(page, { between: () => page.evaluate(() => App.ctx.store.setChoice('startOn', 'favorites')) });
  await expect(page.locator('#splash')).toBeVisible();
  await page.waitForTimeout(300);
  await expect(page.locator('.home')).toHaveCount(0);
  list.release();
  await expect(page.locator('.screen.list')).toBeVisible();
});

for (const theme of ['sunset', 'signal']) {
  test.describe(`Home with a picture, ${theme}`, () => {
    test.use({ home: '' });
    test('a list that arrives while the app is out of sight starts no picture until the person is back', async ({ page }) => {
      await iptvOrg(page);
      let arrive;
      const wait = new Promise((r) => { arrive = r; });
      await page.route('https://iptv-org.github.io/api/*.json', async (r) => { await wait; await r.fallback(); });
      await page.addInitScript((d) => localStorage.setItem('livetv.v1', JSON.stringify(d)),
        { recent: ['kan.il'], pins: [{ type: 'country', id: 'IL' }], settings: { theme, autoPinned: 'IL' } });
      await page.goto('/');
      const video = page.locator('#video');
      await expect(video).toHaveAttribute('src', /kan-ok/);
      await setHidden(page, true);
      await expect(video).not.toHaveAttribute('src', /.+/);
      arrive();
      await expect.poll(async () => !!(await cached(page)), { timeout: 10000 }).toBe(true);
      await page.waitForTimeout(1500);                       // longer than a preview waits
      await expect(video).not.toHaveAttribute('src', /.+/);
      await setHidden(page, false);
      await expect(video).toHaveAttribute('src', /fresh-ok/);
    });
  });
}
