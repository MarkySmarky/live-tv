// The channel list is public: anyone can put any address in it. The TV stands on someone's own network.
import { test, expect, catalog } from './fixtures.mjs';

const LOCAL = /^https?:\/\/(192\.168\.|10\.|printer)/;

test('a list that names addresses on the TV\'s own network: none is contacted, on Home, in a list or in full screen', async ({ page }) => {
  const asked = [], bad = { ...catalog, updated: new Date().toISOString(), channels: catalog.channels.map((c, i) => ({ ...c, l: `http://192.168.1.${i + 1}/logo.png`, s: [{ u: `http://10.0.0.${i + 1}/a.m3u8`, q: '' }, { u: 'http://printer/on', q: '' }, ...c.s] })) };
  page.on('request', (r) => { if (LOCAL.test(r.url())) asked.push(r.url()); });
  await page.route('**/data/catalog.json', (r) => r.fulfill({ json: bad }));
  await page.goto('/');
  await expect(page.locator('.home h2').first()).toBeVisible({ timeout: 10000 });
  await page.evaluate(() => App.ctx.openList('country', 'IL'));
  await expect(page.locator('.screen:visible')).toContainText('i24 News');
  await page.waitForTimeout(600);   // the preview and the checks of the channels around it
  await page.evaluate(() => { const c = App.ctx.catalog; App.ctx.play(c.idsToChannels(['kan.il', 'i24.il']), 0); });
  await expect.poll(() => page.evaluate(() => window.__played.length)).toBeGreaterThan(0);
  await page.waitForTimeout(300);
  expect(asked).toEqual([]);
  expect((await page.evaluate(() => window.__played)).filter((u) => LOCAL.test(u))).toEqual([]);
});

for (const theme of ['sunset', 'signal']) test(`Home plays a channel by itself, but never from the TV's own network (${theme})`, async ({ page }) => {
  const asked = [], bad = { ...catalog, updated: new Date().toISOString(), channels: catalog.channels.map((c, i) => ({ ...c, l: `http://192.168.1.${i + 1}/logo.png`, s: [{ u: `http://10.0.0.${i + 1}/a.m3u8`, q: '' }] })) };
  page.on('request', (r) => { if (LOCAL.test(r.url())) asked.push(r.url()); });
  await page.addInitScript((id) => localStorage.setItem('livetv.v1', JSON.stringify({ settings: { theme: id } })), theme);
  await page.route('**/data/catalog.json', (r) => r.fulfill({ json: bad }));
  await page.goto('/');
  // No button pressed: Home tried the channel in focus, and found no address it may use.
  await expect.poll(() => page.evaluate(() => App.ctx && App.ctx.tuner.state.type), { timeout: 10000 }).toBe('offair');
  expect(asked).toEqual([]);
  expect((await page.evaluate(() => window.__played)).filter((u) => LOCAL.test(u))).toEqual([]);
});

test('the page runs no script from outside, and nothing the app itself needs is refused', async ({ page }) => {
  const refused = [];
  page.on('console', (m) => { if (/Content Security Policy/.test(m.text())) refused.push(m.text()); });
  await page.goto('/');
  await expect(page.locator('.home h2').first()).toBeVisible({ timeout: 10000 });
  expect(refused).toEqual([]);
  const ran = await page.evaluate(async () => {
    window.__ran = [];
    const box = document.createElement('div');
    box.innerHTML = '<img src="data:," onerror="window.__ran.push(1)">';
    document.body.appendChild(box);
    const s = document.createElement('script');
    s.textContent = 'window.__ran.push(2)';
    document.body.appendChild(s);
    const far = document.createElement('script');
    far.src = 'https://x.example/a.js';
    const answer = await new Promise((done) => { far.onload = () => done('loaded'); far.onerror = () => done('refused'); document.body.appendChild(far); });
    return [window.__ran, answer];
  });
  expect(ran).toEqual([[], 'refused']);
});
