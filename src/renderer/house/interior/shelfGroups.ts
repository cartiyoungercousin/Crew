// The things that stand on the shelves of the house (shelfFill.ts decides which and where)

import {
  BoxGeometry,
  CylinderGeometry,
  IcosahedronGeometry,
  SphereGeometry,
  TorusGeometry,
  type BufferGeometry,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { at, type Parts } from './pieces';

type Rng = () => number;

export interface ShelfSlot {
  p: Parts;
  x: number;
  y: number;
  // The front of the board and how deep it is.
  front: number;
  deep: number;
  /** How tall it may stand */
  clear: number;
  r: Rng;
  // the colours of this case's books.
  books: readonly string[];
}

/** A group of things: how wide it is (from, to), how tall it stands, and how it is drawn */
export interface ShelfGroup {
  w: readonly [number, number];
  h: number;
  once?: boolean;
  draw: (s: ShelfSlot, w: number) => void;
}

const one = <T>(list: readonly T[], r: Rng): T => list[Math.floor(r() * list.length)] as T;

function rbox(w: number, h: number, d: number, r: number): BufferGeometry {
  return new RoundedBoxGeometry(w, h, d, 1, Math.min(r, w / 2, h / 2, d / 2) * 0.999);
}

export const BOOK_SETS: readonly (readonly string[])[] = [
  ['#C8553D', '#E8B04B', '#F2DC9B', '#7A3B2E'],
  ['#3E5C76', '#94B0DA', '#F2E8CF', '#C9A15B'],
  ['#4F7F7A', '#9BB06B', '#F2DC9B', '#D98E73'],
  ['#6D597A', '#B5838D', '#FFF1D6', '#3E5C76'],
  ['#A26769', '#E9C46A', '#4F7F7A', '#F2E8CF'],
];
export const LEATHER: readonly (readonly string[])[] = [
  ['#5B2A2A', '#7A3B2E', '#4A3B32', '#2F4A3A'],
  ['#3E2C22', '#6B4A2F', '#2F3E55', '#7A3B2E'],
];
const FOLDERS = ['#3E5C76', '#4F7F7A', '#C8553D', '#E8B04B', '#5B5550', '#F2E8CF'];
const CARD = ['#C99A6B', '#D9B48A', '#B98A5C'];
const PAINTED = ['#F2E8CF', '#94B0DA', '#D98E73', '#8FB89A', '#A26769'];
const SOFT = ['#E9C46A', '#E76F51', '#2A9D8F', '#8AB17D', '#94B0DA', '#F28B82', '#F2E8CF'];
const CERAMIC = ['#FFF1D6', '#4F7F7A', '#D98E73', '#3E5C76', '#F7F4EE'];
const GLASS = ['#2F4A2A', '#3B1F2B', '#5B2A2A', '#4A5B2A'];
const GREENS = ['#5E9C63', '#78B36E', '#4B8A5B'];
const BRASS = '#C9A15B';
const DARK = '#2F2A28';
const CREAM = '#FFF9EE';

function bookRow(s: ShelfSlot, w: number): void {
  const { p, r } = s;
  const end = s.x + w;
  let x = s.x;
  const tall = Math.min(s.clear - 0.03, 0.3);
  const lean = w > 0.18 && r() < 0.45;
  while (x < end - 0.016) {
    const t = Math.min(0.022 + r() * 0.026, end - x);
    const h = tall * (0.7 + r() * 0.3);
    const d = Math.min(s.deep - 0.03, 0.16 + r() * 0.06);
    const c = one(s.books, r);
    const z = s.front - 0.015 - d / 2;
    if (lean && x + 0.085 >= end) {
      // it leans to the left, its foot out at the end of the row
      const a = 0.17;
      const thin = 0.024;
      const lh = Math.min(h, (end - x - thin) / Math.sin(a));
      if (lh > 0.12) {
        const cy = s.y + (Math.cos(a) * lh + Math.sin(a) * thin) / 2;
        const cx = x + (Math.sin(a) * lh + Math.cos(a) * thin) / 2;
        p.add(at(new BoxGeometry(thin, lh, d), cx, cy, z, 0, 0, a), c);
      }
      break;
    }
    p.box(t, h, d, x + t / 2, s.y, z, c);
    if (r() < 0.35 && t > 0.025)
      p.box(t, 0.012, 0.003, x + t / 2, s.y + h * 0.72, s.front - 0.0145, '#F2DC9B');
    x += t + 0.002;
  }
}

/** A few books lying on each other, sometimes with a small plant on top */
function bookStack(s: ShelfSlot, w: number): void {
  const { p, r } = s;
  const n = 2 + Math.floor(r() * 3);
  let y = s.y;
  const cx = s.x + w / 2;
  for (let i = 0; i < n; i++) {
    const t = 0.024 + r() * 0.018;
    const bw = (w - 0.035) * (1 - i * 0.06);
    const bd = Math.min(s.deep - 0.05, 0.19) * (1 - i * 0.05);
    p.box(bw, t, bd, cx, y, s.front - 0.03 - bd / 2, one(s.books, r), 'solid', (r() - 0.5) * 0.12);
    y += t;
  }
  if (y + 0.12 < s.y + s.clear && r() < 0.5) {
    const z = s.front - 0.12;
    p.cyl(0.03, 0.024, 0.045, cx, y, z, one(CERAMIC, r), 'solid', 12);
    p.add(at(new IcosahedronGeometry(0.034, 1), cx, y + 0.06, z, 0, 0, 0, [1, 0.8, 1]), '#78B36E');
  }
}

/** Office binders: broad spines with a paper label and a finger hole */
function binders(s: ShelfSlot, w: number): void {
  const n = Math.max(1, Math.floor(w / 0.064));
  const c0 = Math.floor(s.r() * FOLDERS.length);
  const h = Math.min(0.31, s.clear - 0.04);
  const d = Math.min(0.24, s.deep - 0.03);
  for (let i = 0; i < n; i++) {
    const x = s.x + 0.032 + i * 0.064;
    // (three of a colour stand together)
    const c = FOLDERS[(c0 + Math.floor(i / 3)) % FOLDERS.length] as string;
    s.p.add(at(rbox(0.058, h, d, 0.006), x, s.y + h / 2, s.front - 0.015 - d / 2), c);
    s.p.box(0.036, h * 0.34, 0.003, x, s.y + h * 0.5, s.front - 0.0145, CREAM);
    s.p.add(
      at(new CylinderGeometry(0.011, 0.011, 0.004, 10), x, s.y + 0.05, s.front - 0.014, 1.5708),
      DARK,
    );
  }
}

function lidBox(colors: readonly string[]): (s: ShelfSlot, w: number) => void {
  return (s, w) => {
    const { p, r } = s;
    const c = one(colors, r);
    const h = Math.min(0.13 + r() * 0.09, s.clear - 0.07);
    const d = Math.min(0.25, s.deep - 0.05);
    const cx = s.x + w / 2;
    const z = s.front - 0.025 - d / 2;
    p.add(at(rbox(w - 0.03, h, d, 0.008), cx, s.y + h / 2, z), c);
    p.add(at(rbox(w - 0.014, 0.045, d + 0.014, 0.008), cx, s.y + h, z), one(colors, r));
    p.box(Math.min(0.09, w * 0.45), 0.045, 0.004, cx, s.y + h * 0.35, z + d / 2 + 0.001, CREAM);
  };
}

// Letter trays, one over the other, with paper in them.
function trays(s: ShelfSlot, w: number): void {
  const d = Math.min(0.26, s.deep - 0.03);
  const z = s.front - 0.02 - d / 2;
  const cx = s.x + w / 2;
  for (let i = 0; i < 2; i++) {
    const y = s.y + i * 0.085;
    s.p.box(w - 0.02, 0.008, d, cx, y, z, DARK);
    for (const e of [-1, 1]) s.p.box(0.008, 0.08, d, cx + e * (w / 2 - 0.014), y, z, DARK);
    s.p.box(w - 0.05, 0.012 + i * 0.012, d - 0.04, cx, y + 0.008, z, '#FFFFFF');
  }
}

// A potted plant, round or trailing over the board's edge.
function plant(s: ShelfSlot, w: number): void {
  const { p, r } = s;
  const cx = s.x + w / 2;
  const z = s.front - 0.12;
  const pot = one(CERAMIC, r);
  p.cyl(0.055, 0.042, 0.085, cx, s.y, z, pot, 'solid', 14);
  p.cyl(0.058, 0.058, 0.014, cx, s.y + 0.075, z, pot, 'solid', 14);
  const top = Math.min(s.clear - 0.04, 0.25);
  const n = 10;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + r() * 0.5;
    const up = i % 2 ? 0.45 : 0.85;
    const out = i % 2 ? 0.045 : 0.018;
    const y = s.y + 0.09 + (top - 0.12) * up;
    p.add(
      at(
        new SphereGeometry(0.034, 7, 5),
        cx + Math.cos(a) * out,
        y,
        z + Math.sin(a) * out,
        Math.sin(a) * 0.6,
        0,
        -Math.cos(a) * 0.6,
        [0.6, 1.15, 0.6],
      ),
      GREENS[i % 3] as string,
    );
  }
  if (r() < 0.5)
    for (let i = 0; i < 5; i++)
      p.add(
        at(
          new SphereGeometry(0.017, 6, 5),
          cx - 0.042 + i * 0.021,
          s.y + 0.08 - (i % 2) * 0.028,
          z + 0.064,
          0,
          0,
          0,
          [0.9, 1.2, 0.5],
        ),
        GREENS[(i + 1) % 3] as string,
      );
}

