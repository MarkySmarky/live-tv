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

const middle = async (page, sel) => { const b = await box(page, sel); return b.y + b.height / 2; };

test('beside the clock on Home, only there: two lines on the same heights as the time and the date', async ({ page }) => {
  await open(page);
  await expect(line(page)).toHaveText('18°Haifa');
  await expect(page.locator('#date')).toHaveText('Wed 23 Dec');
  expect(Math.abs(await middle(page, '#weather b') - await middle(page, '#clock'))).toBeLessThan(1);
  expect(Math.abs(await middle(page, '.wplace') - await middle(page, '#date'))).toBeLessThan(1);
  const size = (sel) => page.locator(sel).first().evaluate((e) => getComputedStyle(e).fontSize + getComputedStyle(e).fontWeight);
  expect(await size('#weather b')).toBe(await size('#clock'));
  expect(await size('.home h1')).toBe(await size('#clock'));
  const w = await box(page, '#weather');
  for (const other of ['.home .row', '.hero-hi', '#clock', '#date']) expect(apart(w, await box(page, other)), other).toBe(true);
  await page.evaluate(() => App.ctx.goSection('countries'));
  await expect(line(page)).toBeHidden();
  await expect(page.locator('#date')).toBeHidden();
  await press(page, 'Escape');
  await expect(line(page)).toBeVisible();
});

// A TV has its own font, narrower or wider than a computer's: the places must come from the text, not from numbers.
for (const font of ['Arial Narrow, Liberation Sans Narrow, sans-serif', 'DejaVu Sans, Verdana, sans-serif', 'monospace']) {
  test('the top of Home lines up in any font: ' + font, async ({ page }) => {
    await open(page);
    await expect(line(page)).toHaveText('18°Haifa');
    await page.addStyleTag({ content: `body { font-family: ${font} !important; }` });
    for (const time of ['20:44', '12:44 PM']) {
      const at = await page.evaluate((t) => {
        document.getElementById('clock').textContent = t;
        const box = (s) => document.querySelector(s).getBoundingClientRect(), mid = (s) => box(s).top + box(s).height / 2;
        const w = box('#weather'), when = document.getElementById('clock').parentNode.getBoundingClientRect(), text = box('.wnow');
        return { before: w.right - 2 - text.right, after: when.left - w.right, end: when.right - box('.home .row').right,
          left: box('#clock').left - box('#date').left, middles: ['.home h1', '.wnow', '#weather > .icon', '.menu-logo'].map(mid).map((m) => Math.abs(m - 105) <= 2) };
      }, time);
      expect(at).toEqual({ before: 44, after: 44, end: 0, left: 0, middles: [true, true, true, true] });
    }
  });
}

// Digits differ in width on a TV ("1" is narrow), and a date can be short: "Fri 1 Jan".
for (const [h12, times] of [[false, ['11:1', '20:44']], [true, ['1:1<small> PM</small>', '12:44<small> PM</small>']]]) {
  test('the weather stays still as the minutes change, also beside a short date, ' + (h12 ? '12' : '24') + '-hour clock', async ({ page }) => {
    await open(page, { h12 });
    await expect(line(page)).toHaveText('18°Haifa');
    await page.addStyleTag({ content: 'body { font-family: Arial Narrow, Liberation Sans Narrow, sans-serif !important; }' });
    const lefts = await page.evaluate((list) => list.map((t) => {
      document.getElementById('date').textContent = 'Fri 1 Jan';
      document.getElementById('clock').innerHTML = t;
      return document.querySelector('#weather').getBoundingClientRect().left;
    }), times);
    expect(lefts[0]).toBe(lefts[1]);
    expect(await page.evaluate(() => document.getElementById('clock').offsetHeight)).toBe(56);   // AM and PM don't push the date down
  });
}

test('now and the next days, off everything else; the radio\'s player takes the days\' place', async ({ page }) => {
  await radioBrowser(page, (url) => (url.endsWith('/servers') ? [{ name: 'a1.api.radio-browser.info' }] : [station('One'), station('Two')]));
  await open(page, { weather: 'widget', h12: true }, { place: { city: 'Llanfairpwllgwyngyllgogerychwyrndrobwll' }, current: { temperature_2m: -18.4 } });
  await expect(page.locator('.wday')).toHaveText(['18°11°Today', '20°10°Thu', '21°12°Fri', '9°-2°Sat']);
  const clear = async (...others) => { const w = await box(page, '#weather'); for (const o of others) expect(apart(w, await box(page, o)), o).toBe(true); };
  await clear('.home .row', '.hero-hi', '#clock', '#date');
  await page.evaluate(() => App.ctx.radio.load('IL').then((cat) => App.ctx.bar.take(cat.data.channels, 0, true)));
  await page.evaluate(() => { App.ctx.goSection('settings'); App.ctx.back(); });
  await expect(page.locator('#radiobar')).toBeVisible();
  await expect(line(page)).toContainText('-18°');
  await expect(page.locator('.wday')).toHaveCount(0);
  await clear('#radiobar', '#clock', '#date');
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
  await expect(page.locator('.setting.focused .sval')).toHaveText('Now');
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
