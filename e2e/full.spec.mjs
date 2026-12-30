// Home as a TV: the focused channel plays across the whole screen, one row of channels low over it (js/screens/full.js).
import { test, expect, press, station, radioBrowser } from './fixtures.mjs';

const USED = { settings: { autoPinned: 'IL' }, pins: [{ type: 'country', id: 'IL' }], favorites: ['kan.il', 'f24.fr'], recent: ['tv.br'] };
const name = (page) => page.locator('.full:visible .full-info .title > span').first();
const src = (page) => page.evaluate(() => document.getElementById('video').getAttribute('src') || '');
const muted = (page) => page.evaluate(() => document.getElementById('video').muted);
const played = (page) => page.evaluate(() => window.__played.length);
const state = (page) => page.locator('.full .pstate');
const focused = (page) => page.locator('.screen:visible .focused');
const setting = (page, text) => page.locator('.setting', { has: page.locator('.sname', { hasText: new RegExp('^' + text + '$') }) });
const lightness = (rgb) => { const [r, g, b] = rgb.match(/[\d.]+/g).map(Number); return (r + g + b) / 3; };
const colour = (page, sel) => page.locator(sel).first().evaluate((el) => getComputedStyle(el).color);

async function open(page, saved = {}) {
  await page.addInitScript((d) => { if (!localStorage.getItem('livetv.v1')) localStorage.setItem('livetv.v1', JSON.stringify(d)); },
    { ...USED, ...saved, settings: { ...USED.settings, ...saved.settings } });
  await page.goto('/');
  await expect(page.locator('.home .focused')).toHaveCount(1);
}

test('the channel watched last plays silently across the whole screen, with one row of channels low over it', async ({ page }) => {
  await open(page);
  await expect(name(page)).toHaveText('Brasil TV');
  await expect(state(page)).toHaveClass(/playing/);
  expect(await src(page)).toContain('br-ok');
  expect(await muted(page)).toBe(true);
  expect(await page.locator('#video').boundingBox()).toEqual({ x: 0, y: 0, width: 1920, height: 1080 });
  const cards = await page.locator('.full .tile.card').evaluateAll((all) => all.filter((t) => {
    const r = t.getBoundingClientRect(), box = document.querySelector('.full .rows').getBoundingClientRect();
    return r.top < box.bottom && r.bottom > box.top;
  }).map((t) => t.getBoundingClientRect().top));
  expect(cards.length).toBe(1);                              // Recent, and nothing of Favorites
  expect(cards[0]).toBeGreaterThan(600);
});

test('Right changes the name at once and the picture after a rest; Browse keeps the picture', async ({ page }) => {
  await open(page, { recent: [] });
  await expect(name(page)).toHaveText('Kan 11');
  await expect.poll(() => src(page)).toContain('kan-ok');
  await press(page, 'ArrowRight');
  await expect(name(page)).toHaveText('France 24');
  await expect.poll(() => src(page)).toContain('f24-ok');
  const n = await played(page);
  await press(page, 'ArrowDown');
  await expect(focused(page)).toContainText('Israel');
  await page.waitForTimeout(900);
  await expect(name(page)).toHaveText('France 24');
  expect(await played(page)).toBe(n);
});

test('the title of the next row shows below, and each row stands in the same place', async ({ page }) => {
  await open(page);
  const top = () => page.locator('.full .row', { has: page.locator('.focused') }).evaluate((r) => new Promise((done) => setTimeout(() => done(Math.round(r.getBoundingClientRect().top)), 250)));
  const hint = page.locator('.full .row h2');
  const at = await top();
  await expect(hint.nth(2)).toBeInViewport({ ratio: 1 });    // Browse, under Recent
  await press(page, 'ArrowUp');
  expect(await top()).toBe(at);
  await press(page, 'ArrowDown', 'ArrowDown');
  expect(await top()).toBe(at);
});

test('OK opens the channel with sound without loading it again; Back is silent and just as quick', async ({ page }) => {
  await open(page);
  await expect(state(page)).toHaveClass(/playing/);
  const n = await played(page);
  await press(page, 'Enter');
  await expect(page.locator('.player .state')).toHaveClass(/playing/);
  expect(await muted(page)).toBe(false);
  await press(page, 'Escape');
  if (await page.locator('.player').count()) await press(page, 'Escape');   // the first one closed the bar
  await expect(state(page)).toHaveClass(/playing/);
  expect(await muted(page)).toBe(true);
  expect(await played(page)).toBe(n);
});

