import { test as base, expect } from '@playwright/test';

export const catalog = {
  updated: '2026-01-01T00:00:00Z',
  countries: [
    { code: 'IL', name: 'Israel', flag: '', count: 3 },
    { code: 'FR', name: 'France', flag: '', count: 2 },
    { code: 'BR', name: 'Brazil', flag: '', count: 1 },
    { code: 'DE', name: 'Germany', flag: '', count: 2 },
  ],
  categories: [
    { id: 'kids', name: 'Kids', count: 1 },
    { id: 'news', name: 'News', count: 4 },
  ],
  channels: [
    { id: 'kan.il', n: 'Kan 11', an: ['כאן 11'], o: 11, c: 'IL', k: ['news'], l: '', s: [{ u: 'https://s.tv/kan-ok.m3u8', q: '' }] },
    { id: 'i24.il', n: 'i24 News', c: 'IL', k: ['news'], l: '', s: [{ u: 'https://s.tv/i24-silent-dead.m3u8', q: '' }, { u: 'https://s.tv/i24-ok.m3u8', q: '' }] },
    { id: 'gone.il', n: 'Gone TV', c: 'IL', k: [], l: '', s: [{ u: 'https://s.tv/gone-dead.m3u8', q: '' }, { u: 'https://s.tv/gone-hang.m3u8', q: '' }] },
    { id: 'f24.fr', n: 'France 24', c: 'FR', k: ['news', 'kids'], l: '', s: [{ u: 'https://s.tv/f24-ok.m3u8', q: '' }] },
    { id: 'tv.br', n: 'Brasil TV', c: 'BR', k: [], l: '', s: [{ u: 'https://s.tv/br-ok.m3u8', q: '' }] },
    { id: 'erste.de', n: 'Das Erste', c: 'DE', k: [], l: '', s: [{ u: 'https://s.tv/de-ok.m3u8', q: '' }] },
    { id: 'geo.de', n: 'Geo TV', c: 'DE', k: [], l: '', s: [{ u: 'https://s.tv/geo-x.m3u8', q: '', g: 1 }] },
    { id: 'stall.fr', n: 'Stall TV', c: 'FR', k: ['news'], l: '', s: [{ u: 'https://s.tv/f24-stall.m3u8', q: '' }] },
  ],
};

// Desktop Chromium can't decode the TV's HLS streams, so we stub the media element:
// URL containing "dead" -> 'error', "hang" -> nothing, "stall" -> 'playing' then 'waiting' for good
// (reloading it never plays again), anything else -> 'playing'.
// Real decoding is verified on the TV itself.
export function mediaStub() {
  window.__closed = false;
  window.close = function () { window.__closed = true; };
  window.__played = [];
  // Swallow the browser's own (trusted) media errors: it can't reach/decode the fake URLs.
  window.addEventListener('error', function (e) {
    if (e.isTrusted && e.target instanceof HTMLMediaElement) e.stopImmediatePropagation();
  }, true);
  var P = HTMLMediaElement.prototype;
  // The picture's clock: moves while "playing", like a real element (the tuner's watchdog reads it).
  function clock(v) {
    if (!v.__clk) v.__clk = { t: 0, since: 0, running: false, paused: true };
    return v.__clk;
  }
  function now(c) { return c.t + (c.running ? (performance.now() - c.since) / 1000 : 0); }
  function run(v, on) { var c = clock(v); c.t = now(c); c.running = on; c.since = performance.now(); }
  Object.defineProperty(P, 'currentTime', {
    configurable: true,
    get: function () { return now(clock(this)); },
    set: function (t) { var c = clock(this); c.t = t; c.since = performance.now(); }
  });
  Object.defineProperty(P, 'paused', { configurable: true, get: function () { return clock(this).paused; } });
  ['playing', 'waiting', 'error', 'ended'].forEach(function (type) {
    window.addEventListener(type, function (e) {
      if (e.target instanceof HTMLMediaElement) run(e.target, type === 'playing');
    }, true);
  });
  P.load = function () { var c = clock(this); run(this, false); c.t = 0; };
  P.pause = function () { run(this, false); clock(this).paused = true; };
  P.play = function () {
    var v = this, src = v.getAttribute('src') || '';
    clock(v).paused = false;
    window.__played.push(src);
    setTimeout(function () {
      if (v.getAttribute('src') !== src) return;
      var replay = src.indexOf('stall') !== -1 && window.__played.indexOf(src) !== window.__played.length - 1;
      if (src.indexOf('silent') !== -1) return;   // the TV's player just waits on some dead URLs
      if (src.indexOf('dead') !== -1 || src.indexOf('geo') !== -1) v.dispatchEvent(new Event('error'));
      else if (src.indexOf('hang') === -1 && !replay) v.dispatchEvent(new Event('playing'));
      if (src.indexOf('stall') !== -1) {
        setTimeout(function () { if (v.getAttribute('src') === src) v.dispatchEvent(new Event('waiting')); }, 150);
      }
    }, 50);
    return Promise.resolve();
  };
}