function photo(s: ShelfSlot, w: number): void {
  const { p, r } = s;
  const h = Math.min(0.23, s.clear - 0.06);
  const fw = Math.min(w - 0.02, 0.18);
  const cx = s.x + w / 2;
  const z = s.front - 0.13;
  const tilt = -0.14;
  const y = s.y + h / 2 + 0.002;
  // A panel on the frame's own face: `up` along it, `lift` off it.
  const panel = (pw: number, ph: number, up: number, lift: number, color: string): void =>
    p.add(
      at(
        new BoxGeometry(pw, ph, 0.004),
        cx,
        y + Math.cos(tilt) * up - Math.sin(tilt) * lift,
        z + Math.sin(tilt) * up + Math.cos(tilt) * lift,
        tilt,
      ),
      color,
    );
  p.add(at(rbox(fw, h, 0.016, 0.005), cx, y, z, tilt), one([BRASS, '#5E3F2C', CREAM, DARK], r));
  panel(fw - 0.03, h - 0.03, 0, 0.0075, '#F4ECE0');
  // a small landscape: the sky, a hill, a nearer hill
  const pw = fw - 0.06;
  const ph = h - 0.06;
  panel(pw, ph, 0, 0.0085, one(['#94B0DA', '#F2C9A0', '#9FCBDD'], r));
  panel(pw, ph * 0.45, -ph * 0.275, 0.0095, one(['#78B36E', '#4F7F7A', '#C8803E'], r));
  panel(pw * 0.55, ph * 0.25, -ph * 0.375, 0.0105, one(['#5E9C63', '#3E5C76', '#A2522E'], r));
}

