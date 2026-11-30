import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const sharp = require('sharp');
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** Must equal appx.backgroundColor in electron-builder.yml (a test checks it) */
export const PLATE = '#F6E7D0';

const master = readFileSync(join(root, 'build', 'icon.svg'));
const small = readFileSync(join(root, 'build', 'icon-small.svg'));
const SMALL_MAX = 24;

async function mug(size) {
  const art = size <= SMALL_MAX ? small : master;
  return sharp(art, { density: (72 * size) / 1024 })
    .resize(size, size)
    .png()
    .toBuffer();
}

async function canvas(w, h, fill, plate) {
  const side = Math.max(8, Math.round(Math.min(w, h) * fill));
  const art = await mug(side);
  return sharp({
    create: {
      width: w,
      height: h,
      channels: 4,
      background: plate ?? { r: 0, g: 0, b: 0, alpha: 0 },
    },
  })
    .composite([{ input: art, left: Math.round((w - side) / 2), top: Math.round((h - side) / 2) }])
    .png({ compressionLevel: 9 })
    .toBuffer();
}

const SCALES = [100, 125, 150, 200, 400];
const scaled = (n, scale) => Math.round((n * scale) / 100);

const TILES = [
  ['StoreLogo', 50, 50, 1.0],
  ['Square44x44Logo', 44, 44, 1.0],
  ['Square150x150Logo', 150, 150, 0.78],
  ['Wide310x150Logo', 310, 150, 0.78],
  ['SmallTile', 71, 71, 0.9],
  ['LargeTile', 310, 310, 0.72],
  ['SplashScreen', 620, 300, 0.62],
];
const TARGET_SIZES = [16, 24, 32, 48, 256];

const files = new Map();
for (const [name, w, h, fill] of TILES) {
  files.set(`${name}.png`, await canvas(w, h, fill, null));
  for (const scale of SCALES) {
    files.set(
      `${name}.scale-${scale}.png`,
      await canvas(scaled(w, scale), scaled(h, scale), fill, null),
    );
  }
}
for (const size of TARGET_SIZES) {
  const png = await canvas(size, size, 1.0, null);
  files.set(`Square44x44Logo.targetsize-${size}.png`, png);
  files.set(`Square44x44Logo.targetsize-${size}_altform-unplated.png`, png);
  files.set(`Square44x44Logo.targetsize-${size}_altform-lightunplated.png`, png);
}

const outDir = join(root, 'build', 'appx');
mkdirSync(outDir, { recursive: true });
for (const [name, data] of files) writeFileSync(join(outDir, name), data);
console.log(`wrote ${files.size} pictures to ${outDir}`);

const artDir = join(root, 'docs', 'store', 'art');
mkdirSync(artDir, { recursive: true });
const art = [
  ['box-art-1080x1080.png', 1080, 1080, 0.8],
  ['poster-720x1080.png', 720, 1080, 0.86],
  ['app-tile-icon-300x300.png', 300, 300, 0.84],
];
for (const [name, w, h, fill] of art) {
  writeFileSync(join(artDir, name), await canvas(w, h, fill, PLATE));
}
console.log(`wrote ${art.length} listing pictures to ${artDir}`);
