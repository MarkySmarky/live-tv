// tools/speed: the readout that a build with --speed shows on a real TV.
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from '../scripts/build.mjs';
import { test, expect } from './fixtures.mjs';

test.beforeEach(async ({ page }) => {
  const out = build('browser', { outDir: join(mkdtempSync(join(tmpdir(), 'livetv-speed-')), 'browser'), speed: true });
  const file = (name, contentType) => (r) => r.fulfill({ contentType, body: readFileSync(join(out, name), 'utf8') });
  await page.route((url) => url.pathname === '/', file('index.html', 'text/html'));
  await page.route('**/js/speed.js', file('js/speed.js', 'text/javascript'));
  await page.goto('/');
  await expect(page.locator('.home .tile.focused')).toBeVisible();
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
