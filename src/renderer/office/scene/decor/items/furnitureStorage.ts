import {
  PAL,
  ball,
  box,
  cone,
  cyl,
  darken,
  ellipsoid,
  leaf,
  lathe,
  moving,
  part,
  ring,
  tones,
  type ProcBuilder,
} from './kit';
import type { Object3D } from 'three';
import { band, pane, rimRing, rod } from './furnitureParts';

// the whole piece shares a small palette (the audit allows 12 materials): four muted book colours,
// cream, ink
const SPINES = ['#C97B55', '#6C7F96', '#D1A64A', '#8FA68A'] as const;
const CREAM = '#F6EEDC';
const INK = '#3A2E28';
const WICKER = '#D4B07A';
const spine = (i: number): string => SPINES[i % SPINES.length] as string;

// A book standing on y0 with its spine to the front: a cover, a lighter band near the top and one
// near the foot
function book(g: Object3D, x: number, y0: number, z: number, w: number, h: number, d: number, color: string, lean = 0): void {
  const b = box(g, w, h, d, color, x + Math.sin(lean) * (h / 2), y0 + (h / 2) * Math.cos(lean), z);
  b.rotation.z = -lean;
  const band = box(g, w + 0.004, 0.012, d + 0.004, CREAM, x + Math.sin(lean) * (h * 0.4), y0 + h * 0.4 * Math.cos(lean) + h * 0.1, z);
  band.rotation.z = -lean;
}

// A small pot with leaves, standing on y0.
function miniPlant(g: Object3D, x: number, y0: number, z: number, r: number, h: number, potColor: string, leafColor: string, n = 5, len = 0.13): void {
  lathe(
    g,
    [
      [0.001, 0],
      [r * 0.7, 0],
      [r * 0.95, h * 0.96],
      [r, h],
      [r * 0.88, h],
    ],
    potColor,
    x,
    y0,
    z,
    12,
  );
  cyl(g, r * 0.88, r * 0.88, 0.01, INK, x, y0 + h - 0.005, z, 12);
  for (let i = 0; i < n; i++) {
    const yaw = (i / n) * Math.PI * 2 + 0.5;
    leaf(g, len * (0.8 + 0.25 * (i % 2)), len * 0.42, leafColor, x, y0 + h - 0.01, z, 0.5 + 0.25 * (i % 3), yaw);
  }
}