export const test = base.extend({
  // The Home a test starts with: the app's own default, or 'rows' (Settings > Home layout) for what only that one has.
  home: ['', { option: true }],
  page: async ({ page, home }, use) => {
    if (home) {
      await page.addInitScript((layout) => window.addEventListener('DOMContentLoaded', () => {
        const choice = App.Store.prototype.choice;
        App.Store.prototype.choice = function (k) { return k === 'homeLayout' && !this.d.settings[k] ? layout : choice.call(this, k); };
      }), home);
    }
    await page.addInitScript(mediaStub);
    await page.addInitScript(() => {
      window.addEventListener('DOMContentLoaded', () => { App.config.startTimeout = 800; App.config.minChannels = 1; App.config.refreshDelayMs = 50; App.config.stuckMs = 1000; App.config.probeMs = 600; App.config.probedStartMs = 800; });
    });
    await page.route('**/data/catalog.json', (r) => r.fulfill({ json: catalog }));
    // The fake stream server, as the app's probe sees it: "dead" 404, "geo" 403, "hang" never
    // answers, anything else a live playlist. page.probed lists what was asked.
    page.probed = [];
    await page.route('https://s.tv/**', (r) => {
      const url = r.request().url(), cors = { 'Access-Control-Allow-Origin': '*' };
      page.probed.push(url);
      if (url.includes('hang')) return;
      if (url.includes('dead')) return r.fulfill({ status: 404, headers: cors, body: '' });
      if (url.includes('geo')) return r.fulfill({ status: 403, headers: cors, body: '' });
      return r.fulfill({ status: 200, headers: cors, contentType: 'application/vnd.apple.mpegurl', body: '#EXTM3U\n#EXT-X-TARGETDURATION:6\n#EXTINF:6,\na.ts\n' });
    });
    // The TV downloads its channel list from iptv-org; tests stay offline unless they route it.
    await page.route('https://iptv-org.github.io/**', (r) => r.abort());
    await page.route(/radio-browser\.info/, (r) => r.abort());
    await page.route('https://flagcdn.com/**', (r) => r.abort());
    await page.route(/open-meteo\.com|geojs\.io/, (r) => r.abort());
    await use(page);
  },
});

export { expect };

// Press a remote key by webOS keyCode-equivalent keyboard key.
export async function press(page, ...keys) {
  for (const k of keys) await page.keyboard.press(k);
}

// ----- weather -----
// The forecast, a place for the TV's address and places by name. Returns what was asked. say: other answers.
export async function weatherServer(page, say = {}) {
  const asked = [], cors = { 'Access-Control-Allow-Origin': '*' };
  const days = ['2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26', '2026-12-27'];
  await page.route(/open-meteo\.com|geojs\.io/, (r) => {
    const url = r.request().url();
    asked.push(url);
    const json = url.includes('geojs') ? { city: 'Haifa', country_code: 'IL', latitude: '32.8184', longitude: '34.9885', ...say.place }
      : url.includes('geocoding') ? { results: [{ name: 'Paris', country_code: 'FR', country: 'France', admin1: 'Île-de-France', latitude: 48.85341, longitude: 2.3488 },
        { name: 'Paris', country_code: 'US', country: 'United States', admin1: 'Texas', latitude: 33.66094, longitude: -95.55551 }] }
        : { current: { temperature_2m: 17.6, weather_code: 61, is_day: 1, ...say.current },
          daily: { time: days, weather_code: [61, 0, 2, 71, 95], temperature_2m_max: [18.2, 20, 21, 9, 15], temperature_2m_min: [11.4, 10, 12, -1.6, 9] } };
    return r.fulfill({ json, headers: cors });
  });
  return asked;
}

// ----- radio -----
export const station = (name, o) => ({ stationuuid: name, name, url_resolved: `https://s.tv/${name.replace(/\s/g, '')}-ok.m3u8`, homepage: '', favicon: '', tags: 'news', countrycode: 'IL', codec: 'MP3', bitrate: 128, hls: 0, lastcheckok: 1, ...o });

// Radio Browser as the TV sees it. answer(url) → JSON, or null for a server that never answers. Returns what was asked.
export async function radioBrowser(page, answer) {
  const asked = [];
  await page.route(/radio-browser\.info/, (r) => {
    const url = r.request().url(), json = answer(url);
    asked.push(url);
    if (json) return r.fulfill({ json, headers: { 'Access-Control-Allow-Origin': '*' } });
  });
  return asked;
}
