// The logos an install carries (scripts/fetch-logos.mjs): made ready for the app's light cards.
import test from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { tidy } from '../scripts/fetch-logos.mjs';

const svg = (w, h, inside) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${inside}</svg>`);
const pixels = async (inside, w = 400, h = 400) => {
  const { data, info } = await sharp(await tidy(await sharp(svg(w, h, inside)).png().toBuffer())).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { w: info.width, h: info.height, at: (x, y) => [...data.subarray((Math.floor(y * info.height) * info.width + Math.floor(x * info.width)) * 4).subarray(0, 4)] };
};

test('empty room around a logo is cut off, so that it fills its card like the others', async () => {
  const p = await pixels('<rect x="100" y="150" width="200" height="100" fill="#0a6cff"/>');
  assert.ok(Math.abs(p.w / p.h - 2) < 0.05, `${p.w}x${p.h}`);
});

test('a logo on a white box loses the box, and keeps its colours', async () => {
  const p = await pixels('<rect width="400" height="400" fill="#fff"/><rect x="100" y="150" width="200" height="100" fill="#c00000"/><rect x="180" y="190" width="40" height="20" fill="#fff"/>');
  assert.ok(Math.abs(p.w / p.h - 2) < 0.05, `${p.w}x${p.h}`);
  const [r, g, b, a] = p.at(0.1, 0.5);
  // On white it must look as before.
  const on = [r, g, b].map((v) => Math.round((v * a + 255 * (255 - a)) / 255));
  assert.ok(Math.abs(on[0] - 192) < 12 && on[1] < 12 && on[2] < 12, String(on));
  assert.ok(p.at(0.5, 0.5)[3] < 30, 'white inside shows the card');
});

test('a white logo, which nobody would see on a light card, turns dark; what is coloured in it stays', async () => {
  const p = await pixels('<rect x="0" y="100" width="360" height="200" fill="#fff"/><rect x="380" y="280" width="20" height="20" fill="#ffd400"/>');
  assert.ok(Math.max(...p.at(0.4, 0.5).slice(0, 3)) < 70, String(p.at(0.4, 0.5)));
  const dot = p.at(0.975, 0.95);
  assert.ok(dot[0] > 200 && dot[2] < 90, String(dot));
});

test('white letters on a colour stay white, and a coloured box stays', async () => {
  const p = await pixels('<rect width="400" height="200" fill="#001a4d"/><rect x="150" y="50" width="100" height="100" fill="#fff"/>', 400, 200);
  assert.ok(Math.min(...p.at(0.5, 0.5)) > 235);
  assert.ok(p.at(0.02, 0.05)[3] > 250);
});

test('a logo is saved as large as the largest card shows it, and a small one as it is', async () => {
  const size = async (w, h) => { const m = await sharp(await tidy(await sharp(svg(w, h, `<rect width="${w}" height="${h}" fill="#0a6cff"/>`)).png().toBuffer())).metadata(); return [m.width, m.height]; };
  assert.deepEqual(await size(1600, 800), [320, 160]);
  assert.deepEqual(await size(90, 45), [90, 45]);
});
