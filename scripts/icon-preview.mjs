import { mkdirSync, readFileSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const sharp = require('sharp');

const args = process.argv.slice(2);
let out = 'concepts.png';
let title = 'Crew app icon concepts';
let transparent = false;
const files = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--out') out = args[++i];
  else if (args[i] === '--title') title = args[++i];
  else if (args[i] === '--transparent') transparent = true;
  else files.push(args[i]);
}
if (files.length === 0) {
  console.error('usage: node scripts/icon-preview.mjs --out sheet.png [--title text] [--transparent] a.svg b.svg ...');
  process.exit(1);
}

const FONT = "font-family=\"Segoe UI, Arial, sans-serif\"";
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');

const concepts = files.map((f) => {
  const [main, smallFile] = f.split('+');
  const svg = readFileSync(resolve(main));
  const small = smallFile ? readFileSync(resolve(smallFile)) : null;
  const t = /<title>([^<]*)<\/title>/.exec(svg.toString('utf8'));
  return {
    file: f,
    svg,
    small,
    label: t ? t[1].replace(/^Crew (app )?icon( concept \d+[a-z]?)?:?\s*/i, '') : basename(main, '.svg'),
  };
});

/** Up to this size the small drawing is used (the same as SMALL_MAX in make-icons.mjs) */
const SMALL_MAX = 24;
const sizeCache = new Map();
async function render(c, size, nearest = false) {
  const key = `${c.file}:${size}:${nearest}`;
  if (!sizeCache.has(key)) {
    // rasterise straight at the size wanted (density 72 x size / 1024): the same as make-icons.mjs
    // does for the .ico
    const art = c.small && size <= SMALL_MAX ? c.small : c.svg;
    sizeCache.set(
      key,
      await sharp(art, { density: (72 * size) / 1024 })
        .resize(size, size, { kernel: nearest ? 'nearest' : 'lanczos3' })
        .png()
        .toBuffer(),
    );
  }
  return sizeCache.get(key);
}

const COL_W = 500;
const GAP = 24;
const PAD = 40;
const n = concepts.length;
const W = PAD * 2 + n * COL_W + (n - 1) * GAP;

const LIGHT = { bg: '#f3f3f3', ink: '#3a3a3a', sub: '#777777' };
const DARK = { bg: '#202020', ink: '#eeeeee', sub: '#9a9a9a' };

const shapes = [];
const items = [];
const add = (s) => shapes.push(s);
const textEl = (x, y, s, { size = 14, fill = '#333', weight = 400, anchor = 'start', halo = false } = {}) =>
  `<text x="${x}" y="${y}" ${FONT} font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}"${halo ? ' stroke="#000000" stroke-opacity=".55" stroke-width="3" paint-order="stroke"' : ''}>${esc(s)}</text>`;
const text = (x, y, s, o) => add(textEl(x, y, s, o));
const overlay = []; // text drawn last, on top of a picture panel

let y = PAD;
text(PAD, y + 22, title, { size: 26, fill: '#222', weight: 600 });
y += 56;

const BIG = 360;
if (transparent) {
  add(`<defs><pattern id="check" width="40" height="40" patternUnits="userSpaceOnUse"><rect width="40" height="40" fill="#f2f2f2"/><rect width="20" height="20" fill="#d6d6d6"/><rect x="20" y="20" width="20" height="20" fill="#d6d6d6"/></pattern></defs>`);
  add(`<rect x="${PAD}" y="${y}" width="${W - PAD * 2}" height="${BIG + 64}" rx="14" fill="url(#check)"/>`);
} else {
  add(`<rect x="${PAD}" y="${y}" width="${W - PAD * 2}" height="${BIG + 64}" rx="14" fill="#d9d4cc"/>`);
}
for (let i = 0; i < n; i++) {
  const x = PAD + i * (COL_W + GAP);
  items.push({ input: await render(concepts[i], BIG), left: x + (COL_W - BIG) / 2, top: y + 14 });
  text(x + COL_W / 2, y + BIG + 44, `${i + 1}  ${concepts[i].label}`, { size: 17, fill: '#2b2b2b', weight: 600, anchor: 'middle' });
}
y += BIG + 64 + 20;

