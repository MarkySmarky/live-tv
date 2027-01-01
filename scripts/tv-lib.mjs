// The `tv` command, for people and their coding agents:
//   npm run tv -- find                         TVs on this network
//   npm run tv -- doctor  <brand> --tv <ip>    is everything ready? (each check says who fixes it)
//   npm run tv -- install <brand> --tv <ip>    install or update Live TV on that TV
//   npm run tv -- speed   <brand> --tv <ip>    how fast it is on that TV, by itself (--baseline <git ref>: next to that version)
//   npm run tv -- remote  <brand> --tv <ip> <key…>   press remote buttons over the network
// Add --json for exactly one JSON object on stdout (progress goes to stderr).
// Exit codes: 0 done · 2 waiting on the person at the TV (a "human" check failed) · 1 anything else.
// Each brand's work is in platforms/<brand>/installer.mjs; the contract is in platforms/README.md.
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import dgram from 'node:dgram';
import net from 'node:net';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { evaluate, traced } from './devtools.mjs';
import { save, speedRun, table, tryRun, versionsFor } from './speed.mjs';
import { brands as listBrands, readBrand, build as buildBrand } from './build.mjs';

const REPO = resolve(fileURLToPath(new URL('..', import.meta.url)));
const USAGE = 'usage: tv find | doctor <brand> --tv <ip> | install <brand> --tv <ip> [--skip-catalog] [--speed] [--package-only] [--place home|shared] [--passphrase <code>] [--apk latest|<file>] [--port <n>] [--pair-port <n>] | speed <brand> --tv <ip> [--baseline <git ref>] [--try <ideas.json> --part <home|live|menu|countries|list|dial|player>] [--anyway] | remote <brand> --tv <ip> <key…>   [--json]';

export function parseArgs(argv) {
  const opts = { json: false, place: '', skipCatalog: false, speed: false, baseline: '', try: '', part: '', anyway: false, tv: '', passphrase: '', apk: '', packageOnly: false, port: '', pairPort: '' };
  const rest = [];
  let unknown = '';
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--json') opts.json = true;
    else if (a === '--skip-catalog') opts.skipCatalog = true;
    else if (a === '--speed') opts.speed = true;
    else if (a === '--baseline') opts.baseline = argv[++i] || '';
    else if (a === '--try') opts.try = argv[++i] || '';
    else if (a === '--anyway') opts.anyway = true;
    else if (a === '--part') opts.part = argv[++i] || '';
    else if (a === '--tv') opts.tv = argv[++i] || '';
    else if (a === '--place') opts.place = argv[++i] || '';
    else if (a === '--passphrase') opts.passphrase = argv[++i] || '';
    else if (a === '--package-only') opts.packageOnly = true;
    else if (a === '--apk') opts.apk = argv[++i] || '';
    else if (a === '--port') opts.port = argv[++i] || '';
    else if (a === '--pair-port') opts.pairPort = argv[++i] || '';
    else if (a.startsWith('--')) unknown = unknown || a;
    else rest.push(a);
  }
  return { verb: rest[0] || '', brand: rest[1] || '', args: rest.slice(2), opts, unknown };
}

// Where the TV stands, asked once and remembered for each TV: a shared one, such as in an office, has other people's network
// to protect. → a check that waits for the person, or null when it is known.
function placeCheck(ctx, safety) {
  const file = join(ctx.stateDir, 'places.json'), key = ctx.tv || 'default';
  let places = {};
  try { places = JSON.parse(readFileSync(file, 'utf8')); } catch { /* none yet */ }
  if (ctx.opts.place) {
    mkdirSync(ctx.stateDir, { recursive: true, mode: 0o700 });
    writeFileSync(file, JSON.stringify({ ...places, [key]: ctx.opts.place }) + '\n', { mode: 0o600 });
    return null;
  }
  if (places[key]) return null;
  return {
    id: 'place', ok: false, who: 'human', detail: 'Nobody has said yet where this TV stands.',
    fix: 'Is this TV at home, or shared (an office, a shop, a waiting room)? Ask, never guess. Before they choose shared, tell them: ' +
      `${safety.shared} For a shared TV, go through docs/offices.md with them first. Then run install again with --place home or --place shared.`,
  };
}