test('after changing channel in full screen, Home is on the channel it ended on, still playing', async ({ page }) => {
  await open(page, { recent: [] });
  await press(page, 'Enter');
  await expect(page.locator('.player .state')).toHaveClass(/playing/);
  await press(page, 'PageUp');
  await expect.poll(() => src(page)).toContain('i24-ok');
  await expect(page.locator('.player .state')).toHaveClass(/playing/);
  const n = await played(page);
  await press(page, 'Escape', 'Escape');
  await expect(name(page)).toHaveText('i24 News');
  await expect(state(page)).toHaveClass(/playing/);
  expect(await played(page)).toBe(n);
});

test('a channel that is off-air: its own words in full screen lead back to Home', async ({ page }) => {
  await open(page, { recent: ['gone.il'] });
  await expect(state(page)).toHaveClass(/offair/, { timeout: 15000 });
  await expect(focused(page).locator('.badge.off')).toHaveText('May be off-air');
  await press(page, 'Enter');
  await expect(page.locator('.player .obtn')).toContainText(['Next channel', 'Try again', 'Back to Home'], { timeout: 15000 });
});

test('the menu waits off screen: Left at the start of a row opens it, and the row makes way', async ({ page }) => {
  await open(page);
  const menu = page.locator('#menu');
  await expect(menu).toHaveCSS('opacity', '0');
  await press(page, 'ArrowLeft');
  await expect(menu).toHaveClass(/open/);
  await expect(menu).toHaveCSS('opacity', '1');
  await expect(page.locator('.full .rows')).toBeHidden();
  await expect(name(page)).toBeHidden();
  await press(page, 'ArrowRight');
  await expect(page.locator('.full .rows')).toBeVisible();
  await page.mouse.move(600, 500);                           // a pointer remote: the left edge of the screen
  await page.mouse.move(6, 500);
  await expect(menu).toHaveClass(/open/);
});

test('leaving for another screen stops the picture, and Back brings it back', async ({ page }) => {
  await open(page);
  await expect(state(page)).toHaveClass(/playing/);
  for (const go of [() => App.ctx.goSection('settings'), () => App.ctx.openCountries()]) {
    await page.evaluate(go);
    expect(await src(page)).toBe('');
    await expect(page.locator('#menu')).toHaveCSS('opacity', '1');
    await press(page, 'Escape');
    await expect.poll(() => src(page)).toContain('br-ok');
    await expect(state(page)).toHaveClass(/playing/);
  }
});

test('what is on now and next shows with the name', async ({ page }) => {
  await open(page, { recent: [] });
  await page.evaluate(() => {
    const at = (m) => new Date(Date.now() + m * 60000).toISOString();
    const list = [['Now Show', -30, 30], ['Next Show', 30, 60], ['Later Show', 60, 90]].map(([title, a, b]) => ({ title, since: at(a), till: at(b) }));
    App.Epg.ids['f24.fr'] = 1;
    App.Epg.lookup = (id, cb) => cb(id === 'f24.fr' ? App.Epg.nowNext(list, Date.now()) : null);
  });
  await press(page, 'ArrowRight');
  const info = page.locator('.full-info');
  await expect(info.locator('.now .show')).toHaveText('Now Show');
  await expect(info.locator('.times')).toHaveText(/^\d\d:\d\d\d\d:\d\d$/);
  await expect(info.locator('.next .show').first()).toHaveText('Next Show');
  const [text, rows] = [await info.locator('.onnow').boundingBox(), await page.locator('.full .rows').boundingBox()];
  expect(text.y + text.height).toBeLessThanOrEqual(rows.y);
  await page.evaluate(() => { App.ctx.store.setChoice('homeShow', 'off'); App.ctx.openCountries(); App.ctx.back(); });
  await expect(info.locator('.onnow')).toBeHidden();
});