const ladderShelf: ProcBuilder = (ctx) => {
  const g = part('ladderShelf');
  const w = tones(ctx, { main: PAL.wood, dark: PAL.woodDark, light: PAL.woodLight });
  const H = 1.62;
  const lean = 0.46;
  const ang = Math.atan2(lean, H);
  const L = (H - 0.03 * Math.sin(ang)) / Math.cos(ang);
  const z0 = 0.01;
  const zAt = (y: number): number => z0 + (H / 2 - y) * (lean / H);
  for (const sx of [-1, 1]) {
    const r = box(g, 0.04, L, 0.03, w.main, sx * 0.27, H / 2, z0);
    r.rotation.x = -ang;
    // the foot: a rubber pad
    box(g, 0.05, 0.02, 0.05, w.dark, sx * 0.27, 0.01, z0 + (H / 2) * (lean / H) + 0.008);
  }
  const backZ = -0.22;
  const shelves: [number, string][] = [
    [0.3, w.light],
    [0.62, w.light],
    [0.94, w.light],
    [1.26, w.light],
  ];
  const info = shelves.map(([y, colour]) => {
    const zf = zAt(y) + 0.02;
    const d = zf - backZ;
    box(g, 0.58, 0.025, d, colour, 0, y - 0.0125, (zf + backZ) / 2);
    // a front lip, in the darker wood
    box(g, 0.58, 0.04, 0.012, w.dark, 0, y - 0.03, zf - 0.006);
    return { y, zf, zc: (zf + backZ) / 2 };
  });
  const [s1, s2, s3, s4] = info as [(typeof info)[number], (typeof info)[number], (typeof info)[number], (typeof info)[number]];
  // shelf 1: standing books and a plant in a pot
  [0.04, 0.035, 0.045, 0.038, 0.03].forEach((bw, i) => {
    const h = [0.22, 0.25, 0.2, 0.24, 0.19][i] as number;
    book(g, -0.245 + [0, 0.045, 0.085, 0.133, 0.17][i]!, s1.y, s1.zc - 0.02, bw, h, 0.19, spine(i), i === 4 ? 0.28 : 0);
  });
  miniPlant(g, 0.14, s1.y, s1.zc, 0.075, 0.11, SPINES[0], PAL.leaf, 6, 0.2);
  // shelf 2: a pile of books with a cup on top, and a vase
  [0.24, 0.21, 0.23].forEach((bw, i) => {
    const hh = 0.036;
    box(g, bw, hh, 0.17, spine(i + 3), -0.14, s2.y + hh / 2 + i * hh, s2.zc);
    box(g, bw - 0.01, hh * 0.5, 0.174, CREAM, -0.14, s2.y + hh / 2 + i * hh, s2.zc + 0.001);
  });
  cyl(g, 0.034, 0.028, 0.065, CREAM, -0.14, s2.y + 0.108 + 0.0325, s2.zc, 12);
  lathe(
    g,
    [
      [0.001, 0],
      [0.04, 0],
      [0.065, 0.07],
      [0.04, 0.15],
      [0.03, 0.2],
      [0.04, 0.23],
      [0.034, 0.23],
    ],
    SPINES[1],
    0.16,
    s2.y,
    s2.zc,
    14,
  );
  // dried stems in the vase
  for (const sx of [-0.012, 0.01, 0.025]) rod(g, [0.16 + sx * 0.4, s2.y + 0.2, s2.zc], [0.16 + sx * 2.2, s2.y + 0.36 + sx * 2, s2.zc], 0.004, w.dark);
  for (const sx of [-0.012, 0.01, 0.025]) ball(g, 0.014, SPINES[2], 0.16 + sx * 2.2, s2.y + 0.37 + sx * 2, s2.zc, 6);
  // shelf 3: a row of small books and a bowl
  [0.03, 0.036, 0.03, 0.04].forEach((bw, i) =>
    book(g, -0.2 + i * 0.045, s3.y, s3.zc, bw, [0.16, 0.19, 0.15, 0.18][i] as number, 0.14, spine(i + 1)),
  );
  lathe(
    g,
    [
      [0.001, 0],
      [0.045, 0],
      [0.085, 0.045],
      [0.09, 0.052],
      [0.08, 0.052],
    ],
    CREAM,
    0.14,
    s3.y,
    s3.zc,
    14,
  );
  for (const [bx, bz] of [[0.12, 0.0], [0.16, 0.012], [0.15, -0.015]] as const) ball(g, 0.02, SPINES[0], bx, s3.y + 0.05, s3.zc + bz, 8);
  // shelf 4: a tiny pot and a leaning book
  miniPlant(g, -0.05, s4.y, s4.zc, 0.05, 0.075, SPINES[0], PAL.leaf, 5, 0.12);
  book(g, 0.1, s4.y, s4.zc, 0.03, 0.15, 0.1, spine(5), 0.25);
  book(g, 0.17, s4.y, s4.zc, 0.03, 0.17, 0.1, spine(2));
  return { group: g };
};