// Exit code for a list of checks: the first failure decides who acts next.
function codeFor(checks) {
  const failed = checks.find((c) => !c.ok);
  if (!failed) return 0;
  return failed.who === 'human' ? 2 : 1;
}

function printChecks(log, checks) {
  for (const c of checks) {
    log(`${c.ok ? '✓' : '✗'} ${c.id}${c.detail ? ': ' + c.detail : ''}`);
    if (!c.ok && c.fix) log(`  → ${c.who === 'human' ? 'Ask the person at the TV: ' : 'Fix: '}${c.fix}`);
  }
}

export async function runVerb(argv, deps) {
  const { verb, brand, args, opts, unknown } = parseArgs(argv);
  const say = (s) => (opts.json ? deps.log(s) : deps.stdout.write(s + '\n'));
  const finish = (code, result) => {
    if (opts.json) deps.stdout.write(JSON.stringify(result) + '\n');
    else if (result.error) deps.stdout.write('Error: ' + result.error + '\n');
    return code;
  };
  try {
    if (unknown) throw new Error(`${unknown} is not an option; ${USAGE}`);
    if (verb === 'find') {
      const tvs = [];
      const hosts = opts.tv ? [{ ip: opts.tv }] : await deps.net.ssdp(3000);
      const ips = [...new Set(hosts.map((h) => h.ip))];
      for (const b of deps.brands()) {
        let inst;
        try { inst = await deps.loadInstaller(b); } catch (e) { continue; } // dev targets
        const found = await Promise.all(ips.map((ip) => inst.detect(ip, deps.net).catch(() => null)));
        for (const info of found.filter(Boolean)) {
          tvs.push(info);
          say(`${info.brand}  ${info.ip}  ${info.model || ''}  ${info.name || ''}`);
        }
      }
      if (!tvs.length) say('No TVs found. Is the TV on, and on the same network as this computer?');
      return finish(0, { ok: true, tvs });
    }
    if (!['doctor', 'install', 'speed', 'remote'].includes(verb) || !brand) throw new Error(USAGE);
    if (opts.packageOnly && opts.apk) throw new Error('--package-only builds the APK; --apk installs one: use one of them');
    if (opts.speed && opts.apk) throw new Error('--speed needs its own build; --apk installs a ready one: use one of them');
    // They end up in commands and in addresses: only what they are meant to be.
    if (opts.tv && !net.isIP(opts.tv)) throw new Error('--tv takes an IP address, such as 192.0.2.10 (find it with: npm run tv -- find)');
    for (const [flag, v] of [['--port', opts.port], ['--pair-port', opts.pairPort]]) if (v && !/^\d{1,5}$/.test(v)) throw new Error(`${flag} takes a number`);
    if (opts.place && !['home', 'shared'].includes(opts.place)) throw new Error('--place takes home or shared');
    const inst = await deps.loadInstaller(brand);
    if (!inst.apk && (opts.apk || opts.packageOnly)) throw new Error(`${opts.apk ? '--apk' : '--package-only'} is only for Android: ${brand} has no APK`);
    if (!opts.tv && brand !== 'lg' && !opts.packageOnly) throw new Error(`--tv <ip> is required (find it with: npm run tv -- find)`);
    const ctx = {
      tv: opts.tv, distDir: join(REPO, 'dist', brand), stateDir: join(deps.stateRoot, brand),
      run: deps.run, net: deps.net, log: deps.log, opts,
    };
    if (verb === 'remote') {
      if (!inst.remote) throw new Error(`${brand} has no network remote`);
      await inst.remote(ctx, args);
      return finish(0, { ok: true, brand, tv: opts.tv, pressed: args });
    }
    if (verb === 'speed' && !(inst.inspect && inst.reopen)) {
      throw new Error(`${brand} can't be measured by itself yet. Install with --speed, press through the app, and read the box on the screen (tools/speed/README.md)`);
    }
    const checks = await inst.checks(ctx);
    if (!opts.json) printChecks(say, checks);
    const code = codeFor(checks);
    if (verb === 'doctor' || code !== 0) return finish(code, { ok: code === 0, brand, tv: opts.tv, checks });
    const ask = verb === 'install' && !opts.packageOnly && inst.safety ? placeCheck(ctx, inst.safety) : null;
    if (ask) {
      if (!opts.json) printChecks(say, [ask]);
      return finish(2, { ok: false, brand, tv: opts.tv, checks: [...checks, ask] });
    }
    if (verb === 'speed') {
      if (!opts.skipCatalog) { say('Refreshing the channel list…'); await deps.refreshCatalog(); }   // the same list for every version
      const { results, file } = await deps.measureSpeed(inst, ctx, brand, say);
      return finish(0, { ok: true, brand, tv: opts.tv, results, saved: file });
    }
    if (!opts.apk) { // --apk: a ready-made package, nothing to build
      if (!opts.skipCatalog) { say('Refreshing the channel list…'); await deps.refreshCatalog(); }
      say('Building…');
      ctx.distDir = deps.build(brand, { speed: opts.speed });
    }
    say(opts.packageOnly ? 'Packaging…' : 'Installing…');
    await inst.install(ctx);
    say(opts.packageOnly ? 'Done: the APK is built. Nothing was installed.' : 'Done: Live TV is on the TV.');
    const after = inst.safety && !opts.packageOnly ? inst.safety.after : '';
    if (after) say(`One thing left, for the person at the TV: ${after}`);
    return finish(0, { ok: true, brand, tv: opts.tv, installed: !opts.packageOnly, ...(after && { after }) });
  } catch (e) {
    // who: 'human' — the person at the TV has to act (e.g. Allow on a TV prompt): exit 2, like a check.
    if (e.who === 'human') return finish(2, { ok: false, error: e.message, who: 'human' });
    return finish(1, { ok: false, error: e.message });
  }
}

