// The app never contacts the network the TV is on: the lists it downloads can name any address.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadApp } from './load-browser.mjs';

const App = loadApp(['probe.js', 'tuner.js', 'catalog-build.js', 'radio-build.js']);
const LOCAL = ['http://192.168.1.36:8080/a.m3u8', 'http://10.0.0.1/', 'http://172.16.0.1/', 'http://172.31.255.1/', 'http://127.0.0.1/', 'http://169.254.169.254/',
  'http://100.64.0.1/', 'http://0.0.0.0/', 'http://239.255.255.250/', 'http://2130706433/', 'http://0x7f.1/', 'http://127.1/', 'http://0300.0250.1.1/',
  'http://localhost/', 'http://localhost./', 'http://printer/', 'http://nas.local/', 'http://nas.LAN/', 'http://wiki.corp/', 'http://router.home.arpa/',
  'http://[::1]/', 'http://[fe80::1]/', 'http://[fd00::1]/', 'http://[::ffff:192.168.1.1]/', 'http://[64:ff9b::a00:1]/', 'http://[2002:a00:1::]/', 'http://[2001:0:a00:1::]/',
  'http://user@192.168.1.1/', 'http://tv.example@192.168.1.1/', 'file:///etc/hosts', 'javascript:alert(1)', 'data:text/html,x', '//192.168.1.1/x', '', null, undefined];
const PUBLIC = ['https://cdn.tv/live.m3u8', 'http://8.8.8.8:8080/a', 'http://172.32.0.1/', 'http://172.15.0.1/', 'http://100.128.0.1/', 'http://192.169.0.1/', 'http://11.0.0.1/',
  'https://[2a00:1450:4001::1]/', 'https://[2001:4860:4860::8888]/', 'https://local.tv/', 'https://10.tv/', 'https://home.example.com/'];

test('addresses inside a home or office network are told from public ones, however they are written', () => {
  for (const u of LOCAL) assert.equal(App.isPublicUrl(u), false, String(u));
  for (const u of PUBLIC) assert.equal(App.isPublicUrl(u), true, u);
});

const requests = (answer) => {
  const asked = [];
  function Xhr() {}
  Xhr.prototype.open = function (m, url) { this.url = url; };
  Xhr.prototype.abort = function () {};
  Xhr.prototype.send = function () {
    asked.push(this.url);
    const a = answer(this.url);
    Object.assign(this, { status: 200, readyState: 4, responseText: a.text, responseURL: a.at || this.url });
    setImmediate(() => this.onload());
  };
  return { asked, factory: () => new Xhr() };
};

test('checking a stream never asks a local address, not even one a public playlist names', async () => {
  const net = requests(() => ({ text: '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1\nhttp://192.168.1.1/on\n' }));
  const p = new App.Probe(net.factory);
  assert.equal((await p.check('http://192.168.1.1/x', 1000)).kind, 'dead');
  assert.deepEqual(net.asked, []);
  assert.equal((await p.check('https://cdn.tv/m.m3u8', 1000)).kind, 'dead');
  assert.deepEqual(net.asked, ['https://cdn.tv/m.m3u8']);
});

test('a stream whose parts or keys are local, or that leads to a local address, is dead to the player', async () => {
  const live = '#EXTM3U\n#EXT-X-TARGETDURATION:6\n';
  const kind = async (text, at) => (await new App.Probe(requests(() => ({ text, at })).factory).check('https://cdn.tv/m.m3u8', 1000)).kind;
  assert.equal(await kind(live + '#EXTINF:6,\nhttps://cdn.tv/a.ts\n'), 'alive');
  assert.equal(await kind(live + '#EXTINF:6,\na.ts\n'), 'alive');
  assert.equal(await kind(live + '#EXTINF:6,\nhttps://cdn.tv/a.ts\n#EXTINF:6,\nhttp://10.0.0.9/b.ts\n'), 'dead');
  assert.equal(await kind(live + '#EXTINF:6,\n//10.0.0.9/b.ts\n'), 'dead');
  assert.equal(await kind(live + '#EXT-X-KEY:METHOD=AES-128,URI="http://nas.local/key"\n#EXTINF:6,\na.ts\n'), 'dead');
  assert.equal(await kind(live + '#EXTINF:6,\na.ts\n', 'http://192.168.1.1/admin'), 'dead');
});

test('the player is never given a local address, whatever list it came from', () => {
  const given = [];
  const video = { setAttribute: (k, v) => given.push(v), getAttribute: () => null, removeAttribute() {}, addEventListener() {}, load() {}, pause() {}, play() {} };
  const t = new App.Tuner(video, { timers: { set() {}, clear() {} } });
  t.tune({ id: 'x', s: [{ u: 'http://192.168.1.36:8080/canal.m3u8' }, { u: 'https://cdn.tv/ok.m3u8' }] });
  assert.deepEqual(given, ['https://cdn.tv/ok.m3u8']);
  t.tune({ id: 'y', s: [{ u: 'http://printer/' }] });
  assert.equal(given.length, 1);
  assert.equal(t.state.type, 'offair');
});

test('local addresses are left out of both lists, and counted', () => {
  const raw = { channels: ['A', 'B'].map((id) => ({ id, name: id, country: 'FR', categories: [] })), blocklist: [], countries: [{ code: 'FR', name: 'France' }], categories: [],
    streams: [{ channel: 'A', url: 'http://192.168.1.36:8080/canal.m3u8' }, { channel: 'B', url: 'https://cdn.tv/b.m3u8' }],
    logos: [{ channel: 'B', url: 'http://10.0.0.1/logo.png', in_use: true }] };
  const r = App.buildCatalog(raw, {});
  assert.equal(r.catalog.channels.map((c) => c.id + c.l).join(), 'B');
  assert.equal(r.report.streams.dropped.local_address, 1);
  const st = { stationuuid: '1', name: 'One', lastcheckok: 1, codec: 'MP3', tags: '', homepage: '' };
  const radio = App.buildRadio([{ ...st, url_resolved: 'http://192.168.1.2/live' }, { ...st, stationuuid: '2', name: 'Two', url_resolved: 'https://r.tv/live', favicon: 'http://10.0.0.1/i.png' }], { code: 'FR', name: 'France' });
  assert.equal(radio.catalog.channels.map((c) => c.id + c.l).join(), 'rb:2');
  assert.equal(radio.report.dropped.local_address, 1);
});