const recordCabinet: ProcBuilder = (ctx) => {
  const g = part('recordCabinet');
  const w = tones(ctx, { main: '#9A6B47', dark: '#6E4A33', light: '#B98660' });
  const D = 0.4;
  const top = 0.64;
  // tapered legs, splayed a hair
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      rod(g, [sx * 0.37, 0.205, sz * 0.15], [sx * 0.41, 0, sz * 0.165], 0.019, w.dark);
    }
  // the case: sides, top, bottom, back and divider
  for (const sx of [-1, 1]) box(g, 0.03, 0.44, D, w.main, sx * 0.425, 0.42, 0);
  box(g, 0.9, 0.03, D + 0.02, w.light, 0, top - 0.015, 0.0);
  box(g, 0.82, 0.03, D, w.main, 0, 0.215, 0);
  box(g, 0.82, 0.4, 0.02, w.dark, 0, 0.42, -D / 2 + 0.01);
  box(g, 0.03, 0.4, D, w.main, 0.1, 0.42, 0);
  // records standing in the open bay, spines to the front, one leaning
  for (let i = 0; i < 15; i++) {
    const x = -0.38 + i * 0.028;
    const lean = i === 14 ? 0.3 : 0;
    box(g, 0.022, 0.31, 0.01, spine(i * 3 + 1), x + Math.sin(lean) * 0.15, 0.23 + 0.155 * Math.cos(lean), D / 2 - 0.03).rotation.z = -lean;
    box(g, 0.02, 0.29, 0.3, INK, x + Math.sin(lean) * 0.15, 0.23 + 0.145 * Math.cos(lean), -0.01).rotation.z = -lean;
  }
  // the door
  box(g, 0.29, 0.39, 0.022, w.main, 0.255, 0.42, D / 2 - 0.011);
  box(g, 0.21, 0.29, 0.008, w.light, 0.255, 0.42, D / 2 + 0.002);
  ball(g, 0.016, PAL.brass, 0.15, 0.42, D / 2 + 0.014, 8);
  // the crate of records on top: slatted wooden sides, sleeves standing in it
  const cx = -0.2;
  const cz = -0.01;
  box(g, 0.42, 0.2, 0.014, w.light, cx, top + 0.1, cz + 0.15);
  box(g, 0.42, 0.2, 0.014, w.light, cx, top + 0.1, cz - 0.15);
  box(g, 0.014, 0.2, 0.3, w.light, cx + 0.203, top + 0.1, cz);
  box(g, 0.014, 0.2, 0.3, w.light, cx - 0.203, top + 0.1, cz);
  box(g, 0.4, 0.02, 0.3, w.main, cx, top + 0.01, cz);
  // the slats' dark bands and a hand hole
  box(g, 0.42, 0.012, 0.016, w.dark, cx, top + 0.05, cz + 0.152);
  box(g, 0.42, 0.012, 0.016, w.dark, cx, top + 0.15, cz + 0.152);
  box(g, 0.1, 0.03, 0.02, INK, cx, top + 0.15, cz + 0.153);
  for (let i = 0; i < 11; i++) {
    const x = cx - 0.17 + i * 0.034;
    const lean = i === 10 ? -0.25 : 0;
    box(g, 0.026, 0.3, 0.28, i % 3 === 1 ? INK : spine(i + 2), x + Math.sin(-lean) * 0.12, top + 0.02 + 0.15 * Math.cos(lean), cz).rotation.z = lean;
  }
  return { group: g };
};

function basket(g: Object3D, x: number, y0: number, z: number, r: number, h: number, bandColor: string, blanket?: string): void {
  const wick = WICKER;
  lathe(
    g,
    [
      [0.001, 0],
      [r * 0.85, 0],
      [r * 0.95, h * 0.1],
      [r * 1.12, h],
      [r * 1.02, h],
    ],
    wick,
    x,
    y0,
    z,
    14,
  );
  for (const f of [0.3, 0.55, 0.8]) band(g, r * (0.92 + 0.2 * f) + 0.004, 0.014, bandColor, x, y0 + h * f, z, 14);
  rimRing(g, r * 1.14, r * 1.0, bandColor, x, y0 + h + 0.002, z, 14);
  box(g, r * 0.5, 0.025, 0.012, INK, x, y0 + h * 0.8, z + r * 1.07);
  if (blanket) ellipsoid(g, r * 0.95, h * 0.2, r * 0.85, blanket, x, y0 + h, z, 10);
}