function vase(s: ShelfSlot, w: number): void {
  const { p, r } = s;
  const cx = s.x + w / 2;
  const z = s.front - 0.12;
  const c = one(CERAMIC, r);
  p.add(at(new SphereGeometry(0.055, 14, 10), cx, s.y + 0.058, z), c);
  p.cyl(0.024, 0.032, 0.09, cx, s.y + 0.1, z, c, 'solid', 14);
  p.cyl(0.034, 0.026, 0.014, cx, s.y + 0.186, z, c, 'solid', 14);
  p.cyl(0.0557, 0.0557, 0.01, cx, s.y + 0.053, z, BRASS, 'solid', 14);
}

function globe(s: ShelfSlot, w: number): void {
  const cx = s.x + w / 2;
  const z = s.front - 0.12;
  const R = 0.074;
  const y = s.y + 0.055 + R;
  s.p.cyl(0.045, 0.055, 0.018, cx, s.y, z, '#5E3F2C', 'solid', 14);
  s.p.cyl(0.007, 0.007, 0.05, cx, s.y + 0.015, z, BRASS, 'solid', 8);
  s.p.add(at(new SphereGeometry(R, 16, 12), cx, y, z), '#7FB0C8');
  // (land: flat lumps on the sphere, turned to face out)
  for (const [turn, up, k] of [
    [0.35, 0.35, 0.5],
    [-0.55, -0.05, 0.42],
    [0.25, -0.55, 0.36],
    [2.4, 0.2, 0.5],
  ] as const) {
    const out = Math.cos(up) * R * 0.8;
    s.p.add(
      at(
        new SphereGeometry(R * k, 8, 6),
        cx + Math.sin(turn) * out,
        y + Math.sin(up) * R * 0.8,
        z + Math.cos(turn) * out,
      ),
      '#8DB66E',
    );
  }
  s.p.add(at(new TorusGeometry(R + 0.007, 0.004, 6, 22), cx, y, z, 0, 0.3), BRASS);
}

function deskClock(s: ShelfSlot, w: number): void {
  const cx = s.x + w / 2;
  const z = s.front - 0.1;
  s.p.add(at(rbox(0.13, 0.14, 0.06, 0.025), cx, s.y + 0.07, z), '#8A5A3C');
  s.p.add(
    at(new CylinderGeometry(0.048, 0.048, 0.006, 18), cx, s.y + 0.075, z + 0.032, 1.5708),
    '#FFF6E6',
  );
  s.p.box(0.005, 0.032, 0.003, cx, s.y + 0.075, z + 0.036, DARK);
  s.p.box(0.026, 0.005, 0.003, cx + 0.012, s.y + 0.073, z + 0.036, DARK);
}

function tins(s: ShelfSlot, w: number): void {
  const { p, r } = s;
  const n = Math.max(1, Math.floor(w / 0.135));
  const z = s.front - 0.09;
  for (let i = 0; i < n; i++) {
    const x = s.x + 0.066 + i * 0.135;
    const high = s.clear > 0.32 && r() < 0.45 ? 2 : 1;
    for (let k = 0; k < high; k++) {
      const y = s.y + k * 0.142;
      p.cyl(0.058, 0.058, 0.13, x, y, z, '#D8D2C8', 'solid', 16);
      p.cyl(0.0592, 0.0592, 0.07, x, y + 0.025, z, one(SOFT, r), 'solid', 16);
      p.cyl(0.061, 0.061, 0.01, x, y + 0.13, z, '#B9B3A8', 'solid', 16);
    }
  }
}

