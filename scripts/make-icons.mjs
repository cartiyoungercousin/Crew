// makes every size of Crew's app icon from its SVG art.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const sharp = require('sharp');

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 ? resolve(args[i + 1]) : fallback;
};
const srcPath = opt('--src', join(root, 'build', 'icon.svg'));
const defaultSmall = join(root, 'build', 'icon-small.svg');
const smallPath = args.includes('--small')
  ? opt('--small', null)
  : !args.includes('--src') && existsSync(defaultSmall)
    ? defaultSmall
    : null;
const buildDir = opt('--build-dir', join(root, 'build'));
const resourcesDir = opt('--resources-dir', join(root, 'resources', 'icons'));

const ICO_SIZES = [16, 24, 32, 48, 64, 128, 256];
/** Up to this size the simplified drawing is used (when there is one) */
const SMALL_MAX = 24;

const master = readFileSync(srcPath);
const small = smallPath ? readFileSync(smallPath) : null;
async function renderPng(svg, size) {
  return sharp(svg, { density: (72 * size) / 1024 })
    .resize(size, size)
    .png({ compressionLevel: 9 })
    .toBuffer();
}

const artFor = (size) => (small && size <= SMALL_MAX ? small : master);

async function dibFrame(png, size) {
  const { data } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const header = Buffer.alloc(40);
  header.writeUInt32LE(40, 0); // BITMAPINFOHEADER
  header.writeInt32LE(size, 4);
  header.writeInt32LE(size * 2, 8);
  header.writeUInt16LE(1, 12); // planes
  header.writeUInt16LE(32, 14); // bits per pixel
  const maskRow = ((size + 31) >> 5) << 2;
  const pixels = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    const from = (size - 1 - y) * size * 4; // bottom-up
    for (let x = 0; x < size; x++) {
      const s = from + x * 4;
      const d = y * size * 4 + x * 4;
      pixels[d] = data[s + 2]; // B
      pixels[d + 1] = data[s + 1];
      pixels[d + 2] = data[s]; // R
      pixels[d + 3] = data[s + 3]; // A
    }
  }
  const mask = Buffer.alloc(maskRow * size);
  header.writeUInt32LE(pixels.length + mask.length, 20); // biSizeImage
  return Buffer.concat([header, pixels, mask]);
}

async function buildIco(sizes) {
  const frames = [];
  for (const size of sizes) {
    const png = await renderPng(artFor(size), size);
    frames.push({ size, data: size >= 256 ? png : await dibFrame(png, size) });
  }
  const head = Buffer.alloc(6 + 16 * frames.length);
  head.writeUInt16LE(0, 0); // reserved
  head.writeUInt16LE(1, 2); // type: icon
  head.writeUInt16LE(frames.length, 4);
  let offset = head.length;
  frames.forEach((f, i) => {
    const at = 6 + i * 16;
    head[at] = f.size >= 256 ? 0 : f.size; // 0 means 256
    head[at + 1] = f.size >= 256 ? 0 : f.size;
    head.writeUInt16LE(1, at + 4); // planes
    head.writeUInt16LE(32, at + 6); // bits per pixel
    head.writeUInt32LE(f.data.length, at + 8);
    head.writeUInt32LE(offset, at + 12);
    offset += f.data.length;
  });
  return Buffer.concat([head, ...frames.map((f) => f.data)]);
}

function write(path, data) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, data);
  console.log(`wrote ${path} (${data.length} bytes)`);
}

const png1024 = await renderPng(master, 1024);
const png256 = await renderPng(master, 256);
const ico = await buildIco(ICO_SIZES);

write(join(buildDir, 'icon.png'), png1024);
write(join(buildDir, 'icon.ico'), ico);
write(join(resourcesDir, 'icon.ico'), ico);
write(join(resourcesDir, 'icon.png'), png256);
console.log(
  `art: ${srcPath}${small ? ` (small sizes: ${smallPath})` : ''}; ico frames: ${ICO_SIZES.join(', ')}`,
);