// ---------- the real world ----------

export async function loadInstaller(brand) {
  const known = listBrands();
  if (!known.includes(brand)) throw new Error(`Unknown brand "${brand}". Known: ${known.join(', ')}`);
  if (readBrand(brand).status === 'dev') throw new Error(`${brand} is a dev target, not a TV`);
  return import(pathToFileURL(join(REPO, 'platforms', brand, 'installer.mjs')).href);
}

// run(cmd, args, { env, input, cwd }) → { code, stdout, stderr }. Secrets go in env or input, never args.
export function run(cmd, args = [], { env, input, cwd } = {}) {
  return new Promise((done) => {
    const p = spawn(cmd, args, { cwd: cwd || REPO, env: { ...process.env, ...env } });
    let stdout = '', stderr = '';
    p.stdout.on('data', (d) => { stdout += d; });
    p.stderr.on('data', (d) => { stderr += d; });
    p.on('error', (e) => done({ code: 127, stdout, stderr: stderr + e.message }));
    p.on('close', (code) => done({ code, stdout, stderr }));
    if (input !== undefined) p.stdin.end(input); else p.stdin.end();
  });
}

// A program that keeps running until stop(), such as a connection to the TV.
export function start(cmd, args) {
  const p = spawn(cmd, args, { cwd: REPO, stdio: 'ignore' });
  const closed = new Promise((done) => { p.on('close', done); p.on('error', done); });
  return { stop: () => { p.kill(); return closed; } };
}

const freePort = () => new Promise((done, fail) => {
  const s = net.createServer().on('error', fail).listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => done(port)); });
});

