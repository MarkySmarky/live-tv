import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadApp } from './load-browser.mjs';

// The catalog builder runs on the TV (in a worker) and in Node (scripts/build-catalog.mjs): one source.
const Sandbox = loadApp(['catalog-build.js']);
// Results come from the sandbox's own Array/Object: compare them as plain JSON.
const buildCatalog = (raw, opts) => JSON.parse(JSON.stringify(Sandbox.buildCatalog(raw, opts)));
const rankStream = Sandbox.rankStream;

function fixture() {
  return {
    countries: [
      { code: 'IL', name: 'Israel', flag: '🇮🇱' },
      { code: 'US', name: 'United States', flag: '🇺🇸' },
      { code: 'FR', name: 'France', flag: '🇫🇷' },
    ],
    categories: [
      { id: 'news', name: 'News' },
      { id: 'kids', name: 'Kids' },
      { id: 'auto', name: 'Auto' },
    ],
    channels: [
      { id: 'Kan11.il', name: 'Kan 11', country: 'IL', categories: ['news'], is_nsfw: false, closed: null },
      { id: 'KidsUS.us', name: 'Kids US', country: 'US', categories: ['kids'], is_nsfw: false, closed: null },
      { id: 'Adult.us', name: 'Adult', country: 'US', categories: [], is_nsfw: true, closed: null },
      { id: 'Gone.fr', name: 'Gone', country: 'FR', categories: ['news'], is_nsfw: false, closed: '2024-01-01' },
      { id: 'Dmca.us', name: 'Dmca', country: 'US', categories: ['news'], is_nsfw: false, closed: null },
      { id: 'HeaderOnly.us', name: 'Header Only', country: 'US', categories: ['news'], is_nsfw: false, closed: null },
      { id: 'NoStreams.fr', name: 'No Streams', country: 'FR', categories: ['news'], is_nsfw: false, closed: null },
    ],
    streams: [
      { channel: 'Kan11.il', url: 'http://a.tv/kan-low.m3u8', quality: '480p', labels: [] },
      { channel: 'Kan11.il', url: 'https://a.tv/kan-hd.m3u8', quality: '1080p', labels: [] },
      { channel: 'Kan11.il', url: 'https://a.tv/kan-geo.m3u8', quality: '1080p', labels: ['Geo-blocked'] },
      { channel: 'KidsUS.us', url: 'https://a.tv/kids.m3u8', quality: null, labels: [] },
      { channel: 'Adult.us', url: 'https://a.tv/adult.m3u8', quality: '720p', labels: [] },
      { channel: 'Gone.fr', url: 'https://a.tv/gone.m3u8', quality: '720p', labels: [] },
      { channel: 'Dmca.us', url: 'https://a.tv/dmca.m3u8', quality: '720p', labels: [] },
      { channel: 'HeaderOnly.us', url: 'https://a.tv/h.m3u8', quality: '720p', labels: [], referrer: 'https://x' },
      { channel: null, url: 'https://a.tv/orphan.m3u8', quality: '720p', labels: [] },
      { channel: 'Unknown.xx', url: 'https://a.tv/unknown.m3u8', quality: '720p', labels: [] },
    ],
    logos: [
      { channel: 'Kan11.il', feed: 'SD', in_use: true, format: 'PNG', url: 'https://l.tv/kan-feed.png' },
      { channel: 'Kan11.il', feed: null, in_use: true, format: 'AVIF', url: 'https://l.tv/kan.avif' },
      { channel: 'Kan11.il', feed: null, in_use: true, format: 'PNG', url: 'https://l.tv/kan.png' },
    ],
    blocklist: [{ channel: 'Dmca.us', reason: 'dmca' }],
  };
}

test('keeps only playable, family-safe channels', () => {
  const { catalog } = buildCatalog(fixture(), { now: '2026-12-18T00:00:00Z' });
  assert.deepEqual(catalog.channels.map((c) => c.id).sort(), ['Kan11.il', 'KidsUS.us']);
});

test('reports every drop reason with counts (nothing skipped silently)', () => {
  const { report } = buildCatalog(fixture());
  assert.equal(report.streams.total, 10);
  assert.equal(report.streams.dropped.no_channel, 1);
  assert.equal(report.streams.dropped.unknown_channel, 1);
  assert.equal(report.streams.dropped.needs_headers, 1);
  assert.equal(report.channels.dropped.nsfw, 1);
  assert.equal(report.channels.dropped.closed, 1);
  assert.equal(report.channels.dropped.blocklisted, 1);
  assert.equal(report.channels.kept, 2);
});

test('compact channel shape with streams sorted best-first', () => {
  const { catalog } = buildCatalog(fixture());
  const kan = catalog.channels.find((c) => c.id === 'Kan11.il');
  assert.deepEqual(kan, {
    id: 'Kan11.il',
    n: 'Kan 11',
    c: 'IL',
    k: ['news'],
    l: 'https://l.tv/kan.png',
    o: 11, // its cable number
    s: [
      { u: 'https://a.tv/kan-hd.m3u8', q: '1080p' },
      { u: 'https://a.tv/kan-geo.m3u8', q: '1080p', g: 1 },
      { u: 'http://a.tv/kan-low.m3u8', q: '480p' },
    ],
  });
});

test('a channel keeps its other names, so search can find them; without any, the list stays as small', () => {
  const f = fixture();
  f.channels[0].alt_names = ['כאן 11'];
  f.channels[1].alt_names = [];
  const { catalog } = buildCatalog(f);
  assert.deepEqual(catalog.channels.find((c) => c.id === 'Kan11.il').an, ['כאן 11']);
  assert.ok(!('an' in catalog.channels.find((c) => c.id === 'KidsUS.us')));
});

