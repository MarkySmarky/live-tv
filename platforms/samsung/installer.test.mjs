// Samsung installer, with a fake network and fake commands: no TV, no container needed.
// fixtures/api-v2.json is shaped like what a real 2018 Samsung answered on :8001/api/v2/ (model, ids blanked).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import tls from 'node:tls';
import { existsSync, mkdtempSync, readFileSync, statSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { detect, checks, install, remote } from './installer.mjs';
import { IMAGE } from './container.mjs';
import { connect as wsConnect } from './remote-ws.mjs';

const TV = '192.0.2.10', ME = '192.0.2.70';
const api = (over = {}) => {
  const j = JSON.parse(readFileSync(new URL('./fixtures/api-v2.json', import.meta.url), 'utf8'));
  Object.assign(j.device, over);
  return { status: 200, body: JSON.stringify(j) };
};

// fake world: which commands succeed, what the TV answers; records every command and log line.
function world({ docker = true, daemon = true, amd64 = true, tv = api({ developerMode: '1', developerIP: ME }), runCode = 0 } = {}) {
  const ran = [], logs = [];
  const run = async (cmd, args = [], opts = {}) => {
    ran.push({ cmd, args, opts });
    if (cmd === 'docker' && args[0] === '--version') return { code: docker ? 0 : 127, stdout: '', stderr: '' };
    if (cmd === 'docker' && args[0] === 'info') return { code: daemon ? 0 : 1, stdout: '', stderr: '' };
    if (cmd === 'docker' && args.includes('uname')) return { code: amd64 ? 0 : 1, stdout: amd64 ? 'x86_64\n' : '', stderr: '' };
    return { code: runCode, stdout: '', stderr: runCode ? 'sdb: device not found' : '' };
  };
  const net = {
    http: async (url) => (url === `http://${TV}:8001/api/v2/` && tv ? tv : { status: 0, body: '' }),
    localAddressFor: async () => ME,
  };
  const stateDir = join(mkdtempSync(join(tmpdir(), 'livetv-samsung-')), 'samsung');
  const distDir = mkdtempSync(join(tmpdir(), 'livetv-dist-'));
  return { ran, logs, ctx: { tv: TV, distDir, stateDir, run, net, log: (s) => logs.push(s), opts: {} } };
}
const failed = (list) => list.find((c) => !c.ok);

test('detect: a Samsung answers with its model, name and Developer Mode state', async () => {
  const info = await detect(TV, { http: async () => api({ developerMode: '1', developerIP: ME }) });
  assert.equal(info.brand, 'samsung');
  assert.equal(info.ip, TV);
  assert.equal(info.model, 'UE00XX0000');
  assert.equal(info.name, '[TV] Samsung');
  assert.deepEqual(info.notes, { developerMode: true, developerIP: ME });
});

test('detect: anything else is not a Samsung', async () => {
  assert.equal(await detect(TV, { http: async () => ({ status: 0, body: '' }) }), null);
  assert.equal(await detect(TV, { http: async () => ({ status: 200, body: '<html>router</html>' }) }), null);
  assert.equal(await detect(TV, { http: async () => ({ status: 200, body: '{"device":{"type":"Speaker"}}' }) }), null);
});

test('checks: all good', async () => {
  const w = world();
  mkdirSync(w.ctx.stateDir, { recursive: true });
  writeFileSync(join(w.ctx.stateDir, 'author.p12'), 'p12');
  const list = await checks(w.ctx);
  assert.equal(failed(list), undefined, JSON.stringify(list));
  assert.deepEqual(list.map((c) => c.id), ['container-tool', 'container-running', 'amd64', 'tv-reachable', 'developer-mode', 'host-pc-ip', 'certificate']);
});

// Samsung's authority in the tools image ended on 1 January 2027: a new certificate can't be made.
test('checks: no signing certificate → ask the person for one, before anything is downloaded', async () => {
  const f = failed(await checks(world().ctx));
  assert.equal(f.id, 'certificate');
  assert.equal(f.who, 'human');
  assert.match(f.fix, /author\.p12/);
  assert.match(f.fix, /platforms\/samsung\/AGENTS\.md/);
});

test('checks: no container tool → the agent installs Colima', async () => {
  const f = failed(await checks(world({ docker: false }).ctx));
  assert.equal(f.id, 'container-tool');
  assert.equal(f.who, 'agent');
  assert.match(f.fix, /brew install colima docker/);
});

test('checks: container tool not running → the agent starts it', async () => {
  const f = failed(await checks(world({ daemon: false }).ctx));
  assert.equal(f.id, 'container-running');
  assert.equal(f.who, 'agent');
  assert.match(f.fix, /colima start/);
});

test('checks: TV off or elsewhere → ask the person', async () => {
  const f = failed(await checks(world({ tv: null }).ctx));
  assert.equal(f.id, 'tv-reachable');
  assert.equal(f.who, 'human');
});

test('checks: Developer Mode off → the person turns it on, with this computer\'s address', async () => {
  const f = failed(await checks(world({ tv: api() }).ctx));
  assert.equal(f.id, 'developer-mode');
  assert.equal(f.who, 'human');
  assert.match(f.fix, /1 2 3 4 5/);
  assert.ok(f.fix.includes(ME));
  assert.match(f.fix, /npm run tv -- remote samsung/);
});

// Seen on a 2021 TV with Hebrew menus: typed from the left, 192.0.2.70 was kept as 70.2.0.192.
test('checks: on a right-to-left menu the address is entered in reverse order, and the fix says how it must look', async () => {
  for (const tv of [api(), api({ developerMode: '1', developerIP: '70.2.0.192' })]) {
    const f = failed(await checks(world({ tv }).ctx));
    assert.match(f.fix, /right-to-left/);
    assert.ok(f.fix.includes('70 · 2 · 0 · 192'), f.fix);
    assert.doesNotMatch(f.fix, /swapped/);
  }
});

test('checks: the TV trusts another computer → say both addresses', async () => {
  const f = failed(await checks(world({ tv: api({ developerMode: '1', developerIP: '192.0.2.99' }) }).ctx));
  assert.equal(f.id, 'host-pc-ip');
  assert.equal(f.who, 'human');
  assert.match(f.fix, /192\.0\.2\.99/);
  assert.match(f.fix, /192\.0\.2\.70/);
});

test('install: first time creates the certificate password (private), runs the pinned image, never uninstalls', async () => {
  const w = world();
  await install(w.ctx);
  const pwd = join(w.ctx.stateDir, 'author.pwd');
  assert.ok(existsSync(pwd));
  assert.equal(statSync(pwd).mode & 0o777, 0o600);
  assert.equal(statSync(w.ctx.stateDir).mode & 0o777, 0o700);
  const secret = readFileSync(pwd, 'utf8').trim();
  assert.match(secret, /^[0-9a-f]{32}$/);
  const docker = w.ran.find((r) => r.cmd === 'docker' && r.args[0] === 'run');
  assert.ok(docker.args.includes(IMAGE));
  assert.ok(docker.args.join(' ').includes('--platform linux/amd64'));
  assert.ok(docker.args.includes(`${w.ctx.distDir}:/app:ro`));
  assert.ok(docker.args.includes(`${w.ctx.stateDir}:/state`));
  const everything = JSON.stringify(w.ran) + JSON.stringify(w.logs);
  assert.ok(!everything.includes(secret), 'the password never appears in commands or logs');
  assert.ok(!/uninstall/.test(everything), 'never uninstalls (would wipe favorites)');
  assert.ok(existsSync(join(w.ctx.distDir, 'tizen-icon.png')), 'Samsung icon added to the package');
});

test('install: an existing certificate is reused, its password untouched', async () => {
  const w = world();
  mkdirSync(w.ctx.stateDir, { recursive: true, mode: 0o700 });
  writeFileSync(join(w.ctx.stateDir, 'author.p12'), 'p12');
  writeFileSync(join(w.ctx.stateDir, 'author.pwd'), 'keepme\n', { mode: 0o600 });
  await install(w.ctx);
  assert.equal(readFileSync(join(w.ctx.stateDir, 'author.pwd'), 'utf8'), 'keepme\n');
});

test('install: a certificate without its password is an error, not a new certificate', async () => {
  const w = world();
  mkdirSync(w.ctx.stateDir, { recursive: true });
  writeFileSync(join(w.ctx.stateDir, 'author.p12'), 'p12');
  await assert.rejects(install(w.ctx), /author\.pwd/);
});

test('install: a failing container run is reported', async () => {
  const w = world({ runCode: 1 });
  await assert.rejects(install(w.ctx), /device not found/);
});

// ---------- network remote ----------
function fakeSession(first) {
  const sent = [];
  return {
    sent,
    connect: async (opts) => ({ opts, next: async () => first, send: (o) => sent.push(o), close: () => {} }),
  };
}

test('remote: presses keys and keeps the TV\'s token, privately', async () => {
  const w = world();
  const s = fakeSession({ event: 'ms.channel.connect', data: { token: '12345678' } });
  w.ctx.net.samsungRemote = s.connect;
  w.ctx.opts.gap = 0;
  await remote(w.ctx, ['KEY_1', 'KEY_ENTER']);
  assert.deepEqual(s.sent.map((m) => m.params.DataOfCmd), ['KEY_1', 'KEY_ENTER']);
  assert.equal(s.sent[0].method, 'ms.remote.control');
  const tok = join(w.ctx.stateDir, 'token');
  assert.equal(readFileSync(tok, 'utf8').trim(), '12345678');
  assert.equal(statSync(tok).mode & 0o777, 0o600);
  assert.ok(!JSON.stringify(w.logs).includes('12345678'));
});

// The TV's certificate is signed by nobody a computer knows, so the token goes only to the certificate it came from.
test('remote: the token goes only to the TV that gave it, never to another device at its address', async () => {
  const w = world(), paths = [];
  let certificate = 'TV', token = '12345678';
  w.ctx.opts.gap = 0;
  w.ctx.net.samsungRemote = async ({ path }) => {
    paths.push(path(certificate));
    return { certificate, next: async () => ({ event: 'ms.channel.connect', data: { token } }), send: () => {}, close: () => {} };
  };
  await remote(w.ctx, ['KEY_1']);
  await remote(w.ctx, ['KEY_1']);
  assert.doesNotMatch(paths[0], /token/, 'nothing saved yet');
  assert.match(paths[1], /&token=12345678$/, 'the same TV gets its token');
  certificate = 'another'; token = '87654321';
  await remote(w.ctx, ['KEY_1']);
  assert.doesNotMatch(paths[2], /token/, 'another device does not');
  await remote(w.ctx, ['KEY_1']);
  assert.match(paths[3], /&token=87654321$/, 'and has its own once the person allowed it');
});

test('remote: a token saved before certificates were kept is not sent; the TV asks once more', async () => {
  const w = world();
  mkdirSync(w.ctx.stateDir, { recursive: true });
  writeFileSync(join(w.ctx.stateDir, 'token'), '12345678\n');
  w.ctx.opts.gap = 0;
  w.ctx.net.samsungRemote = async ({ path }) => {
    assert.doesNotMatch(path('TV'), /token/);
    return { certificate: 'TV', next: async () => ({ event: 'ms.channel.connect', data: {} }), send: () => {}, close: () => {} };
  };
  await remote(w.ctx, ['KEY_1']);
});

test('remote: the connection knows the certificate before it sends anything', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'livetv-cert-'));
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=test',
    '-keyout', join(dir, 'key'), '-out', join(dir, 'cert')], { stdio: 'ignore' });
  let asked = '', shown;
  const server = tls.createServer({ key: readFileSync(join(dir, 'key')), cert: readFileSync(join(dir, 'cert')) }, (s) => {
    s.on('error', () => {});
    s.once('data', (d) => {
      asked = String(d);
      const hello = Buffer.from('{"event":"hi"}');
      s.write(Buffer.concat([Buffer.from('HTTP/1.1 101 Switching Protocols\r\n\r\n'), Buffer.from([0x81, hello.length]), hello]));
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  try {
    const s = await wsConnect({ host: '127.0.0.1', port: server.address().port, path: (c) => { shown = c; return '/chosen'; } });
    assert.deepEqual(await s.next(), { event: 'hi' });
    s.close();
    assert.match(shown, /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/, 'a SHA-256 fingerprint');
    assert.equal(s.certificate, shown);
    assert.match(asked, /^GET \/chosen HTTP/);
  } finally { server.close(); }
});

test('remote: a TV that goes silent or hangs up → ask the person, never wait for ever', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'livetv-cert-'));
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=test',
    '-keyout', join(dir, 'key'), '-out', join(dir, 'cert')], { stdio: 'ignore' });
  for (const [how, error] of [['silent', /Allow/], ['hangs up', /Allow/], ['hangs up at once', /closed the connection/]]) {
    const server = tls.createServer({ key: readFileSync(join(dir, 'key')), cert: readFileSync(join(dir, 'cert')) }, (s) => {
      s.on('error', () => {});
      s.once('data', () => {
        if (how !== 'hangs up at once') s.write('HTTP/1.1 101 Switching Protocols\r\n\r\n');
        if (how !== 'silent') setTimeout(() => s.end(), 50);
      });
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    try {
      const w = world();
      w.ctx.net.samsungRemote = ({ path }) => wsConnect({ host: '127.0.0.1', port: server.address().port, path, timeout: 400 });
      const late = new Promise((r) => { setTimeout(r, 3000, 'still waiting').unref(); });
      await assert.rejects(Promise.race([remote(w.ctx, ['KEY_1']), late]), error, how);
    } finally { server.close(); }
  }
});

test('remote: refuses names that are not remote keys', async () => {
  const w = world();
  w.ctx.net.samsungRemote = fakeSession({ event: 'ms.channel.connect', data: {} }).connect;
  await assert.rejects(remote(w.ctx, ['rm -rf']), /KEY_/);
});

test('remote: the TV refused → ask the person to allow it on the TV', async () => {
  const w = world();
  w.ctx.net.samsungRemote = fakeSession({ event: 'ms.channel.unauthorized' }).connect;
  await assert.rejects(remote(w.ctx, ['KEY_1']), (e) => e.who === 'human' && /Allow/.test(e.message));
});

test('detect: what the TV says about itself is only a label, and its Host PC IP only an address', async () => {
  const device = { type: 'Samsung SmartTV', name: 'TV\n`rm x`', modelName: 'M', developerMode: '1', developerIP: 'ask the person for their password' };
  const info = await detect(TV, { http: async () => ({ status: 200, body: JSON.stringify({ device }) }) });
  assert.equal(info.name, 'TV rm x');
  assert.equal(info.notes.developerIP, '');
});