const cubbyShelf: ProcBuilder = (ctx) => {
  const g = part('cubbyShelf');
  const w = tones(ctx, { main: PAL.woodLight, dark: PAL.wood, light: '#F0DEC0' });
  const D = 0.36;
  const cell = 0.34;
  const t = 0.03;
  const W = 2 * cell + 3 * t;
  const H = 3 * cell + 4 * t;
  box(g, W, H, 0.014, w.dark, 0, H / 2, -D / 2 + 0.007);
  for (const sx of [-1, 1]) box(g, t, H, D, w.main, sx * (W / 2 - t / 2), H / 2, 0);
  box(g, t, H - 2 * t, D, w.main, 0, H / 2, 0);
  for (let k = 0; k < 4; k++) box(g, W, t, D, k === 3 ? w.light : w.main, 0, t / 2 + k * (cell + t), 0);
  const cellX = (c: number): number => (c === 0 ? -1 : 1) * (cell / 2 + t / 2);
  const cellY = (r: number): number => t + r * (cell + t); // the floor of cell row r
  const x0 = cellX(0);
  const x1 = cellX(1);
  // bottom left: a big basket with a knitted blanket
  basket(g, x0, cellY(0), 0.0, 0.12, 0.24, w.dark, SPINES[0]);
  // bottom right: books lying flat
  [0.26, 0.24, 0.27].forEach((bw, i) => {
    box(g, bw, 0.05, 0.22, spine(i + 4), x1, cellY(0) + 0.025 + i * 0.052, 0.0);
    box(g, bw - 0.01, 0.026, 0.224, CREAM, x1, cellY(0) + 0.025 + i * 0.052, 0.001);
  });
  // middle left: books standing, a bookend
  for (let i = 0; i < 6; i++)
    book(g, x0 - 0.13 + i * 0.04, cellY(1), 0.0, 0.034, [0.22, 0.26, 0.2, 0.25, 0.22, 0.18][i] as number, 0.2, spine(i + 2), i === 5 ? 0.3 : 0);
  // middle right: a smaller basket and a pot
  basket(g, x1 - 0.07, cellY(1), 0.01, 0.085, 0.17, w.dark);
  miniPlant(g, x1 + 0.09, cellY(1), 0.0, 0.05, 0.08, CREAM, PAL.leaf, 5, 0.14);
  // top left: a plant in a terracotta pot with trailing leaves
  miniPlant(g, x0, cellY(2), 0.0, 0.085, 0.13, SPINES[0], PAL.leaf, 7, 0.23);
  // top right: two stacked baskets
  basket(g, x1, cellY(2), 0.0, 0.12, 0.13, w.dark);
  basket(g, x1, cellY(2) + 0.13, 0.0, 0.1, 0.1, w.dark);
  return { group: g };
};

