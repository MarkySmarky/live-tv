// The weather on Home: where it stands, and choosing it in Settings.
import { test, expect, press, weatherServer, radioBrowser, station } from './fixtures.mjs';

test.use({ home: 'rows' });   // these walk over the Home with rows; full.spec.mjs has the other one

const line = (page) => page.locator('#weather');
const open = async (page, settings = {}, say) => {
  await page.clock.setFixedTime(new Date('2026-12-23T12:00:00Z'));
  await page.addInitScript((s) => { if (!localStorage.getItem('livetv.v1')) localStorage.setItem('livetv.v1', JSON.stringify({ settings: { autoPinned: 'IL', ...s }, favorites: ['kan.il'], pins: [] })); }, settings);
  const asked = await weatherServer(page, say);
  await page.goto('/');
  await expect(page.locator('.home .focused')).toHaveCount(1);
  return asked;
};
const box = (page, sel) => page.locator(sel).first().boundingBox();
const apart = (a, b) => a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;
const setting = async (page, name) => {
  await page.evaluate(() => App.ctx.goSection('settings'));
  while (await page.locator('.setting.focused .sname').textContent() !== name) await press(page, 'ArrowDown');
};

test('a line under the clock on Home, only there, and it takes no focus', async ({ page }) => {
  await open(page);
  await expect(line(page)).toHaveText('18°Haifa');
  const w = await box(page, '#weather');
  for (const other of ['.home .row', '.hero-hi']) expect(apart(w, await box(page, other)), other).toBe(true);
  const clock = await box(page, '#clock');
  expect(Math.abs(w.x + w.width - clock.x - clock.width)).toBeLessThan(2);
  await page.evaluate(() => App.ctx.goSection('countries'));
  await expect(line(page)).toBeHidden();
  await press(page, 'Escape');
  await expect(line(page)).toBeVisible();
});

test('the widget: now and four days, off the greeting, the clock and the cards; the radio\'s player takes its place', async ({ page }) => {
  await radioBrowser(page, (url) => (url.endsWith('/servers') ? [{ name: 'a1.api.radio-browser.info' }] : [station('One'), station('Two')]));
  await open(page, { weather: 'widget' });
  await expect(page.locator('.wday')).toHaveText([/^Today18° 11°$/, /^Thu20° 10°$/, /^Fri21° 12°$/, /^Sat9° -2°$/]);
  await expect(page.locator('.wplace')).toHaveText('HaifaRain');
  const w = await box(page, '#weather');
  for (const other of ['.home .row', '.hero-hi', '#clock']) expect(apart(w, await box(page, other)), other).toBe(true);
  await page.evaluate(() => App.ctx.radio.load('IL').then((cat) => App.ctx.bar.take(cat.data.channels, 0, true)));
  await page.evaluate(() => { App.ctx.goSection('settings'); App.ctx.back(); });
  await expect(page.locator('#radiobar')).toBeVisible();
  await expect(line(page)).toHaveText('18°Haifa');
  expect(apart(await box(page, '#weather'), await box(page, '#radiobar'))).toBe(true);
});

test('Signal: the line stands beside the clock, off the picture, whichever is chosen', async ({ page }) => {
  await open(page, { theme: 'signal', weather: 'widget', h12: true }, { place: { city: 'Llanfairpwllgwyngyllgogerychwyrndrobwll' } });
  await expect(line(page)).toContainText('18°');
  const w = await box(page, '#weather');
  for (const other of ['#clock', '.stage-ring', '.stage-info']) expect(apart(w, await box(page, other)), other).toBe(true);
});

test('Home starts and works without the weather: no answer shows nothing', async ({ page }) => {
  await page.route(/open-meteo\.com|geojs\.io/, () => {});
  await page.goto('/');
  await expect(page.locator('.home .focused')).toHaveCount(1);
  await press(page, 'ArrowRight');
  await expect(line(page)).toBeHidden();
});

test('Settings: off asks nothing; units; and another town, found by its name', async ({ page }) => {
  const asked = await open(page, { weather: 'off' });
  await page.waitForTimeout(300);
  expect(asked).toEqual([]);
  await expect(line(page)).toBeHidden();
  await setting(page, 'Weather');
  await press(page, 'Enter');
  await expect(page.locator('.setting.focused .sval')).toHaveText('By the clock');
  await setting(page, 'Weather for');
  await expect(page.locator('.setting.focused .sval')).toHaveText(/^Where this TV is/);
  await press(page, 'Enter');
  await expect(page.locator('.screen:visible .setting.focused')).toContainText('Where this TV is');
  await press(page, 'ArrowUp');
  await page.keyboard.type('Paris');
  await expect(page.locator('.screen:visible .setting')).toHaveCount(3);
  await press(page, 'ArrowDown', 'ArrowDown', 'ArrowDown');
  await expect(page.locator('.screen:visible .setting.focused')).toHaveText('ParisTexas, United States');
  await press(page, 'Enter');
  await expect(page.locator('.setting.focused .sval')).toHaveText('Paris');
  await press(page, 'Escape');
  await expect(line(page)).toHaveText('64°Paris');            // Fahrenheit, as people there use it
  expect(asked[asked.length - 1]).toContain('latitude=33.66&longitude=-95.56&');
  await setting(page, 'Temperature in');
  await press(page, 'Enter');
  await press(page, 'Escape');
  await expect(line(page)).toHaveText('18°Paris');
});
