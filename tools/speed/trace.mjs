#!/usr/bin/env node
// What the browser does for one press: how often it lays out and paints, and how many pieces of the screen it draws again.
// A TV is slow at exactly that, and a computer hides it: the times look fine while the counts are far too high.
//   node tools/speed/trace.mjs [git ref]     this folder, next to that version (default: origin/main)
//   … --css '.menu { transition: none }'     and next to this folder with a rule added: what would it save?
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { build } from '../../scripts/build.mjs';
import { buildRef } from '../../scripts/speed.mjs';
import { mediaStub, radioBrowser, station } from '../../e2e/fixtures.mjs';
import { bigCatalog } from '../../e2e/big-catalog.mjs';

const REPO = fileURLToPath(new URL('../..', import.meta.url));
const PORT = 8767;            // not the tests' port: both can run at once
const CPU_SLOWDOWN = 6;
const COUNTED = { Layout: 'layouts', Paint: 'paints', RasterTask: 'pieces drawn' };
const LOGO = '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="150"><rect width="300" height="150" fill="#c33"/></svg>';

const args = process.argv.slice(2), at = args.indexOf('--css');
const css = at >= 0 ? args.splice(at, 2)[1] : '';
const ref = args[0] || 'origin/main';
const temp = mkdtempSync(join(tmpdir(), 'livetv-trace-'));

async function traced(cdp, act) {
  const count = {}, time = {}, read = ({ value }) => {
    for (const e of value) if (e.ph === 'X' && COUNTED[e.name]) {
      count[e.name] = (count[e.name] || 0) + 1;
      time[e.name] = (time[e.name] || 0) + (e.dur || 0) / 1000;
    }
  };
  cdp.on('Tracing.dataCollected', read);
  await cdp.send('Tracing.start', { transferMode: 'ReportEvents', traceConfig: { includedCategories: ['devtools.timeline', 'disabled-by-default-devtools.timeline', 'cc'] } });
  await act();
  const done = new Promise((r) => cdp.once('Tracing.tracingComplete', r));
  await cdp.send('Tracing.end');
  await done;
  cdp.off('Tracing.dataCollected', read);
  return Object.fromEntries(Object.entries(COUNTED).map(([k, name]) => [name, `${count[k] || 0} (${Math.round(time[k] || 0)} ms)`]));
}

async function measure(browser, extraCss) {
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, baseURL: `http://localhost:${PORT}` });
  const json = bigCatalog();
  json.channels.forEach((ch) => { ch.l = `https://logo.test/${ch.id}.svg`; });
  await page.addInitScript(mediaStub);
  await page.addInitScript(() => localStorage.setItem('livetv.v1', JSON.stringify({
    favorites: Array.from({ length: 30 }, (_, i) => 'perf' + i * 6), recent: ['perf1', 'perf2', 'perf3', 'perf4'] })));
  await page.route((url) => url.hostname !== 'localhost', (r) => (r.request().url().includes('logo.test') ? r.fulfill({ contentType: 'image/svg+xml', body: LOGO }) : r.abort()));
  const stations = Array.from({ length: 100 }, (_, i) => station('Radio ' + i, { favicon: `https://logo.test/r${i}.svg` }));
  await radioBrowser(page, (url) => (url.endsWith('/servers') ? [{ name: 'a1.api.radio-browser.info' }] : url.includes('countrycode=IL') ? stations : []));
  await page.route('**/data/catalog.json', (r) => r.fulfill({ json }));
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU_SLOWDOWN });
  const presses = async (key, n) => { for (let i = 0; i < n; i++) { await page.keyboard.press(key); await page.waitForTimeout(250); } };
  const result = {};
  result['start'] = await traced(cdp, async () => {
    await page.goto('/');
    await page.waitForSelector('.home .tile.focused');
    await page.waitForTimeout(800);
  });
  if (extraCss) await page.addStyleTag({ content: extraCss });
  await presses('ArrowUp', 1);
  result['Home: 10 to the right'] = await traced(cdp, () => presses('ArrowRight', 10));
  result['Home: 2 down, 2 up'] = await traced(cdp, async () => { await presses('ArrowDown', 2); await presses('ArrowUp', 2); });
  for (let i = 0; i < 40 && !await page.locator('.menu.open').count(); i++) await page.keyboard.press('ArrowLeft');
  await presses('ArrowRight', 1);
  result['menu: open'] = await traced(cdp, () => presses('ArrowLeft', 1));
  result['menu: 5 down'] = await traced(cdp, () => presses('ArrowDown', 5));
  await presses('ArrowRight', 1);
  await page.evaluate(() => App.ctx.openList('country', 'IL'));
  await page.waitForTimeout(500);
  result['list: 10 to the right'] = await traced(cdp, () => presses('ArrowRight', 10));
  result['list: Right held, 40 channels'] = await traced(cdp, async () => {
    for (let i = 0; i < 40; i++) { await page.keyboard.down('ArrowRight'); await page.waitForTimeout(30); }
    await page.keyboard.up('ArrowRight');
    await page.waitForTimeout(250);
  });
  await page.evaluate(() => App.ctx.play(App.ctx.catalog.listFor('country', 'IL'), 20));
  await page.waitForTimeout(500);
  result['full screen: 5 channels on'] = await traced(cdp, async () => { for (let i = 0; i < 5; i++) { await presses('PageUp', 1); await page.waitForTimeout(150); } });
  await page.evaluate(() => { App.ctx.back(); App.ctx.show(new App.Screens.Stations(App.ctx, App.ctx.catalog.countryByCode.IL)); });
  await page.waitForSelector('.dial .p3');
  await page.waitForTimeout(1500);
  result['radio dial: 2 seconds, nothing pressed'] = await traced(cdp, () => page.waitForTimeout(2000));
  result['radio dial: 10 to the right'] = await traced(cdp, () => presses('ArrowRight', 10));
  await page.close();
  return result;
}

async function served(dir, work) {
  const server = spawn(process.execPath, [join(REPO, 'scripts/serve.mjs'), String(PORT), dir], { stdio: 'ignore' });
  try {
    for (let i = 0; i < 50; i++) {
      try { await fetch(`http://localhost:${PORT}/`); break; } catch { await new Promise((r) => setTimeout(r, 100)); }
    }
    return await work();
  } finally {
    const closed = new Promise((r) => server.on('exit', r));
    server.kill();
    await closed;
  }
}

const preinstalled = '/opt/pw-browsers/chromium';
const browser = await chromium.launch(existsSync(preinstalled) ? { executablePath: preinstalled } : {});
try {
  const other = buildRef(ref, 'browser'), mine = build('browser', { outDir: join(temp, 'mine') });
  const all = { [ref]: await served(other.dir, () => measure(browser)), 'this folder': await served(mine, () => measure(browser)) };
  other.remove();
  if (css) all['with --css'] = await served(mine, () => measure(browser, css));
  for (const what of Object.keys(all['this folder'])) {
    console.log('\n' + what);
    for (const [version, r] of Object.entries(all)) console.log(`  ${version.padEnd(14)} ${Object.entries(r[what]).map(([k, v]) => `${k} ${v}`.padEnd(28)).join('')}`);
  }
} finally {
  await browser.close();
  rmSync(temp, { recursive: true, force: true });
}