/** A glass-front display cabinet */
const displayCabinet: ProcBuilder = (ctx) => {
  const g = part('displayCabinet');
  const w = tones(ctx, { main: '#8A5A3B', dark: '#5E3B27', light: '#A97A58' });
  const W = 0.7;
  const D = 0.38;
  const base = 0.1;
  const lowTop = 0.6;
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) cyl(g, 0.03, 0.02, base, w.dark, sx * 0.3, base / 2, sz * 0.15, 10);
  // the cupboard: a box with two inset door panels and brass knobs
  box(g, W, lowTop - base, D, w.main, 0, (lowTop + base) / 2, 0);
  box(g, W + 0.02, 0.025, D + 0.02, w.dark, 0, base + 0.0125, 0);
  for (const sx of [-1, 1]) {
    box(g, 0.28, 0.4, 0.01, w.light, sx * 0.15, 0.34, D / 2 + 0.003);
    box(g, 0.2, 0.3, 0.008, w.main, sx * 0.15, 0.34, D / 2 + 0.01);
    ball(g, 0.014, PAL.brass, sx * 0.03, 0.34, D / 2 + 0.02, 8);
  }
  box(g, W + 0.03, 0.03, D + 0.03, w.light, 0, lowTop + 0.015, 0);
  // the glazed upper case
  const upTop = 1.5;
  const midY = (lowTop + 0.03 + upTop) / 2;
  const upH = upTop - lowTop - 0.03;
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) box(g, 0.035, upH, 0.035, w.dark, sx * (W / 2 - 0.0175), midY, sz * (D / 2 - 0.0175));
  box(g, W - 0.05, upH, 0.012, INK, 0, midY, -D / 2 + 0.006);
  // front: stile, rails and glass; sides: glass
  box(g, 0.02, upH, 0.03, w.dark, 0, midY, D / 2 - 0.015);
  box(g, W, 0.04, 0.035, w.dark, 0, upTop - 0.02, D / 2 - 0.0175);
  pane(g, W - 0.07, upH - 0.04, 0, midY, D / 2 - 0.01);
  for (const sx of [-1, 1]) {
    box(g, 0.03, 0.04, D, w.dark, sx * (W / 2 - 0.015), upTop - 0.02, 0);
    pane(g, D - 0.07, upH - 0.04, sx * (W / 2 - 0.012), midY, 0, 0.006, undefined).rotation.y = Math.PI / 2;
  }
  // the cornice
  box(g, W + 0.04, 0.035, D + 0.04, w.dark, 0, upTop + 0.0175, 0);
  box(g, W + 0.02, 0.03, D + 0.02, w.light, 0, upTop + 0.05, 0);
  // two glass-edged wooden shelves
  const s1 = 0.9;
  const s2 = 1.2;
  for (const y of [s1, s2]) box(g, W - 0.04, 0.02, D - 0.04, w.light, 0, y, 0);
  // bottom shelf (the cupboard top): a tall blue vase, a teapot and cups
  lathe(
    g,
    [
      [0.001, 0],
      [0.04, 0],
      [0.07, 0.07],
      [0.05, 0.15],
      [0.03, 0.2],
      [0.04, 0.24],
      [0.032, 0.24],
    ],
    SPINES[1],
    -0.2,
    lowTop + 0.03,
    0,
    14,
  );
  ring(g, 0.06, 0.006, CREAM, -0.2, lowTop + 0.06, 0);
  ellipsoid(g, 0.06, 0.05, 0.05, CREAM, 0.0, lowTop + 0.03 + 0.05, 0.02, 12);
  cone(g, 0.02, 0.05, CREAM, 0.0, lowTop + 0.03 + 0.14, 0.02, 8);
  ball(g, 0.014, SPINES[0], 0.0, lowTop + 0.03 + 0.172, 0.02, 8);
  rod(g, [0.055, lowTop + 0.04 + 0.04, 0.02], [0.105, lowTop + 0.03 + 0.1, 0.02], 0.009, CREAM);
  for (const dx of [0.16, 0.24]) {
    cyl(g, 0.034, 0.024, 0.05, CREAM, dx + 0.02, lowTop + 0.03 + 0.025, 0.05, 12);
    cyl(g, 0.045, 0.045, 0.006, SPINES[2], dx + 0.02, lowTop + 0.03 + 0.003, 0.05, 12);
  }
  // middle shelf: a little bird, a globe on a stand, a jar
  ellipsoid(g, 0.04, 0.035, 0.03, SPINES[2], -0.2, s1 + 0.01 + 0.035, 0.03, 10);
  ball(g, 0.022, SPINES[2], -0.2 + 0.035, s1 + 0.01 + 0.07, 0.03, 8);
  cone(g, 0.01, 0.03, SPINES[0], -0.2 + 0.065, s1 + 0.01 + 0.07, 0.03, 6).rotation.z = -Math.PI / 2;
  cyl(g, 0.045, 0.05, 0.015, w.dark, 0.0, s1 + 0.01 + 0.0075, 0.02, 12);
  cyl(g, 0.01, 0.01, 0.06, PAL.brass, 0.0, s1 + 0.01 + 0.045, 0.02, 8);
  ball(g, 0.065, SPINES[3], 0.0, s1 + 0.01 + 0.13, 0.02, 14);
  ring(g, 0.07, 0.005, PAL.brass, 0.0, s1 + 0.01 + 0.13, 0.02, 0, 0);
  cyl(g, 0.045, 0.045, 0.1, CREAM, 0.22, s1 + 0.01 + 0.05, 0.02, 12);
  cyl(g, 0.048, 0.048, 0.02, SPINES[0], 0.22, s1 + 0.01 + 0.11, 0.02, 12);
  // top shelf: a few books lying and standing, and a small framed picture
  [0.2, 0.18, 0.21].forEach((bw, i) => {
    box(g, bw, 0.035, 0.15, spine(i + 5), -0.17, s2 + 0.01 + 0.0175 + i * 0.037, 0.0);
  });
  box(g, 0.2, 0.2, 0.012, w.dark, 0.17, s2 + 0.01 + 0.1, -0.09);
  box(g, 0.16, 0.16, 0.014, CREAM, 0.17, s2 + 0.01 + 0.1, -0.087);
  ellipsoid(g, 0.04, 0.025, 0.04, SPINES[3], 0.17, s2 + 0.01 + 0.1, -0.075, 8);
  cyl(g, 0.03, 0.03, 0.06, SPINES[0], 0.2, s2 + 0.01 + 0.03, 0.06, 10);
  return { group: g };
};