test('the show is the headline with the channel small above it; without a guide the name is, in the same place', async ({ page }) => {
  await open(page, { recent: ['tv.br', 'i24.il', 'gone.il'], favorites: ['kan.il', 'f24.fr', 'erste.de'] });
  await page.evaluate(() => {
    const at = (m) => new Date(Date.now() + m * 60000).toISOString();
    App.Epg.ids['f24.fr'] = 1;
    App.Epg.lookup = (id, cb) => cb(id === 'f24.fr' ? App.Epg.nowNext([{ title: 'Now Show '.repeat(9), since: at(-30), till: at(30) }, { title: 'Next Show '.repeat(20), since: at(30), till: at(60) }], Date.now()) : null);
  });
  const el = (sel) => page.locator('.full:visible ' + sel).first(), size = (sel) => el(sel).evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
  const middle = async (sel) => { const b = await el(sel).boundingBox(); return b.y + b.height / 2; };
  while (!(await page.locator('.row.favorites .focused').count())) await press(page, 'ArrowUp');
  for (const how of ['medium', 'small', 'large']) {
    await page.evaluate((h) => { App.ctx.store.setChoice('homeName', h); App.ctx.openCountries(); App.ctx.back(); }, how);
    while (!(await page.locator('.row.favorites .tile:first-child.focused').count())) await press(page, 'ArrowLeft');
    await expect(name(page)).toHaveText('Kan 11');
    const plain = await middle('.full-info .title'), large = await size('.full-info .title');
    await press(page, 'ArrowRight');
    await expect(el('.full-info .now .show')).toHaveText(/^Now Show/);
    expect(await size('.full-info .now .show')).toBe(large);
    expect(await size('.full-info .title')).toBeLessThan(large);
    expect(Math.abs(await middle('.full-info .now .show') - plain)).toBeLessThanOrEqual(1);
    expect(await middle('.full-info .title')).toBeLessThan(plain);
    const [bar, times] = [await el('.full-info .prog').boundingBox(), await el('.full-info .times').boundingBox()];
    expect(bar.x > times.x && bar.x + bar.width < times.x + times.width).toBe(true);   // between the two hours
    expect(Math.abs(await middle('.full-info .next') - await middle('.full-info .times'))).toBeLessThanOrEqual(1);
    for (const sel of ['.now .show', '.next']) { const b = await el('.full-info ' + sel).boundingBox(); expect(b.x + b.width).toBeLessThanOrEqual(1830); }   // long titles are cut
  }
  const pitch = (row) => page.locator(`.full .row.${row} .tile.card`).evaluateAll((t) => t[1].offsetLeft - t[0].offsetLeft);
  expect(await pitch('recent')).toBe(await pitch('favorites'));
});

test('a row moves by whole cards, so that one always stands on the edge', async ({ page }) => {
  await open(page, { recent: [], favorites: ['kan.il', 'f24.fr', 'erste.de', 'tv.br', 'i24.il'] });
  await page.evaluate(() => {
    const item = (i) => ({ make: () => { const t = App.UI.el('div', 'tile card', String(i)); return t; } });
    const rows = window.__rows = new App.UI.Rows([{ cls: 'channels', items: Array.from({ length: 14 }, (_, i) => item(i)) }]);
    document.querySelector('.screen.home').appendChild(rows.el);
  });
  for (let c = 0; c < 14; c++) {
    const [left, right, wide] = await page.evaluate((c) => {
      window.__rows.focus({ r: 0, c });
      const track = window.__rows.tracks[0], x = -new DOMMatrix(track.style.transform).e, t = track.children;
      return [[...t].some((k) => k.offsetLeft - t[0].offsetLeft === x), t[c].offsetLeft - t[0].offsetLeft + t[c].offsetWidth - x, t[c].offsetLeft - t[0].offsetLeft - x];
    }, c);
    expect(left).toBe(true);
    expect(wide).toBeGreaterThanOrEqual(0);                  // the focused card is in view
    expect(right).toBeLessThanOrEqual(1740);
  }
});