async function wallpaper(w, h) {
  const rnd = (() => {
    let a = 7;
    return () => (a = (a * 1664525 + 1013904223) >>> 0) / 4294967296;
  })();
  const colors = ['#ffd27a', '#ff8a5c', '#7ad1c6', '#c58bff', '#ffffff', '#4a7bd8'];
  const dots = Array.from({ length: 46 }, () => {
    return `<circle cx="${(rnd() * w).toFixed(0)}" cy="${(rnd() * h * 0.8).toFixed(0)}" r="${(10 + rnd() * 46).toFixed(0)}" fill="${colors[Math.floor(rnd() * colors.length)]}" opacity="${(0.1 + rnd() * 0.22).toFixed(2)}"/>`;
  }).join('');
  const ridge = (base, amp, color, seed) => {
    let d = `M0 ${h} L0 ${base}`;
    for (let step = 0; step <= w + 36; step += 36) {
      const x = Math.min(step, w); // the last point lands on the right edge
      d += ` L${x} ${(base - amp * (0.5 + 0.5 * Math.sin(x * 0.011 + seed) * Math.cos(x * 0.0043 + seed * 2)) - rnd() * 16).toFixed(0)}`;
    }
    return `<path d="${d} L${w} ${h} Z" fill="${color}"/>`;
  };
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">
    <defs>
      <clipPath id="c"><rect width="${w}" height="${h}" rx="14"/></clipPath>
      <linearGradient id="sky" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1d4e89"/><stop offset=".38" stop-color="#7a3f9d"/><stop offset=".68" stop-color="#e0527a"/><stop offset="1" stop-color="#f6a04d"/></linearGradient>
      <radialGradient id="sun" cx=".8" cy=".28" r=".3"><stop offset="0" stop-color="#fff3b0" stop-opacity=".95"/><stop offset="1" stop-color="#fff3b0" stop-opacity="0"/></radialGradient>
      <filter id="noise" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency=".02 .06" numOctaves="4" seed="5"/><feColorMatrix type="matrix" values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  1.8 0 0 0 -.7"/></filter>
    </defs>
    <g clip-path="url(#c)">
      <rect width="${w}" height="${h}" fill="url(#sky)"/><rect width="${w}" height="${h}" fill="url(#sun)"/>
      ${dots}
      ${ridge(h * 0.62, 120, '#3b2f6b', 1)}${ridge(h * 0.74, 90, '#25465a', 3)}${ridge(h * 0.86, 70, '#16322f', 5)}
      <rect width="${w}" height="${h}" filter="url(#noise)" opacity=".5"/>
    </g></svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

async function sizesPanel(theme, name) {
  const h = 256 + 78 + 86;
  const text = theme.wallpaper
    ? (x, yy, str, o) => overlay.push(textEl(x, yy, str, { ...o, halo: true }))
    : (x, yy, str, o) => add(textEl(x, yy, str, o));
  if (theme.wallpaper) items.push({ input: await wallpaper(W - PAD * 2, h), left: PAD, top: y });
  else add(`<rect x="${PAD}" y="${y}" width="${W - PAD * 2}" height="${h}" rx="14" fill="${theme.bg}"/>`);
  for (let i = 0; i < n; i++) {
    const x = PAD + i * (COL_W + GAP);
    let cx = x + 18;
    for (const s of [256, 64, 32, 16]) {
      items.push({ input: await render(concepts[i], s), left: cx, top: y + 16 + (256 - s) });
      text(cx + s / 2, y + 256 + 36, String(s), { size: 12, fill: theme.sub, anchor: 'middle' });
      cx += s + 22;
    }
    // the real 32 and 16 px renders blown up (3x and 6x, nearest-neighbour), to judge the pixels
    items.push({ input: await magnified(concepts[i], 32, 3), left: x + 18, top: y + 256 + 54 });
    text(x + 18 + 48, y + 256 + 164, '32 at 3x', { size: 11, fill: theme.sub, anchor: 'middle' });
    items.push({ input: await magnified(concepts[i], 16, 6), left: x + 18 + 120, top: y + 256 + 54 });
    text(x + 18 + 120 + 48, y + 256 + 164, '16 at 6x', { size: 11, fill: theme.sub, anchor: 'middle' });
  }
  text(PAD + 14, y + 14, name, { size: 11, fill: theme.sub });
  y += h + 20;
}
async function magnified(c, small, factor) {
  return sharp(await render(c, small))
    .resize(small * factor, small * factor, { kernel: 'nearest' })
    .png()
    .toBuffer();
}
if (transparent) {
  await sizesPanel({ bg: '#ffffff', sub: '#777777' }, 'white background');
  await sizesPanel({ bg: '#eceef2', sub: '#777777' }, 'light grey (the Windows light taskbar, Explorer)');
  await sizesPanel({ bg: '#202020', sub: '#9a9a9a' }, 'dark (the Windows dark taskbar)');
  await sizesPanel({ bg: '#808080', sub: '#f0f0f0' }, 'mid grey');
  await sizesPanel({ wallpaper: true, sub: '#ffffff' }, 'a busy, wallpaper-like background');
} else {
  await sizesPanel(LIGHT, 'light background');
  await sizesPanel(DARK, 'dark background');
}

function neighbours(theme, scale) {
  // plain, brand-free stand-ins for other taskbar buttons
  const s = 24 * scale;
  const tone = theme === 'dark' ? ['#5b6b7a', '#6e6e6e', '#7a6a5b'] : ['#8a9aa8', '#9a9a9a', '#a89a8a'];
  return tone.map((c, k) => (x, y0) => {
    const r = s * 0.18;
    if (k === 0) return `<circle cx="${x + s / 2}" cy="${y0 + s / 2}" r="${s / 2}" fill="${c}" opacity=".85"/>`;
    if (k === 1) return `<rect x="${x + 1}" y="${y0 + 1}" width="${s - 2}" height="${s - 2}" rx="${r}" fill="none" stroke="${c}" stroke-width="${2 * scale}"/>`;
    return `<rect x="${x}" y="${y0 + s * 0.12}" width="${s}" height="${s * 0.76}" rx="${r}" fill="${c}" opacity=".85"/>`;
  });
}

async function taskbar(themeName, scale) {
  const dark = themeName === 'dark';
  const barH = 48 * scale;
  const iconPx = Math.round(24 * scale);
  const slot = 44 * scale;
  const stripW = W - PAD * 2;
  const outer = barH + 62;
  add(`<rect x="${PAD}" y="${y}" width="${stripW}" height="${outer}" rx="14" fill="${dark ? '#161616' : '#e9e9ee'}"/>`);
  text(PAD + 14, y + 20, `taskbar, ${dark ? 'dark' : 'light'} theme, ${Math.round(scale * 100)}% scale (icons ${iconPx} px)`, { size: 12, fill: dark ? '#9a9a9a' : '#666' });
  const by = y + 30;
  add(`<rect x="${PAD + 14}" y="${by}" width="${stripW - 28}" height="${barH}" rx="${6 * scale}" fill="${dark ? '#262626' : '#f3f3f3'}" stroke="${dark ? '#333' : '#dcdce0'}" stroke-width="1"/>`);
  const nb = neighbours(themeName, scale);
  const seq = [nb[0], nb[1], ...concepts.map((_, i) => i), nb[2]];
  let x = PAD + 14 + (stripW - 28) / 2 - (seq.length * slot) / 2;
  for (const entry of seq) {
    const iy = by + (barH - iconPx) / 2 - 2 * scale;
    if (typeof entry === 'function') add(entry(x + (slot - iconPx) / 2, iy));
    else {
      // the active button gets the little pill under it, like the real taskbar
      add(`<rect x="${x + 2}" y="${by + 2}" width="${slot - 4}" height="${barH - 4}" rx="${5 * scale}" fill="${dark ? '#ffffff' : '#000000'}" opacity="${dark ? 0.06 : 0.05}"/>`);
      items.push({ input: await render(concepts[entry], iconPx), left: Math.round(x + (slot - iconPx) / 2), top: Math.round(iy) });
      add(`<rect x="${x + slot / 2 - 8 * scale}" y="${by + barH - 5 * scale}" width="${16 * scale}" height="${3 * scale}" rx="${1.5 * scale}" fill="${dark ? '#60cdff' : '#005fb8'}"/>`);
      text(x + slot / 2, by + barH + 18, String(entry + 1), { size: 12, fill: dark ? '#cfcfcf' : '#555', anchor: 'middle' });
    }
    x += slot;
  }
  y += outer + 14;
}
for (const t of ['dark', 'light']) for (const sc of [1, 1.5]) await taskbar(t, sc);

const H = y + PAD - 14;
const base = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><rect width="${W}" height="${H}" fill="#fbf7f1"/>${shapes.join('')}</svg>`;
const baseBuf = await sharp(Buffer.from(base)).png().toBuffer();
mkdirSync(dirname(resolve(out)), { recursive: true });
if (overlay.length > 0) {
  const top = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">${overlay.join('')}</svg>`)).png().toBuffer();
  items.push({ input: top, left: 0, top: 0 });
}
await sharp(baseBuf).composite(items).png({ compressionLevel: 9 }).toFile(resolve(out));
console.log(`wrote ${out} (${W}x${H}, ${concepts.length} concepts)`);
