#!/usr/bin/env node
// Copy the imgur channel logos into app/data/logos/ so the install carries them:
// imgur answers TV browsers with 429, so the TV can't load them itself.
// Usage: node scripts/fetch-logos.mjs [catalog.json]   (never committed: app/data/ is ignored)
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

// Same rule as UI.logoSrc in app/js/ui.js (tested to agree).
export const logoFile = (id) => String(id).replace(/[^\w.-]/g, '_') + '.webp';

// Only imgur itself, encrypted: the list can name any address, and this runs on the installer's computer.
export function fromImgur(url) {
  try { const u = new URL(url); return u.protocol === 'https:' && /(^|\.)imgur\.com$/.test(u.hostname) && !u.port; } catch { return false; }
}

// Copies made before tidy() was as it is now are fetched again. Change the date when tidy() changes.
const TIDY_SINCE = Date.parse('2026-12-30T18:00:00Z');
const LARGEST = { width: 320, height: 160 };   // the off-air screen's plate, the largest: a little more than it shows (.plate .logo in styles.css)

// A logo as the app's light cards need it. TVs can't do this themselves: it costs them time, and a page may not read these pictures.
// The white box round a logo and the empty room round it go, and a white logo, unseen on a light card, turns dark.
export async function tidy(file) {
  const { data: p, info: { width: w, height: h } } = await sharp(file).resize(1000, 1000, { fit: 'inside', withoutEnlargement: true })
    .ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const low = (i) => Math.min(p[i], p[i + 1], p[i + 2]), high = (i) => Math.max(p[i], p[i + 1], p[i + 2]);
  let edge = 0, whiteEdge = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x += y === 0 || y === h - 1 ? 1 : Math.max(1, w - 1)) {
    const i = (y * w + x) * 4;
    edge++;
    if (p[i + 3] > 250 && low(i) > 240) whiteEdge++;
  }
  // White becomes clear and colours stay: on white, every pixel looks as it did.
  if (whiteEdge > edge * 0.95) for (let i = 0; i < p.length; i += 4) {
    const a = 255 - low(i);
    for (let c = 0; a && c < 3; c++) p[i + c] = Math.round(255 - (255 - p[i + c]) * 255 / a);
    p[i + 3] = Math.round(p[i + 3] * a / 255);
  }
  let left = w, top = h, right = -1, bottom = -1, seen = 0, white = 0, dark = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    if (p[i + 3] <= 16) continue;
    left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = y;
    if (p[i + 3] < 128) continue;
    seen++;
    if (low(i) > 225) white++;
    if (high(i) < 90) dark++;
  }
  if (right < 0) throw new Error('nothing in it');
  if (white > seen * 0.75 && dark < seen * 0.03) for (let i = 0; i < p.length; i += 4) {
    if (high(i) - low(i) < 30) p[i] = p[i + 1] = p[i + 2] = Math.max(30, 285 - low(i));
  }
  return sharp(p, { raw: { width: w, height: h, channels: 4 } })
    .extract({ left, top, width: right - left + 1, height: bottom - top + 1 })
    .resize({ ...LARGEST, fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 85, alphaQuality: 90 }).toBuffer();
}

async function main(catalogPath = 'app/data/catalog.json', outDir = 'app/data/logos') {
  const { channels } = JSON.parse(readFileSync(catalogPath, 'utf8'));
  mkdirSync(outDir, { recursive: true });
  const saved = (id) => { const f = resolve(outDir, logoFile(id)); return existsSync(f) && statSync(f).mtimeMs > TIDY_SINCE; };
  const todo = channels.filter((c) => fromImgur(c.l) && !saved(c.id));
  let ok = 0, failed = 0, i = 0;
  const worker = async () => {
    while (i < todo.length) {
      const c = todo[i++];
      try {
        const r = await fetch(c.l, { redirect: 'error', signal: AbortSignal.timeout(15000) });
        if (!r.ok) throw new Error(r.status);
        writeFileSync(resolve(outDir, logoFile(c.id)), await tidy(Buffer.from(await r.arrayBuffer())));
        ok++;
      } catch { failed++; } // the card shows the channel name instead; the next install retries
    }
  };
  await Promise.all(Array.from({ length: 12 }, worker));
  console.error(`logos: ${ok} fetched, ${failed} failed, ${channels.length - todo.length} already there or not on imgur`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv[2]);