test('while a station plays there is no picture: the player says which one, bars dance, and red stops it', async ({ page }) => {
  await radioBrowser(page, (url) => url.endsWith('/servers') ? [{ name: 'a1.api.radio-browser.info' }] : url.includes('countrycode=IL') ? [station('Alef'), station('Bet')] : []);
  await open(page);
  await expect(state(page)).toHaveClass(/playing/);
  await page.evaluate(() => App.ctx.goSection('radio'));
  await expect(focused(page)).toContainText('Alef');
  await press(page, 'Enter');
  await expect(page.locator('.dial')).toHaveClass(/onair/);
  await press(page, 'Escape', 'Escape');
  await expect(page.locator('#radiobar')).toHaveClass(/playing/);
  await expect(page.locator('#radiobar .rb-name')).toContainText('Alef');
  await expect(state(page)).toBeHidden();                       // the player says it all: no words in the middle, no shade
  await expect(page.locator('#hints')).toContainText('Stop radio');
  await expect(page.locator('#hints')).not.toContainText('Sound');
  await expect(page.locator('.full.heard .eq')).toBeVisible();
  expect(await src(page)).toContain('Alef');
  expect(await muted(page)).toBe(false);
  await press(page, 'r');
  await expect.poll(() => src(page)).toContain('br-ok');
  expect(await muted(page)).toBe(true);
  await expect(page.locator('.full .eq')).toBeHidden();
  await expect(page.locator('#hints')).not.toContainText('Stop radio');
  await expect(page.locator('#top')).toHaveClass(/over/);
});

test('the radio on Home: the player keeps the focus as it stops and starts, the bars wait for the sound, and words end before them', async ({ page }) => {
  await radioBrowser(page, (url) => url.endsWith('/servers') ? [{ name: 'a1.api.radio-browser.info' }] : url.includes('countrycode=IL') ? [station('Alef'), station('Bet')] : []);
  await open(page);
  await page.evaluate(() => { App.Theme.apply('daylight'); App.ctx.goSection('radio'); });
  await expect(focused(page)).toContainText('Alef');
  await press(page, 'Enter');
  await expect(page.locator('.dial')).toHaveClass(/onair/);
  await press(page, 'Escape', 'Escape');
  await expect(page.locator('#top')).toHaveClass(/calm/);       // no picture, so Daylight is light
  const ends = await page.evaluate(() => [document.querySelector('.full-info').getBoundingClientRect().right, document.querySelector('.full .eq').getBoundingClientRect().left]);
  expect(ends[0]).toBeLessThanOrEqual(ends[1]);
  const inSteps = await page.locator('.full .eq b').evaluateAll((all) => all.map((b) => getComputedStyle(b).animationTimingFunction));
  for (const how of inSteps) expect(how).toMatch(/step/);        // a bar that moves on every frame slows a TV
  await page.evaluate(() => App.ctx.bar.focus(2));
  await press(page, 'Enter');
  await expect(page.locator('#top')).toHaveClass(/over/);
  await expect(page.locator('#radiobar .rb-play')).toHaveClass(/focused/);
  await expect(page.locator('.full .rows .focused')).toHaveCount(0);
  await expect.poll(() => src(page)).toContain('br-ok');         // the picture is back
  await press(page, 'Enter');
  await expect(page.locator('.full.heard .eq')).toBeVisible();
  await expect(page.locator('#radiobar .rb-play')).toHaveClass(/focused/);
  expect(await src(page)).toContain('Alef');
  await page.evaluate(() => { const b = App.ctx.bar; b.onState({ type: 'buffering' }); });
  await expect(page.locator('.full .eq')).toBeVisible();
  await expect(page.locator('.full.heard')).toHaveCount(0);
});