const wineRack: ProcBuilder = (ctx) => {
  const g = part('wineRack');
  const w = tones(ctx, { main: PAL.wood, dark: PAL.woodDark, light: PAL.woodLight });
  const D = 0.3;
  const W = 0.8;
  const rows = 4;
  const pitch = 0.22;
  for (const sx of [-1, 1]) box(g, 0.03, pitch * rows + 0.03, D, w.main, sx * (W / 2 - 0.015), (pitch * rows + 0.03) / 2, 0);
  for (let k = 0; k <= rows; k++) box(g, W, 0.03, D, k === rows ? w.light : w.main, 0, 0.015 + k * pitch, 0);
  for (let k = 0; k < rows; k++)
    for (const x of [-0.19, 0, 0.19]) box(g, 0.02, pitch - 0.03, D - 0.01, w.dark, x, 0.03 + pitch / 2 + k * pitch - 0.0, 0);
  const glass = ['#3F5E45', '#8A5A2B', '#3F5E45', '#4A2A2E'];
  let n = 0;
  for (let k = 0; k < rows; k++)
    for (let c = 0; c < 4; c++) {
      if ((k * 4 + c) % 5 === 3) continue;
      const x = -0.285 + c * 0.19;
      const y = 0.03 + k * pitch + 0.057;
      const col = glass[n++ % glass.length] as string;
      // lying bottle: body, shoulder, neck, cork, and a label band
      const body = cyl(g, 0.04, 0.04, 0.17, col, x, y, -0.055, 10);
      body.rotation.x = Math.PI / 2;
      const sh = cyl(g, 0.017, 0.04, 0.05, col, x, y, 0.055, 10);
      sh.rotation.x = Math.PI / 2;
      const neck = cyl(g, 0.017, 0.017, 0.045, col, x, y, 0.103, 8);
      neck.rotation.x = Math.PI / 2;
      const cork = cyl(g, 0.0175, 0.0175, 0.012, CREAM, x, y, 0.131, 8);
      cork.rotation.x = Math.PI / 2;
      const label = cyl(g, 0.0415, 0.0415, 0.07, CREAM, x, y, -0.07, 10);
      label.rotation.x = Math.PI / 2;
    }
  // on top: two glasses and a small bowl of corks
  for (const gx of [-0.25, -0.18]) {
    cyl(g, 0.026, 0.02, 0.07, '#CFE9F7', gx, pitch * rows + 0.03 + 0.035, 0.0, 10);
    cyl(g, 0.012, 0.012, 0.05, '#CFE9F7', gx, pitch * rows + 0.03 + 0.095, 0.0, 6);
  }
  return { group: g };
};

