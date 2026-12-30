#!/usr/bin/env node
// Build the app for one TV brand:  node scripts/build.mjs <brand> [--speed]  →  dist/<brand>/
// = the shared app/ + platforms/<brand>/platform.js as js/platform.js + platforms/<brand>/files/*.
// --speed: with the speed readout (tools/speed), to measure a real TV.
import { cpSync, existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = resolve(fileURLToPath(new URL('..', import.meta.url)));

// Brand ids: the folders in platforms/.
export function brands({ root = REPO } = {}) {
  const dir = join(root, 'platforms');
  return readdirSync(dir).filter((f) => statSync(join(dir, f)).isDirectory()).sort();
}

export function readBrand(id, { root = REPO } = {}) {
  const file = join(root, 'platforms', id, 'brand.json');
  if (!existsSync(file)) throw new Error(`platforms/${id}/brand.json: missing`);
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch (e) {
    throw new Error(`platforms/${id}/brand.json: ${e.message}`, { cause: e });
  }
}

// Comments and indents are for people who read the code: without a script's comment lines, a style's comments and the spaces
// lines start with, a TV has a fifth less to read at every start. Nothing else can change (test/build.test.mjs compares what is left).
export function withoutComments(text, css) {
  text = text.replace(css ? /[ \t]*\/\*[\s\S]*?\*\//g : /^[ \t]*\/\/.*\n/gm, '').replace(/\n\s+/g, '\n');
  return css ? text.replace(/;\s*}/g, '}') : text;   // a rule's last semicolon says nothing
}

export function build(id, { outDir, root = REPO, speed = false } = {}) {
  const known = brands({ root });
  if (!known.includes(id)) throw new Error(`Unknown brand "${id}". Known: ${known.join(', ')}`);
  const out = resolve(root, outDir || join('dist', id));
  const brandDir = join(root, 'platforms', id);
  rmSync(out, { recursive: true, force: true });
  cpSync(join(root, 'app'), out, { recursive: true, filter: (f) => !f.endsWith('.md') }); // app/AGENTS.md is for agents, not TVs
  cpSync(join(brandDir, 'platform.js'), join(out, 'js', 'platform.js'));
  if (existsSync(join(brandDir, 'files'))) cpSync(join(brandDir, 'files'), out, { recursive: true });
  for (const f of readdirSync(out, { recursive: true }).map(String).filter((x) => /\.(js|css)$/.test(x))) {
    const file = join(out, f);
    writeFileSync(file, withoutComments(readFileSync(file, 'utf8'), f.endsWith('.css')));
  }
  if (speed) {
    cpSync(join(REPO, 'tools', 'speed', 'speed.js'), join(out, 'js', 'speed.js'));
    const page = join(out, 'index.html'), main = '<script src="js/main.js"></script>', html = readFileSync(page, 'utf8');
    if (!html.includes(main)) throw new Error('app/index.html: js/main.js is not where the speed readout expects it');
    writeFileSync(page, html.replace(main, `<script src="js/speed.js"></script>\n  ${main}`));
  }
  return out;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = process.argv.slice(2), speed = args.includes('--speed');
    console.log(build(args.find((a) => a !== '--speed') || '', { speed }));
  } catch (e) {
    console.error(e.message);
    process.exit(1);
  }
}