test('of several logos, the first that is sharp on the largest card and not too heavy for a TV; without one, the largest', () => {
  const pick = (...logos) => {
    const f = fixture();
    f.logos = logos.map(([url, width, height, format = 'PNG']) => ({ channel: 'Kan11.il', feed: null, in_use: true, format, url: 'https://l.tv/' + url, width, height }));
    return buildCatalog(f).catalog.channels.find((c) => c.id === 'Kan11.il').l.replace('https://l.tv/', '');
  };
  assert.equal(pick(['tiny', 54, 21], ['good', 512, 512], ['later', 600, 600]), 'good');
  assert.equal(pick(['good', 512, 256], ['larger', 1000, 500]), 'good', 'the list\'s own order, when the first is good');
  assert.equal(pick(['huge', 4000, 3000], ['good', 400, 300]), 'good');
  assert.equal(pick(['tiny', 54, 21], ['small', 120, 60]), 'small');
  assert.equal(pick(['tiny', 54, 21], ['drawn', 20, 20, 'SVG']), 'drawn');
  assert.equal(pick(['tiny', 54, 21], ['huge', 4000, 3000]), 'huge');
});

test('a Wikimedia logo is asked for in a size a TV needs', () => {
  const f = fixture(), url = (px) => `https://upload.wikimedia.org/wikipedia/commons/thumb/5/5c/A.svg/${px}px-A.svg.png`;
  f.logos = [{ channel: 'Kan11.il', feed: null, in_use: true, format: 'PNG', url: url(960), width: 960, height: 400 }];
  const l = () => buildCatalog(f).catalog.channels.find((c) => c.id === 'Kan11.il').l;
  assert.equal(l(), url(500));
  f.logos[0].url = url(250);
  assert.equal(l(), url(250));
});

test('channel without a usable logo gets empty string', () => {
  const { catalog } = buildCatalog(fixture());
  assert.equal(catalog.channels.find((c) => c.id === 'KidsUS.us').l, '');
});

test('countries and categories only list ones with channels, with counts', () => {
  const { catalog } = buildCatalog(fixture(), { now: '2026-12-18T00:00:00Z' });
  assert.equal(catalog.updated, '2026-12-18T00:00:00Z');
  assert.deepEqual(catalog.countries, [
    { code: 'IL', name: 'Israel', flag: '🇮🇱', count: 1 },
    { code: 'US', name: 'United States', flag: '🇺🇸', count: 1 },
  ]);
  assert.deepEqual(catalog.categories, [
    { id: 'kids', name: 'Kids', count: 1 },
    { id: 'news', name: 'News', count: 1 },
  ]);
});

test('rankStream prefers clean labels, then https, then higher resolution', () => {
  const geo = rankStream({ url: 'https://x', quality: '1080p', labels: ['Geo-blocked'] });
  const clean = rankStream({ url: 'https://x', quality: '720p', labels: [] });
  const http = rankStream({ url: 'http://x', quality: '1080p', labels: [] });
  const unknownQ = rankStream({ url: 'https://x', quality: null, labels: [] });
  assert.ok(clean > geo, 'clean beats geo-blocked');
  assert.ok(clean > http, 'https beats http');
  assert.ok(clean > unknownQ, 'known quality beats unknown');
});

test('streams carry the iptv-org labels the app explains to viewers', () => {
  const f = fixture();
  f.streams.push({ channel: 'KidsUS.us', url: 'https://a.tv/kids-part.m3u8', quality: null, labels: ['Not 24/7'] });
  const { catalog } = buildCatalog(f);
  const kids = catalog.channels.find((c) => c.id === 'KidsUS.us');
  assert.deepEqual(kids.s, [{ u: 'https://a.tv/kids.m3u8', q: '' }, { u: 'https://a.tv/kids-part.m3u8', q: '', n: 1 }]);
});

test('Israeli channels: cable numbers first, then by type (news, sport, kids), then A-Z', () => {
  const ch = (id, name, cats) => ({ id, name, country: 'IL', categories: cats, is_nsfw: false, closed: null });
  const raw = {
    countries: [{ code: 'IL', name: 'Israel', flag: '' }],
    categories: [{ id: 'news', name: 'News' }, { id: 'sports', name: 'Sports' }, { id: 'kids', name: 'Kids' }],
    channels: [ch('Yoyo.il', 'Yoyo', ['kids']), ch('5Sport.il', '5Sport', ['sports']), ch('Keshet12.il', 'Keshet 12', ['general']),
      ch('Kan11.il', 'Kan 11', ['general']), ch('i24NEWSHebrew.il', 'i24NEWS Hebrew', ['news']), ch('Abc.il', 'Abc', [])],
    streams: ['Yoyo.il', '5Sport.il', 'Keshet12.il', 'Kan11.il', 'i24NEWSHebrew.il', 'Abc.il'].map((c) => ({ channel: c, url: 'https://x.tv/' + c, labels: [] })),
    logos: [], blocklist: [],
  };
  const { catalog } = buildCatalog(raw);
  assert.deepEqual(catalog.channels.map((c) => c.n), ['Kan 11', 'Keshet 12', 'i24NEWS Hebrew', '5Sport', 'Yoyo', 'Abc']);
  assert.deepEqual(catalog.channels.map((c) => c.o || null), [11, 12, null, null, null, null]);
});

test('the list carries its format number, so a TV can tell a list from an older app version', () => {
  assert.equal(buildCatalog(fixture()).catalog.v, Sandbox.CATALOG_FORMAT);
  assert.ok(Sandbox.CATALOG_FORMAT >= 3, 'lists from before other names were kept are built again');
});
