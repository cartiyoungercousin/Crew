// The landing page's hero vignette (the mug at work)

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import sharp from 'sharp';

const root = resolve(import.meta.dirname, '..');
const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? (args[i + 1] ?? fallback) : fallback;
};
const preview = args.includes('--preview');
const stages = opt('stages', 'render,composite,encode,poster').split(',');
const out = resolve(root, opt('out', preview ? 'marketing/hero/preview' : 'marketing/hero'));
const work = resolve(root, opt('work', join(out, 'work')));
const res = opt('res', preview ? '430x320' : '860x640');
const samples = opt('samples', preview ? '24' : '128');
const fps = Number(opt('fps', '30'));
const blender =
  opt('blender') ??
  process.env.BLENDER ??
  [
    'C:\\Program Files\\Blender Foundation\\Blender 4.5\\blender.exe',
    '/Applications/Blender.app/Contents/MacOS/Blender',
  ].find((p) => existsSync(p)) ??
  'blender';

// The page colours (site/css/site.css --bg, light and dark) and the bit rates
const SCHEMES = { light: '#fff9f0', dark: '#1b1612' };
// The floor shadow's colour per scheme
const SHADOW = { light: { rgb: [122, 84, 56], gain: 1.2 }, dark: { rgb: [0, 0, 0], gain: 1.0 } };
const KBPS = { vp9: Number(opt('vp9-kbps', '520')), h264: Number(opt('h264-kbps', '700')) };
const log = (...a) => console.log('[hero]', ...a);

function run(cmd, argv) {
  const r = spawnSync(cmd, argv, { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 });
  const text = `${r.stdout ?? ''}${r.stderr ?? ''}`;
  if (r.status !== 0 || /Traceback|Error:/.test(text)) {
    console.error(text.split('\n').slice(-40).join('\n'));
    throw new Error(`${cmd} failed`);
  }
  return text;
}

const frames = (dir) =>
  existsSync(dir)
    ? readdirSync(dir)
        .filter((f) => /^f_\d+\.png$/.test(f))
        .sort()
    : [];

if (stages.includes('render')) {
  const dir = join(work, 'rgba');
  mkdirSync(dir, { recursive: true });
  log('render', res, `${samples} samples`, `${fps} fps`, '->', dir);
  const t0 = Date.now();
  const blend = preview ? [] : ['--save', join(root, 'tools/blender/hero/hero.blend')];
  run(blender, [
    '-b',
    '--factory-startup',
    '-P',
    join(root, 'tools/blender/hero/hero_scene.py'),
    '--',
    '--frames',
    dir,
    '--res',
    res,
    '--samples',
    samples,
    '--fps',
    String(fps),
    ...blend,
  ]);
  log('rendered', frames(dir).length, 'frames in', Math.round((Date.now() - t0) / 1000), 's');
}

if (stages.includes('composite')) {
  const src = join(work, 'rgba');
  const list = frames(src);
  const { width: W, height: H } = await sharp(join(src, list[0])).metadata();
  // A soft border (12 % of the width, 10 % of the height)
  const ss = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
  const edge = new Float32Array(W * H);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const u = (x + 0.5) / W;
      const v = (y + 0.5) / H;
      edge[y * W + x] = ss(u / 0.12) * ss((1 - u) / 0.12) * ss(v / 0.1) * ss((1 - v) / 0.1);
    }
  const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  for (const [name, bg] of Object.entries(SCHEMES)) {
    const dir = join(work, name);
    mkdirSync(dir, { recursive: true });
    const [br, bgc, bb] = rgb(bg);
    let i = 0;
    const next = async () => {
      while (i < list.length) {
        const f = list[i++];
        // straight-alpha "over" in sRGB, like the browser
        const { data } = await sharp(join(src, f))
          .ensureAlpha()
          .toColourspace('rgb16')
          .raw({ depth: 'ushort' })
          .toBuffer({ resolveWithObject: true });
        const px = new Uint16Array(data.buffer, data.byteOffset, data.length / 2);
        const outBuf = Buffer.alloc(W * H * 3);
        const sh = SHADOW[name];
        for (let p = 0, q = 0; p < W * H; p++, q += 3) {
          let a = px[p * 4 + 3] / 65535;
          let r = px[p * 4] / 257;
          let g = px[p * 4 + 1] / 257;
          let b = px[p * 4 + 2] / 257;
          // The shadow catcher leaves black, partly transparent pixels
          const w = Math.min(1, Math.max(0, (0.97 - a) / 0.97)) * (1 - Math.max(r, g, b) / 255);
          a = Math.min(1, a * (1 + (sh.gain - 1) * w)) * edge[p];
          r += (sh.rgb[0] - r) * w;
          g += (sh.rgb[1] - g) * w;
          b += (sh.rgb[2] - b) * w;
          outBuf[q] = Math.round(r * a + br * (1 - a));
          outBuf[q + 1] = Math.round(g * a + bgc * (1 - a));
          outBuf[q + 2] = Math.round(b * a + bb * (1 - a));
        }
        await sharp(outBuf, { raw: { width: W, height: H, channels: 3 } })
          .png({ compressionLevel: 3 })
          .toFile(join(dir, f));
      }
    };
    await Promise.all(Array.from({ length: 8 }, next));
    log('composited', list.length, 'frames on', name, bg);
  }
}