async function measureSpeed(inst, ctx, brand, say) {
  const ideas = ctx.opts.try && JSON.parse(readFileSync(resolve(ctx.opts.try), 'utf8'));
  const page = await inst.inspect({ ...ctx, start }, await freePort()), results = [];
  try {
    const { list, last } = versionsFor(brand, ctx.opts.baseline);
    const tv = {
      evaluate: (expression, timeout, tries) => evaluate(page.base, page.match, expression, { timeout, tries }),
      reopen: () => inst.reopen(ctx),
      traced: (expression, timeout) => traced(page.base, page.match, expression, { timeout }),
      install: (distDir) => inst.install({ ...ctx, distDir }),
    };
    const how = { wait: (ms) => new Promise((r) => setTimeout(r, ms)), log: say, results, anyway: ctx.opts.anyway };
    if (ideas) await tryRun(tv, ideas, ctx.opts.part, list[0].build, last, how);
    else await speedRun(tv, list, last, how);
    say('\n' + table(results));
    return { results, file: save(ctx.stateDir, results) };
  } catch (e) {
    if (results.length) e.message += ` (what it measured before that is in ${save(ctx.stateDir, results)})`;
    throw e;
  } finally { await page.stop(); }
}

function sweep(timeout) {
  return new Promise((done) => {
    const sock = dgram.createSocket('udp4'), found = [];
    const msg = Buffer.from('M-SEARCH * HTTP/1.1\r\nHOST: 239.255.255.250:1900\r\nMAN: "ssdp:discover"\r\nMX: 2\r\nST: ssdp:all\r\n\r\n');
    sock.on('message', (m, r) => found.push({ ip: r.address, headers: m.toString() }));
    sock.on('error', () => {});
    sock.bind(() => { sock.send(msg, 1900, '239.255.255.250'); });
    setTimeout(() => { sock.close(); done(found); }, timeout);
  });
}

const realNet = {
  // GET a URL; never throws: { status: 0 } when unreachable.
  async http(url, { timeout = 3000 } = {}) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(timeout) });
      return { status: r.status, body: await r.text() };
    } catch (e) {
      return { status: 0, body: '', error: e.message };
    }
  },
  // Save a URL to a file (fetch follows redirects, e.g. GitHub release downloads); throws unless 200.
  async download(url, file) {
    const r = await fetch(url, { signal: AbortSignal.timeout(120000) });
    if (r.status !== 200) throw new Error(`Download failed (${r.status}): ${url}`);
    writeFileSync(file, Buffer.from(await r.arrayBuffer()));
  },
  tcpOpen(ip, port, timeout = 1500) {
    return new Promise((done) => {
      const s = net.connect({ host: ip, port, timeout });
      const end = (v) => { s.destroy(); done(v); };
      s.on('connect', () => end(true)).on('timeout', () => end(false)).on('error', () => end(false));
    });
  },
  // SSDP M-SEARCH: every device that answers, with its headers. One sweep per run, shared by
  // `find` and every brand's detect().
  ssdp(timeout = 3000) {
    if (!realNet._ssdp) realNet._ssdp = sweep(timeout);
    return realNet._ssdp;
  },

  // This computer's address on the network that reaches `ip` (what a TV sees as "the computer").
  localAddressFor(ip) {
    return new Promise((done) => {
      const sock = dgram.createSocket('udp4');
      sock.on('error', () => { sock.close(); done(''); });
      sock.connect(9, ip, () => { const a = sock.address().address; sock.close(); done(a); });
    });
  },
};

export function realDeps() {
  return {
    stdout: process.stdout,
    log: (s) => process.stderr.write(s + '\n'),
    run, net: realNet,
    stateRoot: process.env.LIVETV_STATE || join(homedir(), '.livetv'),
    brands: listBrands,
    loadInstaller,
    refreshCatalog: async () => {
      const r = await run(process.execPath, ['scripts/build-catalog.mjs', 'app/data/catalog.json']);
      if (r.code !== 0) throw new Error('Could not refresh the channel list: ' + r.stderr.trim().split('\n').pop());
      await run(process.execPath, ['scripts/fetch-logos.mjs']); // best effort: missing logos show names
    },
    build: (b, more) => buildBrand(b, more),
    measureSpeed,
  };
}
