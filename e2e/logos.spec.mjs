// A logo fits the box it is shown in: larger in a large one, smaller in a small one, and never blown up until it blurs.
import sharp from 'sharp';
import { test, expect, catalog } from './fixtures.mjs';

const SIZES = { 'kan.il': [800, 200], 'i24.il': [500, 500], 'tv.br': [90, 45], 'erste.de': [16, 16] };
const LIST = { ...catalog, updated: new Date().toISOString(), channels: catalog.channels.map((c) => ({ ...c, c: 'IL', l: SIZES[c.id] ? `https://logos.test/${SIZES[c.id].join('x')}.png` : '' })) };
const USED = { settings: { autoPinned: 'IL' }, pins: [{ type: 'country', id: 'IL' }], favorites: [], recent: Object.keys(SIZES) };
const png = (w, h) => sharp({ create: { width: w, height: h, channels: 4, background: '#0a6cff' } }).png().toBuffer();

async function open(page, saved = {}) {
  await page.route('https://logos.test/**', async (r) => r.fulfill({ contentType: 'image/png', body: await png(...r.request().url().match(/(\d+)x(\d+)/).slice(1).map(Number)) }));
  await page.route('**/data/catalog.json', (r) => r.fulfill({ json: LIST }));
  await page.addInitScript((d) => localStorage.setItem('livetv.v1', JSON.stringify(d)), { ...USED, ...saved });
  await page.goto('/');
  await expect(page.locator('.home .focused')).toHaveCount(1);
}

// How large each logo is drawn, and the box it stands in. Boxes are measured as laid out, not as scaled.
const drawn = (page, where) => page.locator(where + ' .has-logo > .logo.loaded').evaluateAll((all) => all.map((i) => {
  const s = Math.min(i.offsetWidth / i.naturalWidth, i.offsetHeight / i.naturalHeight), p = i.parentNode;
  return { size: i.naturalWidth + 'x' + i.naturalHeight, scale: s, w: i.naturalWidth * s / p.clientWidth, h: i.naturalHeight * s / p.clientHeight };
}));
const of = (list, size) => list.find((l) => l.size === size);

// Each fills the same part of its box, by its width or by its height, whichever it reaches first.
function fits(list, where) {
  for (const size of ['800x200', '500x500']) {
    const l = of(list, size);
    expect(l, `${size} in ${where}`).toBeTruthy();
    expect(Math.max(l.w / 0.68, l.h / 0.6), `${size} in ${where}`).toBeCloseTo(1, 1);
  }
}

test('a logo fills the same part of every box, small or large', async ({ page }) => {
  await open(page);
  await expect(page.locator('.home .has-logo')).toHaveCount(3);
  fits(await drawn(page, '.home'), 'Home');
  await page.evaluate(() => App.ctx.openList('country', 'IL'));
  await expect(page.locator('.wide .shelf .has-logo')).toHaveCount(3);
  fits(await drawn(page, '.wide .shelf'), 'a list');
  for (const cls of ['mini lit', 'big lit', 'art', 'lg']) {
    await page.evaluate(([c, list]) => {
      const box = document.body.appendChild(App.UI.el('div', 'screen player try'));
      list.forEach((ch) => box.appendChild(App.UI.plate(ch, c, true)).style.cssText = c === 'art' ? 'width:260px;height:146px' : c === 'lg' ? 'width:100px;height:58px' : c === 'mini lit' ? 'width:300px;height:168px' : '');
    }, [cls, LIST.channels.slice(0, 2)]);
    await expect(page.locator('.try .has-logo')).toHaveCount(2);
    fits(await drawn(page, '.try'), cls);
    await page.evaluate(() => document.querySelector('.try').remove());
  }
});

test('a small logo grows with its box, but never past one and a half times: more would blur', async ({ page }) => {
  await open(page);
  await expect(page.locator('.home .has-logo')).toHaveCount(3);
  const small = of(await drawn(page, '.home'), '90x45');
  expect(small.scale).toBeGreaterThan(1.4);
  expect(small.scale).toBeLessThanOrEqual(1.51);
});

test('a picture as small as a browser tab\'s is no logo on a card: the name stands there', async ({ page }) => {
  await open(page);
  await expect(page.locator('.home .has-logo')).toHaveCount(3);
  const card = page.locator('.home .tile.card', { hasText: 'Das Erste' });
  await expect(card.locator('.initials')).toBeVisible();
  await expect(card.locator('.logo')).toHaveCount(0);
});

test('a station\'s logo fills its square', async ({ page }) => {
  await open(page);
  await page.evaluate((s) => {
    const box = document.body.appendChild(App.UI.el('div', 'screen try'));
    box.appendChild(App.UI.disc(s, 'mini'));
  }, { id: 'rb:1', r: 1, n: 'Alef', c: 'IL', k: [], l: 'https://logos.test/500x500.png', s: [] });
  await expect(page.locator('.try .has-logo')).toHaveCount(1);
  expect((await drawn(page, '.try'))[0].h).toBeCloseTo(0.78, 1);
});
