// Install Live TV on a Samsung (Tizen) TV — without Tizen Studio. Driven by `npm run tv`
// (scripts/tv-lib.mjs); the installer contract is in platforms/README.md.
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync, chmodSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { isIP } from 'node:net';
import { join } from 'node:path';
import { plain } from '../../scripts/plain.mjs';
import { IMAGE, SCRIPT, APP_ID } from './container.mjs';
import { connect as wsConnect } from './remote-ws.mjs';

const ICON = new URL('../../assets/icon-400.png', import.meta.url).pathname;
const check = (id, ok, detail, fix = '', who = 'agent') => ({ id, ok, detail, fix, who });

export async function detect(ip, net) {
  const r = await net.http(`http://${ip}:8001/api/v2/`);
  if (r.status !== 200) return null;
  let d;
  try { d = JSON.parse(r.body).device; } catch (e) { return null; }
  if (!d || (d.type !== 'Samsung SmartTV' && d.OS !== 'Tizen')) return null;
  return {
    brand: 'samsung', ip, model: plain(d.modelName || d.model), name: plain(d.name),
    notes: { developerMode: d.developerMode === '1', developerIP: isIP(d.developerIP) ? d.developerIP : '' },
  };
}

export const safety = {
  shared: 'Developer Mode stays on, and lets the computer at its Host PC IP install apps on the TV. Whoever gets that address on the ' +
    'network could do the same: ask whoever runs the network to reserve this computer\'s address.',
  after: 'Leave Developer Mode on: turning it off may delete Live TV and its favorites. It only accepts the computer at its Host PC IP, ' +
    'so keep that address for this computer.',
};

export async function checks(ctx) {
  const { run, net, tv } = ctx;
  const list = [];
  const add = (c) => { list.push(c); return c.ok; };

  if (!add((await run('docker', ['--version'])).code === 0
    ? check('container-tool', true, 'docker found')
    : check('container-tool', false, 'No container tool (Samsung\'s signing and install tools run in one).',
      'macOS: brew install colima docker && colima start --vm-type vz --vz-rosetta   (or install Docker Desktop and open it)'))) return list;
  if (!add((await run('docker', ['info'])).code === 0
    ? check('container-running', true, 'running')
    : check('container-running', false, 'The container tool is installed but not running.',
      'colima start --vm-type vz --vz-rosetta   (Docker Desktop: open the app)'))) return list;
  const arch = await run('docker', ['run', '--rm', '--platform', 'linux/amd64', 'alpine:3', 'uname', '-m']);
  if (!add(arch.code === 0 && /x86_64/.test(arch.stdout)
    ? check('amd64', true, 'can run Intel (amd64) images')
    : check('amd64', false, 'The container tool cannot run Intel (amd64) images; Samsung\'s tools need that.',
      'colima stop && colima start --vm-type vz --vz-rosetta   (Docker Desktop: Settings → General → Use Rosetta)'))) return list;

  const info = await detect(tv, net);
  if (!add(info
    ? check('tv-reachable', true, `${info.name} (${info.model}) at ${tv}`)
    : check('tv-reachable', false, `No Samsung TV answers at ${tv}.`,
      'Turn the TV on and make sure it is on the same network as this computer. (npm run tv -- find lists the TVs it can see.)', 'human'))) return list;

  const me = await net.localAddressFor(tv);
  const rtl = `If the TV's menus are in a right-to-left language, the boxes may count from the right: if this check then shows the ` +
    `address backwards, enter it so that it reads ${me.split('.').reverse().join(' · ')} from left to right.`;
  const devSteps = `On the TV: open Apps, then type 1 2 3 4 5 with the remote. In the Developer Mode window switch it On, ` +
    `enter ${me} as Host PC IP, press OK, then restart the TV (hold Power until it turns off and on). ` +
    `No number buttons? The agent can press them: npm run tv -- remote samsung --tv ${tv} KEY_1 KEY_2 KEY_3 KEY_4 KEY_5. ` + rtl;
  if (!add(info.notes.developerMode
    ? check('developer-mode', true, 'on')
    : check('developer-mode', false, 'Developer Mode is off.', devSteps, 'human'))) return list;
  if (!add(info.notes.developerIP === me
    ? check('host-pc-ip', true, `the TV trusts ${me} (this computer)`)
    : check('host-pc-ip', false, `The TV trusts ${info.notes.developerIP}, but this computer is ${me}.`,
      `On the TV: open Apps, type 1 2 3 4 5, change Host PC IP from ${info.notes.developerIP} to ${me}, press OK, then restart the TV (hold Power until it turns off and on: ` +
      `the new address shows only after that). ${rtl} ` +
      `(If the router keeps changing this computer's address, reserve it in the router.)`, 'human'))) return list;

  // Samsung's authority in the tools image ended on 1 January 2027, so container.sh can't make a certificate any more.
  add(existsSync(join(ctx.stateDir, 'author.p12'))
    ? check('certificate', true, 'signing certificate found (updates keep the TV\'s favorites)')
    : check('certificate', false, `There is no signing certificate in ${ctx.stateDir}, and Samsung's tools can't make one since 1 January 2027.`,
      'Do you have a Samsung certificate made before that day, for instance in Tizen Studio? It goes in that folder as author.p12, with ' +
      'its password in author.pwd. What else can work: platforms/samsung/AGENTS.md, "If there is no signing certificate".', 'human'));
  return list;
}