function bins(s: ShelfSlot, w: number): void {
  const { p, r } = s;
  const n = Math.max(1, Math.floor(w / 0.13));
  const colors = ['#C8553D', '#3E7CB1', '#E8B04B'];
  const c0 = Math.floor(r() * 3);
  const high = s.clear > 0.27 ? 2 : 1;
  const z = s.front - 0.11;
  for (let k = 0; k < high; k++)
    for (let i = 0; i < n; i++) {
      const x = s.x + 0.065 + i * 0.13;
      const y = s.y + k * 0.125;
      const c = colors[(c0 + k) % 3] as string;
      p.box(0.118, 0.1, 0.012, x, y, z - 0.085, c);
      p.box(0.118, 0.01, 0.18, x, y, z, c);
      for (const e of [-1, 1]) p.box(0.008, 0.095, 0.17, x + e * 0.055, y, z, c);
      p.box(0.118, 0.055, 0.01, x, y, z + 0.085, c);
      p.box(0.05, 0.022, 0.003, x, y + 0.018, z + 0.0915, CREAM);
      p.box(0.1, 0.045 + r() * 0.03, 0.15, x, y + 0.01, z, one(['#8E8579', '#5B5550', BRASS], r));
    }
}

/** A steel toolbox with a handle */
function toolbox(s: ShelfSlot, w: number): void {
  const c = one(['#C8553D', '#3E7CB1', '#4F7F7A'], s.r);
  const cx = s.x + w / 2;
  const z = s.front - 0.13;
  const bw = w - 0.02;
  s.p.add(at(rbox(bw, 0.13, 0.19, 0.012), cx, s.y + 0.065, z), c);
  s.p.add(at(rbox(bw + 0.006, 0.05, 0.196, 0.016), cx, s.y + 0.15, z), c);
  for (const e of [-1, 1])
    s.p.box(0.03, 0.045, 0.008, cx + e * bw * 0.3, s.y + 0.105, z + 0.098, '#D8D2C8');
  const grip = new TorusGeometry(0.05, 0.009, 6, 14, Math.PI);
  s.p.add(at(grip, cx, s.y + 0.172, z, 0, 0, 0, [1.3, 0.7, 1]), DARK);
}

/** Screw-top jars: nails and buttons in a workshop, pulses and pasta in a kitchen */
function jars(s: ShelfSlot, w: number): void {
  const n = Math.max(1, Math.floor(w / 0.095));
  for (let i = 0; i < n; i++) {
    const x = s.x + 0.047 + i * 0.095;
    const z = s.front - 0.08 - (i % 2) * 0.02;
    const h = Math.min(0.1 + s.r() * 0.07, s.clear - 0.05);
    const full = h * (0.4 + s.r() * 0.35);
    const what = one(['#C8803E', '#E9C46A', '#8E8579', '#A2522E', '#9BB06B'], s.r);
    s.p.cyl(0.04, 0.04, h, x, s.y, z, '#DCE9EA', 'solid', 14);
    s.p.cyl(0.0408, 0.0408, full, x, s.y + 0.006, z, what, 'solid', 14);
    s.p.cyl(0.042, 0.042, 0.018, x, s.y + h, z, one([BRASS, DARK, '#C8553D'], s.r), 'solid', 14);
  }
}

/** Bottles standing in a row, two deep */
function bottles(s: ShelfSlot, w: number): void {
  const n = Math.max(1, Math.floor(w / 0.088));
  const h = Math.min(0.29, s.clear - 0.04);
  const c0 = one(GLASS, s.r);
  for (let i = 0; i < n; i++)
    for (const row of [0, 1]) {
      if (row === 1 && s.r() < 0.3) continue;
      const x = s.x + 0.044 + i * 0.088;
      const z = s.front - 0.06 - row * 0.1;
      const c = s.r() < 0.75 ? c0 : one(GLASS, s.r);
      s.p.cyl(0.036, 0.036, h * 0.62, x, s.y, z, c, 'solid', 12);
      s.p.cyl(0.013, 0.036, h * 0.12, x, s.y + h * 0.62, z, c, 'solid', 12);
      s.p.cyl(0.013, 0.013, h * 0.26, x, s.y + h * 0.74, z, c, 'solid', 8);
      s.p.cyl(0.0145, 0.0145, h * 0.12, x, s.y + h * 0.88, z, BRASS, 'solid', 8);
      if (row === 0)
        s.p.cyl(0.0368, 0.0368, h * 0.24, x, s.y + h * 0.18, z, '#F2E8CF', 'solid', 12);
    }
}