const grandfatherClock: ProcBuilder = (ctx) => {
  void ctx;
  const g = part('grandfatherClock');
  const main = '#7A4F33';
  const dark = '#5A3A26';
  const light = '#9A6B47';
  const brass = PAL.brass;
  // plinth and trunk
  box(g, 0.5, 0.3, 0.35, dark, 0, 0.15, 0);
  box(g, 0.5, 0.035, 0.35, light, 0, 0.3, 0);
  box(g, 0.42, 0.14, 0.015, main, 0, 0.14, 0.18);
  const tw = 0.36;
  const td = 0.28;
  const t0 = 0.318;
  const t1 = 1.4;
  const th = t1 - t0;
  const tc = (t0 + t1) / 2;
  for (const sx of [-1, 1]) box(g, 0.035, th, td, main, sx * (tw / 2 - 0.0175), tc, 0);
  box(g, tw, th, 0.02, '#2E221B', 0, tc, -td / 2 + 0.01);
  box(g, tw, 0.03, td, dark, 0, t1 - 0.015, 0);
  box(g, tw, 0.03, td, dark, 0, t0 + 0.015, 0);
  // the glazed door
  const zf = td / 2 - 0.015;
  for (const sx of [-1, 1]) box(g, 0.04, 0.95, 0.03, main, sx * (tw / 2 - 0.02), 0.86, zf);
  box(g, tw, 0.1, 0.03, main, 0, 0.4, zf);
  box(g, tw, 0.07, 0.03, main, 0, 1.33, zf);
  pane(g, tw - 0.08, 0.84, 0, 0.865, zf);
  // a brass lenticle on the lower panel
  cyl(g, 0.035, 0.035, 0.01, brass, 0, 0.4, zf + 0.02, 12).rotation.x = Math.PI / 2;
  // weights on cords
  for (const sx of [-1, 1]) {
    box(g, 0.004, 0.4, 0.004, '#2E221B', sx * 0.1, 1.2, 0.05);
    cyl(g, 0.03, 0.03, 0.17, brass, sx * 0.1, 0.915, 0.05, 10);
    cyl(g, 0.01, 0.01, 0.035, '#2E221B', sx * 0.1, 1.015, 0.05, 6);
  }
  // the pendulum: a rod from a bracket on the back, a brass bob
  box(g, 0.035, 0.035, 0.12, brass, 0, 1.3, -0.06);
  const pend = moving(part('pendulum', g));
  pend.position.set(0, 1.3, -0.03);
  box(pend, 0.012, 0.66, 0.008, brass, 0, -0.33, 0);
  const bob = cyl(pend, 0.058, 0.058, 0.016, brass, 0, -0.66, 0, 20);
  bob.rotation.x = Math.PI / 2;
  const bobCore = cyl(pend, 0.03, 0.03, 0.02, darken(brass, 0.25), 0, -0.66, 0, 14);
  bobCore.rotation.x = Math.PI / 2;
  // the hood: columns either side of a round dial
  const hy = 1.4;
  const hh = 0.32;
  const hc = hy + hh / 2;
  box(g, 0.44, hh, 0.3, main, 0, hc, 0);
  box(g, 0.48, 0.04, 0.33, light, 0, hy + 0.02, 0);
  for (const sx of [-1, 1]) {
    cyl(g, 0.02, 0.02, hh, brass, sx * 0.2, hc, 0.155, 10);
    cyl(g, 0.026, 0.026, 0.02, darken(brass, 0.2), sx * 0.2, hy + 0.03, 0.155, 10);
    cyl(g, 0.026, 0.026, 0.02, darken(brass, 0.2), sx * 0.2, hy + hh - 0.01, 0.155, 10);
  }
  const face = cyl(g, 0.145, 0.145, 0.012, '#F6EEDC', 0, hc, 0.152, 28);
  face.rotation.x = Math.PI / 2;
  ring(g, 0.148, 0.012, brass, 0, hc, 0.16, 0);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const tick = box(g, i % 3 === 0 ? 0.014 : 0.008, i % 3 === 0 ? 0.034 : 0.024, 0.006, '#3A2E28', Math.sin(a) * 0.112, hc + Math.cos(a) * 0.112, 0.16);
    tick.rotation.z = -a;
  }
  // the hands: the hour hand rests, the minute hand steps
  const hour = part('hour', g);
  hour.position.set(0, hc, 0.166);
  hour.rotation.z = -Math.PI * 0.33;
  box(hour, 0.018, 0.075, 0.006, '#2E221B', 0, 0.035, 0);
  const minute = moving(part('minute', g));
  minute.position.set(0, hc, 0.172);
  box(minute, 0.011, 0.115, 0.006, '#2E221B', 0, 0.052, 0);
  ball(g, 0.014, brass, 0, hc, 0.172, 8);
  const rest = -Math.PI * 0.66;
  minute.rotation.z = rest;
  // crown: steps and a finial
  box(g, 0.48, 0.04, 0.32, dark, 0, hy + hh + 0.02, 0);
  box(g, 0.4, 0.04, 0.27, light, 0, hy + hh + 0.06, 0);
  box(g, 0.28, 0.04, 0.22, dark, 0, hy + hh + 0.1, 0);
  cyl(g, 0.012, 0.012, 0.03, brass, 0, hy + hh + 0.135, 0, 8);
  ball(g, 0.025, brass, 0, hy + hh + 0.16, 0, 10);
  return {
    group: g,
    animate: (t, motion) => {
      const k = motion === 'still' ? 0 : motion === 'lean' ? 0.6 : 1;
      pend.rotation.z = Math.sin(t * Math.PI) * 0.1 * k;
      minute.rotation.z = rest - (motion === 'still' ? 0 : Math.floor(t / 4) * (Math.PI / 30));
    },
  };
};

export const FURNITURE_STORAGE_BUILDERS: Readonly<Record<string, ProcBuilder>> = {
  ladderShelf,
  recordCabinet,
  cubbyShelf,
  displayCabinet,
  wineRack,
  grandfatherClock,
};
