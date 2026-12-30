// The weather (app/js/weather.js): when it asks, what it sends, and what it shows from memory.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadApp, memoryStorage } from './load-browser.mjs';

const MIN = 60e3;
const FORECAST = { current: { temperature_2m: 20, weather_code: 3, is_day: 1 },
  daily: { time: ['2026-12-23'], weather_code: [61], temperature_2m_max: [21], temperature_2m_min: [10] } };
const HERE = { city: 'Haifa', country_code: 'IL', latitude: '32.8184', longitude: '34.9885' };

// answer(url) → JSON; throws = no answer.
function setup({ saved, answer = (u) => (u.includes('geojs') ? HERE : FORECAST), storage = memoryStorage() } = {}) {
  const App = loadApp(['config.js', 'store.js', 'weather.js'], { globals: { document: { hidden: false } } });
  const at = { now: 1e12 }, asked = [];
  const store = new App.Store(memoryStorage(saved ? { 'livetv.v1': JSON.stringify(saved) } : {}));
  const w = new App.Weather({ store, storage, now: () => at.now, load: (url) => { asked.push(url); return new Promise((ok) => ok(answer(url))); } });
  w.draw = () => {};
  w.home = {};
  w.ready = true;
  return { App, w, at, asked, store, storage };
}

test('finds where the TV is, then asks for that forecast; again only after half an hour', async () => {
  const { w, at, asked } = setup();
  await w.tick();
  assert.equal(asked.length, 2);
  assert.match(asked[1], /latitude=32\.82&longitude=34\.99&/, 'no more exact than about a kilometre');
  assert.equal(w.current().t, 20);
  at.now += 29 * MIN;
  assert.equal(w.tick(), null);
  at.now += 2 * MIN;
  await w.tick();
  assert.equal(asked.length, 3, 'the place is remembered for a day');
});

test('an address without a known town: the country is named, so nobody takes it for their town\'s weather', async () => {
  const { w } = setup({ answer: (u) => (u.includes('geojs') ? { country: 'United States', country_code: 'US', latitude: '37.751', longitude: '-97.822' } : FORECAST) });
  await w.tick();
  assert.equal(w.place().n, 'United States');
});

test('asks nothing before Home has settled, away from Home, or when it is off', () => {
  const { w, asked, store } = setup();
  w.ready = false;
  assert.equal(w.tick(), null);
  w.ready = true;
  w.home = null;
  assert.equal(w.tick(), null);
  w.home = {};
  store.setChoice('weather', 'off');
  assert.equal(w.tick(), null);
  assert.deepEqual(asked, []);
});

test('a chosen town: the TV\'s address is never looked up, and the old place\'s weather is not shown', async () => {
  const { w, asked, store } = setup();
  await w.tick();
  store.setPlace({ n: 'Paris', c: 'FR', lat: 48.85, lon: 2.35 });
  assert.equal(w.current(), null);
  asked.length = 0;
  await w.tick();
  assert.equal(asked.length, 1);
  assert.match(asked[0], /latitude=48\.85&longitude=2\.35&/);
  assert.ok(w.current());
});

test('a town chosen while an answer is on its way is asked for next', async () => {
  const { w, asked, store } = setup();
  const first = w.tick();
  store.setPlace({ n: 'Paris', c: 'FR', lat: 48.85, lon: 2.35 });
  await first;
  await new Promise((r) => setTimeout(r, 5));
  assert.match(asked[asked.length - 1], /latitude=48\.85/);
  assert.ok(w.current());
});

test('no answer, or a wrong one: nothing to show, and asked again only after ten minutes', async () => {
  for (const bad of [() => { throw new Error('offline'); }, () => ({ error: true }), (u) => (u.includes('geojs') ? HERE : { current: { temperature_2m: 'hot' }, daily: { time: [] } })]) {
    const { w, at, asked } = setup({ answer: bad });
    await w.tick();
    assert.equal(w.current(), null);
    const n = asked.length;
    at.now += 5 * MIN;
    assert.equal(w.tick(), null);
    at.now += 6 * MIN;
    await w.tick();
    assert.ok(asked.length > n);
  }
});

test('remembered for the next start, for three hours; damaged memory is no weather', async () => {
  const one = setup();
  await one.w.tick();
  const next = setup({ storage: one.storage });
  assert.equal(next.w.current().t, 20);
  next.at.now += 181 * MIN;
  assert.equal(next.w.current(), null);
  assert.equal(setup({ storage: memoryStorage({ 'livetv.weather': '{oops' }) }).w.current(), null);
});

test('degrees: Fahrenheit where people use it, or as chosen', () => {
  const { w, store } = setup();
  store.setPlace({ n: 'Paris', c: 'FR', lat: 48.85, lon: 2.35 });
  assert.equal(w.degrees(20), '20°');
  store.setPlace({ n: 'Paris', c: 'US', lat: 33.66, lon: -95.56 });
  assert.equal(w.degrees(20), '68°');
  store.setChoice('degrees', 'c');
  assert.equal(w.degrees(-0.2), '0°');
});

test('every code of the forecast has an icon and words', () => {
  const { sky } = setup().App.Weather;
  const is = (code, day = true) => sky(code, day).join();
  assert.deepEqual([0, 1, 2, 3, 48, 55, 67, 77, 82, 86, 95, 97, 99].map((c) => is(c)), ['sun,Clear', 'sun,Clear', 'weather,Partly cloudy', 'cloud,Cloudy', 'fog,Fog',
    'rain,Rain', 'rain,Rain', 'snow,Snow', 'rain,Rain', 'snow,Snow', 'storm,Storm', 'storm,Storm', 'storm,Storm']);
  assert.equal(is(0, false), 'moon,Clear');
});

test('towns by name: the name as typed, and which Paris it is', async () => {
  const { w, asked } = setup({ answer: () => ({ results: [{ name: 'Paris', country_code: 'US', country: 'United States', admin1: 'Texas', latitude: 33.66094, longitude: -95.55551 }] }) });
  const [p] = await w.find('São & Co');
  assert.match(asked[0], /name=S%C3%A3o%20%26%20Co$/);
  await w.find('חיפה');
  assert.match(asked[1], /language=he&/, 'found only in the language it is typed in');
  assert.equal(p.where, 'Texas, United States');
  assert.equal(p.lat, 33.66);
  const none = setup({ answer: () => ({}) });
  assert.equal((await none.w.find('zzz')).length, 0);
});