function bottlePile(s: ShelfSlot, w: number): void {
  const n = Math.max(2, Math.floor(w / 0.08));
  const len = Math.min(s.deep - 0.02, 0.3);
  for (let k = 0; k < 3 && n - k > 0; k++)
    for (let i = 0; i < n - k; i++) {
      const y = s.y + 0.039 + k * 0.066;
      const x = s.x + 0.04 + (i + k / 2) * 0.078;
      const z = s.front - len / 2;
      const c = one(GLASS, s.r);
      const lie = (r1: number, r2: number, l: number, dz: number, color: string): void =>
        s.p.add(at(new CylinderGeometry(r1, r2, l, 12), x, y, z + dz, Math.PI / 2), color);
      lie(0.037, 0.037, len * 0.66, -len * 0.15, c);
      lie(0.013, 0.036, len * 0.14, len * 0.25, c);
      lie(0.0145, 0.0145, len * 0.17, len * 0.4, one([BRASS, '#C8553D', DARK], s.r));
    }
}

function crate(s: ShelfSlot, w: number): void {
  const cx = s.x + w / 2;
  const cw = w - 0.02;
  const d = Math.min(0.24, s.deep - 0.05);
  const z = s.front - 0.02 - d / 2;
  s.p.box(cw - 0.012, 0.11, d - 0.012, cx, s.y, z, '#6B4630');
  for (let k = 0; k < 3; k++)
    for (const e of [-1, 1]) {
      const y = s.y + 0.004 + k * 0.05;
      s.p.box(cw, 0.042, 0.01, cx, y, z + (e * (d - 0.01)) / 2, '#B07A4F');
      s.p.box(0.01, 0.042, d, cx + (e * (cw - 0.01)) / 2, y, z, '#B07A4F');
    }
  s.p.box(cw - 0.022, 0.024, d - 0.022, cx, s.y + 0.11, z, '#E3C98F');
  for (let i = 0; i < 4; i++) {
    const x = cx + (i - 1.5) * cw * 0.22;
    const c = one(GLASS, s.r);
    const zz = z + (i % 2 ? 0.03 : -0.03);
    s.p.cyl(0.013, 0.022, 0.07, x, s.y + 0.13, zz, c, 'solid', 10);
    s.p.cyl(0.0145, 0.0145, 0.025, x, s.y + 0.19, zz, BRASS, 'solid', 10);
  }
}

function plates(s: ShelfSlot, w: number): void {
  const cx = s.x + w / 2;
  const z = s.front - 0.125;
  const c = one(['#F2E8CF', '#94B0DA', '#D98E73', '#4F7F7A'], s.r);
  const n = 4 + Math.floor(s.r() * 3);
  for (let i = 0; i < n; i++)
    s.p.cyl(0.1, 0.07, 0.011, cx, s.y + i * 0.0125, z, i % 2 ? CREAM : c, 'solid', 20);
  for (let i = 0; i < 2; i++)
    s.p.cyl(0.064, 0.035, 0.05, cx, s.y + n * 0.0125 + i * 0.022, z, i ? CREAM : c, 'solid', 16);
}

function cups(s: ShelfSlot, w: number): void {
  const n = Math.max(1, Math.floor(w / 0.1));
  const c0 = one(CERAMIC, s.r);
  for (let i = 0; i < n; i++) {
    const x = s.x + 0.04 + i * 0.1;
    const z = s.front - 0.08;
    const c = i % 3 === 2 ? CREAM : c0;
    s.p.cyl(0.036, 0.029, 0.07, x, s.y, z, c, 'solid', 14);
    s.p.cyl(0.032, 0.032, 0.002, x, s.y + 0.0692, z, '#6B4630', 'solid', 14);
    s.p.add(at(new TorusGeometry(0.019, 0.0055, 6, 12), x + 0.036, s.y + 0.036, z), c);
  }
}

function basket(s: ShelfSlot, w: number): void {
  const cx = s.x + w / 2;
  const z = s.front - 0.145;
  const R = 0.112;
  const h = Math.min(0.15, s.clear - 0.1);
  s.p.cyl(R, R * 0.86, h, cx, s.y, z, '#C99A6B', 'solid', 18);
  for (const k of [0.12, 0.5, 0.97])
    s.p.add(
      at(new TorusGeometry(R * (0.87 + k * 0.13), 0.006, 6, 20), cx, s.y + k * h, z, Math.PI / 2),
      '#B07A4F',
    );
  for (let i = 0; i < 3; i++)
    s.p.add(
      at(
        new SphereGeometry(R * 0.5, 8, 6),
        cx + (i - 1) * R * 0.42,
        s.y + h,
        z + (i % 2) * 0.03,
        0,
        0,
        0,
        [1, 0.6, 1],
      ),
      one(SOFT, s.r),
    );
}