test('Settings: the picture still, with sound, the menu always there, and the Home with rows', async ({ page }) => {
  await open(page);
  await expect(state(page)).toHaveClass(/playing/);
  const n = await played(page);
  await page.evaluate(() => App.ctx.goSection('settings'));
  await expect(setting(page, 'Home layout').locator('.sval')).toHaveText('Full picture');
  await setting(page, 'Picture on Home').click();            // Automatic, Moving, Still
  await setting(page, 'Picture on Home').click();
  await expect(setting(page, 'Picture on Home').locator('.sval')).toHaveText('Still');
  await setting(page, 'Sound on Home').click();
  await setting(page, 'Side menu on Home and lists').click();
  await press(page, 'Escape');
  await page.waitForTimeout(1000);
  expect(await played(page)).toBe(n);                        // no picture is loaded
  await expect(state(page).locator('.plate')).toBeVisible();
  await expect(page.locator('#menu')).toHaveCSS('opacity', '1');
  const strip = await page.locator('#menu').boundingBox(), row = await page.locator('.full .row h2').first().boundingBox();
  expect(row.x).toBeGreaterThanOrEqual(strip.x + strip.width);

  await page.evaluate(() => App.ctx.goSection('settings'));
  await setting(page, 'Picture on Home').click();
  await press(page, 'Escape');
  await expect(state(page)).toHaveClass(/playing/);
  expect(await muted(page)).toBe(false);

  await page.evaluate(() => App.ctx.goSection('settings'));
  await setting(page, 'Home layout').click();
  await expect(setting(page, 'Picture on Home')).toHaveCount(0);   // only what this Home has
  await press(page, 'Escape');
  await expect(page.locator('.screen:visible h1')).toHaveText(/^Good /);
  await expect(page.locator('.full')).toHaveCount(0);
  expect(await src(page)).toBe('');
  await expect(page.locator('#menu')).toHaveCSS('opacity', '1');
});

test('Signal keeps its own Home, and the setting says so', async ({ page }) => {
  await open(page, { settings: { theme: 'signal' } });
  await expect(page.locator('.stage')).toHaveCount(1);
  await page.evaluate(() => App.ctx.goSection('settings'));
  await expect(setting(page, 'Home layout').locator('.sval')).toHaveText('Set by Signal');
  await setting(page, 'Home layout').click();
  expect(await page.evaluate(() => App.ctx.store.choice('homeLayout'))).toBe('full');
});

test('Automatic: a TV that answers slowly while the picture plays gets a still one, and is told so', async ({ page }) => {
  await open(page, { recent: [] });
  await expect(state(page)).toHaveClass(/playing/);
  await page.evaluate(() => { App.config.slowPress = 0; });  // as if every press took too long
  for (let i = 0; i < 12; i++) await press(page, i % 2 ? 'ArrowUp' : 'ArrowDown');
  await expect(page.locator('#toast')).toContainText('still picture');
  await expect.poll(() => src(page)).toBe('');
  await page.reload();
  await expect(page.locator('.full .focused')).toHaveCount(1);
  await page.waitForTimeout(1000);
  expect(await src(page)).toBe('');
  await page.evaluate(() => App.ctx.goSection('settings'));
  await expect(setting(page, 'Picture on Home').locator('.sval')).toHaveText('Automatic (still on this TV)');
});

// 'slowHome' was noted by a version whose loading light slowed every TV: it says nothing about this one.
test('a TV noted as slow by the first version of this Home gets the moving picture again', async ({ page }) => {
  await open(page, { settings: { slowHome: true } });
  await expect(state(page)).toHaveClass(/playing/);
});

test('a channel that is off-air twice has one badge', async ({ page }) => {
  await open(page);
  await expect(state(page)).toHaveClass(/playing/);
  await page.evaluate(() => {
    const home = App.ctx.tuner.listener, ch = App.ctx.tuner.channel;
    home({ type: 'offair', reason: 'gone', channel: ch });
    home({ type: 'offair', reason: 'gone', channel: ch });
  });
  await expect(page.locator('.full .tile.focused .badge.off')).toHaveCount(1);
});

test('Daylight stays dark around the picture on Home, and is light with a still one', async ({ page }) => {
  await open(page, { settings: { theme: 'daylight' } });
  await expect(state(page)).toHaveClass(/playing/);
  for (const sel of ['.full .title', '.full h2', '#clock', '#hints']) expect(lightness(await colour(page, sel)), sel).toBeGreaterThan(120);
  await page.evaluate(() => { App.ctx.store.setChoice('homePicture', 'still'); App.ctx.openCountries(); App.ctx.back(); });
  for (const sel of ['.full .title', '#clock', '#hints']) expect(lightness(await colour(page, sel)), sel).toBeLessThan(120);
});