export async function install(ctx) {
  const { stateDir, distDir, run, log, tv } = ctx;
  mkdirSync(stateDir, { recursive: true, mode: 0o700 });
  chmodSync(stateDir, 0o700);
  const p12 = join(stateDir, 'author.p12'), pwd = join(stateDir, 'author.pwd');
  if (!existsSync(pwd)) {
    if (existsSync(p12)) throw new Error(`${p12} exists but ${pwd} (its password) is missing; restore it rather than making a new certificate, or the TV will refuse the update.`);
    writeFileSync(pwd, randomBytes(16).toString('hex') + '\n', { mode: 0o600 });
  }
  copyFileSync(ICON, join(distDir, 'tizen-icon.png'));
  const env = ['-e', `APP_ID=${APP_ID}`, '-e', `TV=${tv}`];
  log('Running Samsung\'s tools in a container (the first run downloads about 1 GB)…');
  const r = await run('docker', ['run', '--rm', '--platform', 'linux/amd64',
    '-v', `${distDir}:/app:ro`, '-v', `${stateDir}:/state`, '-v', `${SCRIPT}:/livetv/container.sh:ro`,
    ...env, IMAGE, 'bash', '/livetv/container.sh']);
  if (r.code !== 0) throw new Error('Samsung install failed: ' + (r.stderr || r.stdout).trim().split('\n').slice(-3).join(' | '));
}

// Press remote buttons over the network: KEY_1 … KEY_9, KEY_0, KEY_ENTER, KEY_RETURN, KEY_LEFT, …
export async function remote(ctx, keys) {
  for (const k of keys) if (!/^KEY_[A-Z0-9_]+$/.test(k)) throw new Error(`"${k}" is not a remote key (use names like KEY_1, KEY_ENTER, KEY_LEFT)`);
  mkdirSync(ctx.stateDir, { recursive: true, mode: 0o700 });
  // The token goes only to the certificate it came from: another device at the TV's address must not get it.
  const tokenFile = join(ctx.stateDir, 'token'), certificateFile = join(ctx.stateDir, 'token-certificate');
  const saved = (file) => (existsSync(file) ? readFileSync(file, 'utf8').trim() : '');
  const token = saved(tokenFile), knownCertificate = saved(certificateFile);
  const name = Buffer.from('Live TV').toString('base64');
  const connect = ctx.net.samsungRemote || wsConnect;
  ctx.log('Connecting to the TV (the first time, or if its certificate is new, the TV asks to allow "Live TV")…');
  const s = await connect({ host: ctx.tv, path: (certificate) =>
    `/api/v2/channels/samsung.remote.control?name=${name}${token && certificate && certificate === knownCertificate ? '&token=' + token : ''}` });
  try {
    const hello = await s.next();
    if (!hello || hello.event !== 'ms.channel.connect') {
      const e = new Error('The TV did not allow the remote. Ask the person to choose Allow on the TV\'s "Live TV" prompt, then run this again.');
      e.who = 'human';
      throw e;
    }
    if (hello.data && hello.data.token) {
      writeFileSync(tokenFile, String(hello.data.token) + '\n', { mode: 0o600 });
      writeFileSync(certificateFile, (s.certificate || '') + '\n', { mode: 0o600 });
    }
    const gap = ctx.opts && ctx.opts.gap !== undefined ? ctx.opts.gap : 700;
    for (const k of keys) {
      s.send({ method: 'ms.remote.control', params: { Cmd: 'Click', DataOfCmd: k, Option: 'false', TypeOfRemote: 'SendRemoteKey' } });
      await new Promise((r) => setTimeout(r, gap));
    }
  } finally {
    s.close();
  }
}