/** Wooden building blocks in little towers */
function blocks(s: ShelfSlot, w: number): void {
  const colors = ['#E76F51', '#E9C46A', '#2A9D8F', '#94B0DA', '#8AB17D'];
  const n = Math.max(2, Math.floor(w / 0.064));
  for (let i = 0; i < n; i++) {
    const high = 1 + Math.floor(s.r() * 3);
    for (let k = 0; k < high; k++) {
      const turn = (s.r() - 0.5) * 0.24;
      s.p.add(
        at(
          rbox(0.05, 0.05, 0.05, 0.006),
          s.x + 0.032 + i * 0.064,
          s.y + 0.0255 + k * 0.0505,
          s.front - 0.07 - (i % 2) * 0.03,
          0,
          turn,
        ),
        colors[(i + k * 2) % colors.length] as string,
      );
    }
  }
}

function teddy(s: ShelfSlot, w: number): void {
  const c = one(['#B07A4F', '#C99A6B', '#8A5A3C'], s.r);
  const cx = s.x + w / 2;
  const z = s.front - 0.11;
  const ball = (
    R: number,
    x: number,
    y: number,
    zz: number,
    color = c,
    k: [number, number, number] = [1, 1, 1],
  ): void => s.p.add(at(new SphereGeometry(R, 10, 8), cx + x, s.y + y, z + zz, 0, 0, 0, k), color);
  ball(0.06, 0, 0.066, 0, c, [1, 1.1, 0.9]);
  ball(0.036, 0, 0.06, 0.028, '#F2E8CF');
  ball(0.05, 0, 0.165, 0.004);
  for (const e of [-1, 1]) {
    ball(0.018, e * 0.038, 0.208, 0);
    ball(0.024, e * 0.056, 0.085, 0.022, c, [0.8, 1.3, 0.8]);
    ball(0.027, e * 0.042, 0.026, 0.052, c, [0.9, 0.9, 1.3]);
    ball(0.006, e * 0.018, 0.178, 0.05, DARK);
  }
  ball(0.019, 0, 0.152, 0.043, '#F2E8CF');
  ball(0.007, 0, 0.158, 0.061, DARK);
}

// A ball with a stripe round it.
function toyBall(s: ShelfSlot, w: number): void {
  const R = 0.076;
  const cx = s.x + w / 2;
  const z = s.front - 0.11;
  s.p.add(at(new SphereGeometry(R, 16, 12), cx, s.y + R, z), one(SOFT.slice(0, 6), s.r));
  s.p.add(at(new TorusGeometry(R * 0.965, R * 0.07, 6, 22), cx, s.y + R, z, 0.9, 0.4), CREAM);
}

// A wooden toy car.
function toyCar(s: ShelfSlot, w: number): void {
  const c = one(['#E76F51', '#2A9D8F', '#E9C46A', '#3E7CB1'], s.r);
  const cx = s.x + w / 2;
  const z = s.front - 0.09;
  s.p.add(at(rbox(0.17, 0.045, 0.08, 0.014), cx, s.y + 0.045, z), c);
  s.p.add(at(rbox(0.09, 0.045, 0.07, 0.016), cx - 0.01, s.y + 0.083, z), CREAM);
  for (const e of [-1, 1])
    for (const f of [-1, 1])
      s.p.add(
        at(
          new CylinderGeometry(0.022, 0.022, 0.014, 12),
          cx + e * 0.052,
          s.y + 0.022,
          z + f * 0.042,
          Math.PI / 2,
        ),
        DARK,
      );
}

function towels(s: ShelfSlot, w: number): void {
  const c = one(['#94B0DA', '#F2E8CF', '#8AB17D', '#F28B82'], s.r);
  const n = Math.max(2, Math.floor(w / 0.115));
  const len = Math.min(0.25, s.deep - 0.03);
  const z = s.front - 0.02 - len / 2;
  for (let k = 0; k < (s.clear > 0.3 ? 2 : 1); k++)
    for (let i = 0; i < n - k; i++) {
      const y = s.y + 0.054 + k * 0.09;
      const x = s.x + 0.057 + (i + k / 2) * 0.112;
      s.p.add(
        at(new CylinderGeometry(0.053, 0.053, len, 14), x, y, z, Math.PI / 2),
        (i + k) % 3 === 2 ? CREAM : c,
      );
      // the roll shows on its end
      for (const R of [0.032, 0.013])
        s.p.add(at(new TorusGeometry(R, 0.0035, 5, 12), x, y, z + len / 2), '#D8D2C8');
    }
}

/** Drinking bottles for the gym */
function flasks(s: ShelfSlot, w: number): void {
  const n = Math.max(1, Math.floor(w / 0.1));
  const h = Math.min(0.2, s.clear - 0.07);
  for (let i = 0; i < n; i++) {
    const x = s.x + 0.05 + i * 0.1;
    const z = s.front - 0.09;
    const c = one(['#2A9D8F', '#E76F51', '#3E5C76', '#E9C46A'], s.r);
    s.p.cyl(0.035, 0.032, h, x, s.y, z, c, 'solid', 14);
    s.p.cyl(0.022, 0.034, 0.02, x, s.y + h, z, '#D8D2C8', 'solid', 14);
    s.p.cyl(0.02, 0.022, 0.028, x, s.y + h + 0.02, z, DARK, 'solid', 12);
  }
}