function faststart(file) {
  const buf = readFileSync(file);
  const boxes = [];
  for (let p = 0; p < buf.length;) {
    let size = buf.readUInt32BE(p);
    const type = buf.toString('latin1', p + 4, p + 8);
    if (size === 1) size = Number(buf.readBigUInt64BE(p + 8));
    if (size === 0) size = buf.length - p;
    boxes.push({ type, start: p, size });
    p += size;
  }
  const moov = boxes.find((b) => b.type === 'moov');
  const mdat = boxes.find((b) => b.type === 'mdat');
  if (!moov || !mdat || moov.start < mdat.start) return false;
  const m = Buffer.from(buf.subarray(moov.start, moov.start + moov.size));
  const shift = moov.size;
  const walk = (s, e) => {
    for (let p = s; p < e;) {
      const size = m.readUInt32BE(p);
      const type = m.toString('latin1', p + 4, p + 8);
      if (['trak', 'mdia', 'minf', 'stbl', 'edts', 'dinf', 'udta'].includes(type))
        walk(p + 8, p + size);
      if (type === 'stco') {
        const n = m.readUInt32BE(p + 12);
        for (let k = 0; k < n; k++)
          m.writeUInt32BE(m.readUInt32BE(p + 16 + 4 * k) + shift, p + 16 + 4 * k);
      }
      if (type === 'co64') {
        const n = m.readUInt32BE(p + 12);
        for (let k = 0; k < n; k++)
          m.writeBigUInt64BE(m.readBigUInt64BE(p + 16 + 8 * k) + BigInt(shift), p + 16 + 8 * k);
      }
      p += size;
    }
  };
  walk(8, m.length);
  const parts = [];
  for (const b of boxes) {
    if (b.type === 'moov') continue;
    if (b === mdat) parts.push(m);
    parts.push(buf.subarray(b.start, b.start + b.size));
  }
  writeFileSync(file, Buffer.concat(parts));
  return true;
}

if (stages.includes('encode')) {
  for (const name of Object.keys(SCHEMES)) {
    for (const [codec, ext] of [
      ['vp9', 'webm'],
      ['h264', 'mp4'],
    ]) {
      const file = join(out, `crew-hero-${name}.${ext}`);
      run(blender, [
        '-b',
        '--factory-startup',
        '-P',
        join(root, 'tools/blender/hero/hero_encode.py'),
        '--',
        '--frames',
        join(work, name),
        '--out',
        file,
        '--codec',
        codec,
        '--kbps',
        String(KBPS[codec]),
        '--fps',
        String(fps),
      ]);
      if (ext === 'mp4') faststart(file);
      log('encoded', file, `${Math.round(statSync(file).size / 1024)} KB`);
    }
  }
}

if (stages.includes('poster') && !preview) {
  for (const name of Object.keys(SCHEMES)) {
    const first = join(work, name, frames(join(work, name))[0]);
    const file = join(root, 'site/img', `hero-mug-${name}.webp`);
    await sharp(first).webp({ quality: 84, effort: 6, smartSubsample: true }).toFile(file);
    log('poster', file, `${Math.round(statSync(file).size / 1024)} KB`);
  }
}