// 4K and 720p TVs are the ordinary shape; a car's screen and a cinema TV are wider, a projector and an older monitor taller.
for (const [w, h] of [[3840, 2160], [1280, 720], [2560, 1080], [1920, 720], [1280, 800], [1024, 768]]) {
  test.describe(`on a ${w}x${h} screen`, () => {
    test.use({ viewport: { width: w, height: h }, isMobile: true, hasTouch: true });
    test('the picture reaches every edge, and so does what lies behind the other screens', async ({ page }) => {
      await open(page);
      await expect(state(page)).toHaveClass(/playing/);
      const past = (sel) => page.evaluate((s) => {               // how far short of the screen's edges it stops
        const r = [...document.querySelectorAll(s)].filter((e) => e.offsetWidth).pop().getBoundingClientRect();
        return { left: Math.round(r.left), top: Math.round(r.top), right: Math.round(innerWidth - r.right), bottom: Math.round(innerHeight - r.bottom) };
      }, sel);
      const near = (n) => expect(Math.abs(n)).toBeLessThanOrEqual(2);
      for (const sel of ['#video', '.full .pstate']) Object.values(await past(sel)).forEach(near);
      expect(await page.evaluate(() => Math.abs(innerWidth / innerHeight - screen.width / screen.height))).toBeLessThan(0.01);   // nothing makes the page wider
      const ordinary = w * 9 === h * 16;
      expect(await page.evaluate(() => [document.documentElement.hasAttribute('data-shape'), getComputedStyle(document.getElementById('video')).objectFit]))
        .toEqual(ordinary ? [false, 'contain'] : [true, 'cover']);
      for (const sel of ['#top', '.full-info', '.full .focused', '#hints .hint:last-child']) {   // and nothing on it is cut off
        await expect.poll(async () => Math.min(...Object.values(await past(sel))), sel).toBeGreaterThan(8);   // once it stands still
      }
      await page.evaluate(() => App.ctx.openCountries());
      const menu = await past('#menu'), hints = await past('#hints');
      [menu.left, menu.top, menu.bottom, hints.left, hints.right, hints.bottom].forEach(near);
      await page.evaluate(() => App.ctx.back());
      await press(page, 'Enter');                                // full screen: the whole picture, nothing cut off
      const v = await page.locator('#video').boundingBox();
      expect(Math.abs(v.width / v.height - 16 / 9)).toBeLessThan(0.01);
      expect(await page.locator('#video').evaluate((e) => getComputedStyle(e).objectFit)).toBe('contain');
    });
  });
}

test('it is plain that there are more rows: the next one peeks in, fainter, and the hints say so', async ({ page }) => {
  await open(page);
  const rows = page.locator('.full .row'), hints = page.locator('#hints');
  await expect(rows.nth(1)).toHaveClass(/here/);             // Favorites, Recent, Browse
  await expect(hints).toContainText('More rows');
  const next = page.locator('.full .row.here + .row');
  const peek = () => next.evaluate((r) => { const t = r.querySelector('.tile').getBoundingClientRect(), box = r.closest('.rows').getBoundingClientRect(); return { shown: Math.round(box.bottom - t.top), of: Math.round(t.height), faint: getComputedStyle(r.querySelector('.track')).opacity }; });
  await expect.poll(async () => (await peek()).shown).toBeGreaterThan(60);
  const p = await peek();
  expect(p.shown).toBeLessThan(p.of);
  expect(p.faint).toBe('0.6');
  await press(page, 'ArrowDown');
  await expect(rows.nth(2)).toHaveClass(/here/);
  await expect(page.locator('.full .row.here')).toHaveCount(1);
});