function kettlebell(s: ShelfSlot, w: number): void {
  const cx = s.x + w / 2;
  const z = s.front - 0.11;
  const band = one(['#E76F51', '#E9C46A', '#2A9D8F'], s.r);
  s.p.add(at(new SphereGeometry(0.062, 14, 10), cx, s.y + 0.058, z, 0, 0, 0, [1, 0.93, 1]), DARK);
  s.p.add(at(new TorusGeometry(0.042, 0.011, 8, 16, Math.PI), cx, s.y + 0.11, z), '#5B5550');
  s.p.cyl(0.0628, 0.0628, 0.014, cx, s.y + 0.051, z, band, 'solid', 14);
}

function gameBoxes(s: ShelfSlot, w: number): void {
  const n = 2 + Math.floor(s.r() * 3);
  let y = s.y;
  const cx = s.x + w / 2;
  for (let i = 0; i < n; i++) {
    const t = 0.036 + s.r() * 0.02;
    const bw = w - 0.03 - s.r() * 0.05;
    const d = Math.min(0.24, s.deep - 0.04);
    const z = s.front - 0.02 - d / 2;
    s.p.add(at(rbox(bw, t, d, 0.005), cx, y + t / 2, z), one(SOFT, s.r));
    s.p.box(bw * 0.6, t * 0.45, 0.003, cx, y + t * 0.28, z + d / 2 + 0.0008, one(FOLDERS, s.r));
    y += t + 0.001;
  }
}

function trophy(s: ShelfSlot, w: number): void {
  const cx = s.x + w / 2;
  const z = s.front - 0.11;
  const c = one([BRASS, '#D8D2C8', '#E9C46A'], s.r);
  s.p.box(0.085, 0.045, 0.085, cx, s.y, z, '#5E3F2C');
  s.p.box(0.05, 0.02, 0.003, cx, s.y + 0.012, z + 0.044, c);
  s.p.cyl(0.01, 0.025, 0.05, cx, s.y + 0.045, z, c, 'solid', 12);
  s.p.cyl(0.05, 0.02, 0.085, cx, s.y + 0.095, z, c, 'solid', 16);
  for (const e of [-1, 1])
    s.p.add(at(new TorusGeometry(0.022, 0.006, 6, 12), cx + e * 0.046, s.y + 0.14, z), c);
}

function records(s: ShelfSlot, w: number): void {
  const n = Math.max(3, Math.floor(w / 0.0125));
  const h = Math.min(0.31, s.clear - 0.02);
  const d = Math.min(0.3, s.deep - 0.04);
  const out = Math.floor(s.r() * n);
  const colors = [...s.books, ...FOLDERS];
  for (let i = 0; i < n; i++)
    s.p.box(
      0.0105,
      h - s.r() * 0.008,
      d,
      s.x + 0.006 + i * 0.0125,
      s.y,
      s.front - (i === out ? 0.004 : 0.03) - d / 2,
      one(colors, s.r),
    );
}

// Rolled maps and letters in a heap, some tied with ribbon.
function scrolls(s: ShelfSlot, w: number): void {
  const n = Math.max(2, Math.floor(w / 0.056));
  const len = Math.min(0.27, s.deep - 0.04);
  for (let k = 0; k < 3; k++)
    for (let i = 0; i < n - k; i++) {
      const y = s.y + 0.026 + k * 0.045;
      const x = s.x + 0.028 + (i + k / 2) * 0.054;
      const z = s.front - 0.01 - len / 2 - s.r() * 0.02;
      const roll = (R: number, l: number, dz: number, color: string): void =>
        s.p.add(at(new CylinderGeometry(R, R, l, 10), x, y, z + dz, Math.PI / 2), color);
      roll(0.025, len, 0, one(['#F2E3BF', '#E8D3A4', '#F4ECE0'], s.r));
      roll(0.0085, 0.002, len / 2 + 0.001, '#8A5A3C');
      if (s.r() < 0.5) roll(0.0258, 0.014, len * 0.3, '#A2342E');
    }
}

function vials(s: ShelfSlot, w: number): void {
  const n = Math.max(1, Math.floor(w / 0.11));
  for (let i = 0; i < n; i++) {
    const x = s.x + 0.055 + i * 0.11;
    const z = s.front - 0.09;
    const c = one(['#7FB0A0', '#B06A8A', '#D9A441', '#6E8FC0'], s.r);
    s.p.add(at(new SphereGeometry(0.042, 12, 9), x, s.y + 0.04, z), c);
    s.p.cyl(0.012, 0.016, 0.07, x, s.y + 0.075, z, '#DCE9EA', 'solid', 10);
    s.p.cyl(0.0135, 0.011, 0.018, x, s.y + 0.145, z, '#8A5A3C', 'solid', 10);
  }
}

function candlestick(s: ShelfSlot, w: number): void {
  const cx = s.x + w / 2;
  const z = s.front - 0.1;
  s.p.cyl(0.02, 0.05, 0.02, cx, s.y, z, BRASS, 'solid', 14);
  s.p.cyl(0.009, 0.012, 0.06, cx, s.y + 0.02, z, BRASS, 'solid', 10);
  s.p.cyl(0.026, 0.014, 0.015, cx, s.y + 0.08, z, BRASS, 'solid', 14);
  s.p.cyl(0.013, 0.014, 0.09, cx, s.y + 0.095, z, '#FFF6E6', 'solid', 10);
}

function cases(s: ShelfSlot, w: number): void {
  const n = 2 + Math.floor(s.r() * 3);
  for (let i = 0; i < n; i++) {
    const c = one([...SOFT, '#3E5C76', DARK], s.r);
    const turn = (s.r() - 0.5) * 0.08;
    s.p.box(w - 0.03, 0.018, 0.13, s.x + w / 2, s.y + i * 0.019, s.front - 0.09, c, 'solid', turn);
  }
}

function deck(s: ShelfSlot, w: number): void {
  const cx = s.x + w / 2;
  const z = s.front - 0.12;
  s.p.add(at(rbox(w - 0.03, 0.065, 0.2, 0.008), cx, s.y + 0.0335, z), '#3A3F4A');
  s.p.box(w * 0.42, 0.016, 0.003, cx - w * 0.14, s.y + 0.026, z + 0.1005, '#74B9E8');
  s.p.add(
    at(new CylinderGeometry(0.013, 0.013, 0.01, 12), cx + w * 0.3, s.y + 0.034, z + 0.104, 1.5708),
    '#D8D2C8',
  );
}

export const GROUPS: Readonly<Record<string, ShelfGroup>> = {
  bookRow: { w: [0.14, 0.34], h: 0.24, draw: bookRow },
  bookStack: { w: [0.19, 0.23], h: 0.17, draw: bookStack },
  binders: { w: [0.194, 0.39], h: 0.28, draw: binders },
  cardBox: { w: [0.24, 0.29], h: 0.24, draw: lidBox(CARD) },
  paintBox: { w: [0.2, 0.26], h: 0.24, draw: lidBox(PAINTED) },
  trays: { w: [0.24, 0.26], h: 0.18, once: true, draw: trays },
  plant: { w: [0.17, 0.19], h: 0.22, once: true, draw: plant },
  photo: { w: [0.17, 0.2], h: 0.2, once: true, draw: photo },
  vase: { w: [0.13, 0.15], h: 0.2, once: true, draw: vase },
  globe: { w: [0.18, 0.19], h: 0.22, once: true, draw: globe },
  clock: { w: [0.15, 0.17], h: 0.15, once: true, draw: deskClock },
  tins: { w: [0.136, 0.41], h: 0.15, draw: tins },
  bins: { w: [0.262, 0.4], h: 0.12, draw: bins },
  toolbox: { w: [0.3, 0.36], h: 0.22, once: true, draw: toolbox },
  jars: { w: [0.192, 0.3], h: 0.2, draw: jars },
  bottles: { w: [0.177, 0.36], h: 0.27, draw: bottles },
  bottlePile: { w: [0.245, 0.34], h: 0.22, draw: bottlePile },
  crate: { w: [0.3, 0.34], h: 0.24, once: true, draw: crate },
  plates: { w: [0.21, 0.23], h: 0.2, draw: plates },
  cups: { w: [0.202, 0.31], h: 0.08, draw: cups },
  basket: { w: [0.24, 0.26], h: 0.22, once: true, draw: basket },
  blocks: { w: [0.194, 0.26], h: 0.17, draw: blocks },
  teddy: { w: [0.17, 0.18], h: 0.24, once: true, draw: teddy },
  ball: { w: [0.17, 0.18], h: 0.17, once: true, draw: toyBall },
  car: { w: [0.19, 0.2], h: 0.12, once: true, draw: toyCar },
  towels: { w: [0.232, 0.36], h: 0.12, draw: towels },
  flasks: { w: [0.202, 0.31], h: 0.22, draw: flasks },
  kettlebell: { w: [0.14, 0.16], h: 0.18, draw: kettlebell },
  gameBoxes: { w: [0.26, 0.31], h: 0.23, draw: gameBoxes },
  trophy: { w: [0.15, 0.17], h: 0.2, draw: trophy },
  records: { w: [0.16, 0.32], h: 0.31, draw: records },
  scrolls: { w: [0.17, 0.29], h: 0.15, draw: scrolls },
  vials: { w: [0.222, 0.34], h: 0.17, once: true, draw: vials },
  candle: { w: [0.11, 0.13], h: 0.2, once: true, draw: candlestick },
  cases: { w: [0.18, 0.22], h: 0.08, draw: cases },
  deck: { w: [0.26, 0.32], h: 0.07, once: true, draw: deck },
};