test('while a channel connects, light runs through its name, and there is no box or word on the empty screen', async ({ page }) => {
  await open(page);
  await expect(state(page)).toHaveClass(/playing/);
  const light = page.locator('.full-info .run').first(), title = page.locator('.full-info .title > span').first();
  await expect(light).toBeHidden();
  await expect(page.locator('.full .curtain')).toHaveCSS('opacity', '0');
  await page.evaluate(() => { App.ctx.tuner.tune = (channel, answer) => { window.__answer = (type) => answer({ type, channel, source: 1, total: 1 }); window.__answer('tuning'); }; });
  await press(page, 'ArrowUp', 'ArrowRight');
  await expect(state(page)).toHaveClass(/tuning/);
  // On a real TV a light that changed on every frame took 10 of 55 frames a second. Five still pieces, in steps, took none.
  const changes = await page.evaluate(() => document.getAnimations().map((a) => a.effect).flatMap((e) => {
    const { duration, delay } = e.getTiming();
    return e.getKeyframes().map((k) => [k.easing, Math.round((delay + k.computedOffset * duration) / 130 * 100) / 100]);
  }));
  expect(new Set(changes.map(([how]) => how))).toEqual(new Set(['steps(1)']));
  changes.forEach(([, at]) => expect(at % 1).toBe(0));        // and together, so that the screen changes 8 times a second at most
  const pieces = await page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').map((a) => Object.keys(a.effect.getKeyframes()[0]).filter((k) => !/offset|easing|composite/i.test(k)).join()));
  expect(pieces).toEqual(Array(5).fill('opacity'));
  // Together they are the name: the same letters in the same places, each piece where the last one ends.
  const [name, cut] = await title.evaluate((e) => {
    const look = (c) => [c.fontSize, c.fontWeight, c.fontStyle, c.letterSpacing].join(), r = e.getBoundingClientRect();
    return [{ width: r.width, look: look(getComputedStyle(e)) }, Array.from(e.querySelectorAll('.run')).map((x) => {
      const at = x.getBoundingClientRect(), c = getComputedStyle(x, '::before');
      return { left: at.left - r.left, width: at.width, text: at.left - r.left + parseFloat(c.left), look: look(c) };
    })];
  });
  cut.forEach((c, i) => {
    expect(Math.abs(c.left - name.width * i / 5)).toBeLessThan(1);
    expect(Math.abs(c.width - name.width / 5)).toBeLessThan(1);
    expect(Math.abs(c.text)).toBeLessThan(1);
    expect(c.look).toBe(name.look);
  });
  expect(await state(page).innerHTML()).toBe('');
  await expect(page.locator('.full .curtain')).toHaveCSS('opacity', '1');
  await page.evaluate(() => window.__answer('playing'));
  await expect(light).toBeHidden();
});

test('green turns the sound of Home on and off, without a new start, and Settings knows', async ({ page }) => {
  await open(page);
  await expect(state(page)).toHaveClass(/playing/);
  const n = await played(page), hints = page.locator('#hints');
  await expect(hints).toContainText('Sound on');
  await press(page, 'g');
  expect(await muted(page)).toBe(false);
  await expect(hints).toContainText('Sound off');
  expect(await played(page)).toBe(n);
  await page.evaluate(() => App.ctx.goSection('settings'));
  await expect(setting(page, 'Sound on Home').locator('.sval')).toHaveText('On');
  await press(page, 'Escape');
  await expect(state(page)).toHaveClass(/playing/);
  await press(page, 'g');
  expect(await muted(page)).toBe(true);
});

test('Settings: the size of the name, the radio player, and the clock', async ({ page }) => {
  await radioBrowser(page, (url) => (url.endsWith('/servers') ? [{ name: 'a1.api.radio-browser.info' }] : [station('One'), station('Two')]));
  await open(page);
  const size = () => name(page).evaluate((e) => parseInt(getComputedStyle(e).fontSize, 10)), medium = await size();
  const settings = () => page.evaluate(() => App.ctx.goSection('settings'));
  await settings();
  await setting(page, 'Channel name on Home').evaluate((e) => e.click());       // Medium, Small, Large
  await setting(page, 'Clock').evaluate((e) => e.click());                      // Time and date, Only the time, Hidden
  await press(page, 'Escape');
  expect(await size()).toBeLessThan(medium);
  await expect(page.locator('#clock')).toBeVisible();
  await expect(page.locator('#date')).toBeHidden();
  await settings();
  await setting(page, 'Channel name on Home').evaluate((e) => e.click());
  await setting(page, 'Clock').evaluate((e) => e.click());
  await setting(page, 'Radio player on Home').evaluate((e) => e.click());
  await expect(page.locator('#clock')).toBeHidden();
  await press(page, 'Escape');
  expect(await size()).toBeGreaterThan(medium);
  await page.evaluate(() => App.ctx.goSection('radio'));
  await expect(focused(page)).toContainText('One');
  await press(page, 'Enter');
  await page.evaluate(() => App.ctx.goSection('home'));
  await expect(page.locator('.full .radio-is')).toBeVisible();   // it plays, and red stops it
  await expect(page.locator('#radiobar')).toBeHidden();
});
