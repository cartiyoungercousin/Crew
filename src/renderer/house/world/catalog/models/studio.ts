// The modern houses' furniture (Crew House)

import { PAL, Piece, seeded, shade } from '../kit';
import type { ModelBuilder } from '../registry';
import { bookRow } from './living';
import { lift } from './manor';

const METAL = PAL.charcoal;

function scatter(p: Piece, x: number, y: number, z: number, color: string, turn = 0): void {
  p.box(0.42, 0.4, 0.14, x, y, z, color, 0.065, { rx: -0.28, rz: turn });
}

const lowSofa: ModelBuilder = (ctx) => {
  const p = new Piece();
  const c = ctx.swatch(PAL.linen);
  const seam = shade(c, 0.82);
  // a floating walnut plinth on black feet
  for (const x of [-1.05, 1.05])
    for (const z of [-0.34, 0.34]) p.box(0.05, 0.12, 0.05, x, 0, z, METAL, 0.006);
  p.box(2.46, 0.06, 0.94, 0, 0.12, 0, PAL.walnut, 0.015);
  // the body: a low square back, two broad arms, two deep seat cushions and two back cushions
  p.box(2.4, 0.14, 0.9, 0, 0.18, 0, c, 0.04);
  p.box(2.4, 0.42, 0.2, 0, 0.3, -0.35, c, 0.06);
  for (const s of [-1, 1]) {
    p.box(0.22, 0.34, 0.9, s * 1.09, 0.22, 0, c, 0.06);
    p.box(0.965, 0.17, 0.68, s * 0.488, 0.31, 0.1, lift(c, 1.08), 0.06);
    p.box(0.93, 0.36, 0.17, s * 0.488, 0.45, -0.17, lift(c, 1.06), 0.07, { rx: -0.16 });
    p.box(0.9, 0.006, 0.006, s * 0.488, 0.385, 0.438, seam);
  }
  scatter(p, -0.76, 0.47, 0.02, PAL.mustard, 0.12);
  scatter(p, 0.8, 0.47, 0.0, seam, -0.1);
  return p;
};

const cornerSofa: ModelBuilder = (ctx) => {
  const p = new Piece();
  const c = ctx.swatch(PAL.linen);
  const soft = lift(c, 1.08);
  const seam = shade(c, 0.82);
  // an L: three metres along the back, a chaise coming forward on the right
  for (const [x, z] of [
    [-1.38, -0.88],
    [1.38, -0.88],
    [-1.38, -0.12],
    [0.55, 0.86],
    [1.38, 0.86],
  ] as const)
    p.box(0.05, 0.12, 0.05, x, 0, z, METAL, 0.006);
  p.box(2.94, 0.06, 0.96, 0, 0.12, -0.5, PAL.walnut, 0.015);
  p.box(1.0, 0.06, 1.0, 0.97, 0.12, 0.47, PAL.walnut, 0.015);
  p.box(2.9, 0.14, 0.92, 0, 0.18, -0.5, c, 0.04);
  p.box(0.96, 0.14, 1.0, 0.97, 0.18, 0.46, c, 0.04);
  p.box(2.9, 0.44, 0.2, 0, 0.3, -0.86, c, 0.06);
  p.box(0.22, 0.34, 0.92, -1.34, 0.22, -0.5, c, 0.06);
  p.box(0.2, 0.44, 1.0, 1.35, 0.3, -0.38, c, 0.06);
  for (const x of [-0.8, 0.06]) {
    p.box(0.85, 0.17, 0.7, x, 0.31, -0.4, soft, 0.06);
    p.box(0.82, 0.36, 0.17, x, 0.45, -0.68, soft, 0.07, { rx: -0.16 });
  }
  p.box(0.76, 0.17, 1.68, 0.87, 0.31, 0.09, soft, 0.06);
  p.box(0.74, 0.36, 0.17, 0.87, 0.45, -0.68, soft, 0.07, { rx: -0.16 });
  scatter(p, -1.02, 0.47, -0.5, PAL.mustard, 0.12);
  scatter(p, 0.98, 0.47, -0.48, seam, -0.1);
  // a throw over the end of the chaise
  p.box(0.8, 0.02, 0.42, 0.87, 0.475, 0.55, PAL.terracotta, 0.008);
  for (const s of [-1, 1]) p.box(0.8, 0.006, 0.05, 0.87, 0.495, 0.55 + s * 0.13, PAL.cream);
  p.box(0.42, 0.19, 0.012, 0.87, 0.295, 0.945, PAL.terracotta);
  return p;
};

const shellChair: ModelBuilder = (ctx) => {
  const p = new Piece();
  const c = ctx.swatch(PAL.linen);
  // a five-star foot, a bent walnut shell in three pieces, thick cushions in it
  p.cyl(0.035, 0.045, 0.2, 0, 0.05, 0, METAL, 12);
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * Math.PI * 2;
    p.strut([0, 0.06, 0], [Math.sin(a) * 0.34, 0.025, Math.cos(a) * 0.34], 0.05, 0.035, METAL);
  }
  const wood = PAL.walnut;
  p.box(0.76, 0.05, 0.7, 0, 0.24, 0.04, wood, 0.02, { rx: -0.1 });
  p.box(0.74, 0.42, 0.045, 0, 0.36, -0.31, wood, 0.02, { rx: -0.34 });
  p.box(0.66, 0.3, 0.045, 0, 0.8, -0.455, wood, 0.02, { rx: -0.22 });
  p.box(0.62, 0.14, 0.62, 0, 0.29, 0.06, c, 0.055, { rx: -0.1 });
  p.box(0.62, 0.4, 0.14, 0, 0.42, -0.22, c, 0.06, { rx: -0.34 });
  p.box(0.58, 0.27, 0.12, 0, 0.82, -0.375, c, 0.055, { rx: -0.22 });
  for (const s of [-1, 1]) {
    // the arm rests on their bent brackets
    p.strut([s * 0.37, 0.27, -0.05], [s * 0.41, 0.52, -0.02], 0.04, 0.09, wood, 0.012);
    p.box(0.12, 0.07, 0.42, s * 0.41, 0.52, 0.02, c, 0.03, { rx: -0.06 });
    for (const [y, z] of [
      [0.52, -0.21],
      [0.64, -0.255],
    ] as const)
      p.ball(0.014, s * 0.15, y, z + 0.035, shade(c, 0.6), [1, 1, 0.6], 6);
  }
  return p;
};

const studioChair: ModelBuilder = (ctx) => {
  const p = new Piece();
  const c = ctx.swatch(PAL.linen);
  // four slim splayed legs under a tub: a round seat and a wrapped back
  for (const x of [-1, 1])
    for (const z of [-1, 1])
      p.strut([x * 0.21, 0, z * 0.2], [x * 0.15, 0.4, z * 0.14], 0.03, 0.03, PAL.walnut, 0.008);
  p.cyl(0.235, 0.2, 0.05, 0, 0.375, 0, shade(c, 0.8), 20);
  p.cyl(0.22, 0.235, 0.06, 0, 0.415, 0.01, lift(c, 1.08), 20);
  for (let k = 0; k < 7; k++) {
    const a = Math.PI + (k - 3) * 0.4;
    const h = 0.36 - Math.abs(k - 3) * 0.045;
    p.box(0.115, h, 0.055, Math.sin(a) * 0.215, 0.42, Math.cos(a) * 0.215, c, 0.024, { ry: a });
  }
  return p;
};

// an outline with round ends, `w` long and `d` deep.
function pill(w: number, d: number, n = 8): [number, number][] {
  const out: [number, number][] = [];
  const r = d / 2;
  for (let k = 0; k <= n; k++) {
    const a = (k / n) * Math.PI;
    out.push([w / 2 - r + Math.sin(a) * r, Math.cos(a) * r]);
  }
  for (let k = 0; k <= n; k++) {
    const a = Math.PI + (k / n) * Math.PI;
    out.push([-w / 2 + r + Math.sin(a) * r, Math.cos(a) * r]);
  }
  return out;
}

const slabTable: ModelBuilder = (ctx) => {
  const p = new Piece();
  const top = ctx.swatch(PAL.walnut);
  // a pill-shaped top on two fluted drums
  p.slab(pill(1.24, 0.72), 0.05, 0.33, top, false, 0.012);
  p.slab(pill(1.12, 0.6), 0.006, 0.38, lift(top, 1.12), false, 0.002);
  for (const x of [-0.32, 0.32]) {
    p.cyl(0.17, 0.17, 0.32, x, 0.01, 0, shade(top, 0.8), 14);
    for (let k = 0; k < 14; k++) {
      const a = (k / 14) * Math.PI * 2;
      p.cyl(
        0.03,
        0.03,
        0.32,
        x + Math.sin(a) * 0.17,
        0.01,
        Math.cos(a) * 0.17,
        shade(top, 0.92),
        6,
      );
    }
  }
  // what lies on it: a tray, two books, a small bowl
  p.box(0.34, 0.025, 0.24, -0.26, 0.387, 0.02, PAL.stone, 0.008);
  p.box(0.22, 0.03, 0.16, -0.28, 0.412, 0.02, PAL.terracotta, 0.004, { ry: 0.2 });
  p.box(0.19, 0.025, 0.14, -0.28, 0.442, 0.02, PAL.cream, 0.004, { ry: -0.1 });
  p.lathe(
    [
      [0.04, 0],
      [0.09, 0.03],
      [0.11, 0.07],
      [0.095, 0.07],
      [0.07, 0.03],
    ],
    0.3,
    0.387,
    -0.03,
    PAL.navy,
    16,
  );
  return p;
};

const studioTable: ModelBuilder = (ctx) => {
  const p = new Piece();
  const top = ctx.swatch(PAL.walnut);
  // a long pill top with a thin dark edge on two sled frames and a beam
  p.slab(pill(3.46, 1.2, 10), 0.02, 0.69, METAL, false, 0.004);
  p.slab(pill(3.5, 1.24, 10), 0.045, 0.71, top, false, 0.014);
  for (const x of [-1.02, 1.02]) {
    p.box(0.09, 0.05, 0.9, x, 0, 0, METAL, 0.012);
    p.box(0.09, 0.04, 0.84, x, 0.65, 0, METAL, 0.012);
    for (const z of [-1, 1])
      p.strut([x, 0.04, z * 0.4], [x, 0.66, z * 0.2], 0.08, 0.06, METAL, 0.012);
  }
  p.box(2.0, 0.07, 0.05, 0, 0.56, 0, METAL, 0.012);
  return p;
};

const slatCabinet: ModelBuilder = (ctx) => {
  const p = new Piece();
  const wood = ctx.swatch(PAL.walnut);
  for (const x of [-0.85, 0.85]) {
    p.box(0.04, 0.16, 0.38, x, 0, 0, METAL, 0.008);
  }
  p.box(1.96, 0.54, 0.44, 0, 0.16, -0.01, wood, 0.012);
  p.box(1.84, 0.44, 0.02, 0, 0.21, 0.205, shade(wood, 0.6));
  // the slatted sliding doors, a gap between the two
  for (let i = 0; i < 26; i++) {
    const x = -0.9 + i * 0.072;
    if (Math.abs(x) < 0.02) continue;
    p.box(0.042, 0.44, 0.022, x, 0.21, 0.217, lift(wood, 1.1), 0.006);
  }
  // on top: a lamp-less, quiet still life
  p.lathe(
    [
      [0.05, 0],
      [0.085, 0.06],
      [0.09, 0.15],
      [0.045, 0.24],
      [0.03, 0.31],
      [0.04, 0.34],
    ],
    -0.72,
    0.7,
    -0.02,
    PAL.terracotta,
    16,
  );
  for (let k = 0; k < 6; k++)
    p.strut(
      [-0.72, 1.02, -0.02],
      [-0.72 + Math.sin(k * 1.9) * 0.13, 1.2 + (k % 3) * 0.05, -0.02 + Math.cos(k * 1.9) * 0.08],
      0.008,
      0.008,
      PAL.mustard,
    );
  p.box(0.3, 0.035, 0.22, 0.55, 0.7, 0.0, PAL.navy, 0.004, { ry: 0.12 });
  p.box(0.27, 0.03, 0.2, 0.55, 0.735, 0.0, PAL.cream, 0.004, { ry: -0.05 });
  p.ring(0.1, 0.022, 0.55, 0.885, 0.0, PAL.brass);
  p.box(0.1, 0.02, 0.06, 0.55, 0.765, 0, PAL.brass, 0.006);
  p.ball(0.06, 0.12, 0.76, 0.02, PAL.stone, [1.1, 1, 1], 12);
  return p;
};

const openShelving: ModelBuilder = (ctx) => {
  const p = new Piece();
  const wood = ctx.swatch(PAL.walnut);
  const rnd = seeded(41);
  const W = 1.96;
  // three ladder frames of black metal carry five boards
  for (const x of [-W / 2 + 0.02, 0, W / 2 - 0.02]) {
    for (const z of [-0.18, 0.18]) p.box(0.03, 2.2, 0.03, x, 0, z, METAL, 0.004);
    for (const y of [0.12, 2.17]) p.box(0.026, 0.026, 0.36, x, y, 0, METAL);
  }
  const boards = [0.14, 0.58, 1.02, 1.46, 1.9];
  for (const y of boards) p.box(W, 0.035, 0.4, 0, y, 0, wood, 0.006);
  // two lower bays are closed by doors, the rest carries books, bowls and a plant
  p.box(0.92, 0.38, 0.36, -0.49, 0.18, 0, lift(wood, 1.12), 0.01);
  for (const s of [-1, 1]) p.box(0.012, 0.16, 0.014, -0.49 + s * 0.05, 0.29, 0.184, METAL);
  p.box(0.42, 0.26, 0.32, 0.28, 0.175, 0, PAL.sand, 0.03);
  p.box(0.42, 0.26, 0.32, 0.75, 0.175, 0, PAL.sand, 0.03);
  bookRow(p, -0.92, -0.32, 0.616, -0.13, 0.24, 0.3, rnd);
  bookRow(p, 0.08, 0.6, 0.616, -0.13, 0.24, 0.28, rnd);
  bookRow(p, 0.1, 0.9, 1.056, -0.13, 0.24, 0.3, rnd);
  bookRow(p, -0.92, -0.5, 1.496, -0.13, 0.24, 0.28, rnd);
  const vase = (x: number, y: number, k: number, color: string): void => {
    p.lathe(
      [
        [0.05 * k, 0],
        [0.09 * k, 0.07 * k],
        [0.07 * k, 0.17 * k],
        [0.035 * k, 0.23 * k],
        [0.045 * k, 0.26 * k],
      ],
      x,
      y,
      0,
      color,
      14,
    );
  };
  vase(0.78, 0.616, 1.1, PAL.terracotta);
  vase(-0.2, 1.056, 1.2, PAL.navy);
  p.ball(0.1, -0.68, 1.14, 0, PAL.stone, [1.2, 0.8, 1], 14);
  p.ring(0.11, 0.025, 0.3, 1.62, 0, PAL.brass);
  p.box(0.1, 0.02, 0.07, 0.3, 1.496, 0, PAL.brass);
  // a trailing plant on the top board
  p.cyl(0.1, 0.08, 0.15, 0.7, 1.496, 0, PAL.white, 14);
  for (let k = 0; k < 9; k++) {
    const a = k * 0.7;
    p.ball(
      0.055,
      0.7 + Math.sin(a) * 0.11,
      1.68 - (k % 3) * 0.05,
      0.02 + Math.cos(a) * 0.09,
      k % 2 ? PAL.leaf : PAL.moss,
      [1, 0.8, 1],
      8,
    );
  }
  bookRow(p, -0.88, -0.45, 1.936, -0.13, 0.24, 0.2, rnd);
  vase(0.5, 1.936, 0.85, PAL.cream);
  return p;
};

const platformBed: ModelBuilder = (ctx) => {
  const p = new Piece();
  const c = ctx.swatch(PAL.linen);
  const wood = PAL.walnut;
  const deep = shade(c, 0.86);
  // the walnut deck wider than the mattress, a channelled headboard with the deck's wings beside it
  p.box(2.1, 0.12, 2.1, 0, 0, 0.08, METAL, 0.01);
  p.box(2.46, 0.1, 2.3, 0, 0.12, 0.06, wood, 0.02);
  p.box(2.46, 0.92, 0.08, 0, 0.12, -1.18, wood, 0.02);
  for (let i = 0; i < 8; i++) p.box(0.225, 0.68, 0.11, -0.79 + i * 0.226, 0.4, -1.1, c, 0.05);
  p.box(1.8, 0.24, 2.05, 0, 0.21, 0.02, PAL.white, 0.08);
  // the cover with its turned-down edge, a throw across the foot
  p.box(1.88, 0.2, 1.42, 0, 0.275, 0.38, c, 0.08);
  p.box(1.88, 0.05, 0.3, 0, 0.45, -0.3, PAL.white, 0.022);
  p.box(1.92, 0.21, 0.46, 0, 0.282, 0.72, deep, 0.07);
  for (const s of [-1, 1]) p.box(1.93, 0.004, 0.03, 0, 0.492, 0.72 + s * 0.14, PAL.cream);
  for (const s of [-1, 1]) {
    p.box(0.72, 0.3, 0.17, s * 0.44, 0.42, -0.84, PAL.white, 0.075, { rx: -0.5 });
    p.box(0.56, 0.26, 0.14, s * 0.4, 0.44, -0.64, deep, 0.065, { rx: -0.5 });
  }
  return p;
};

const atelierRug: ModelBuilder = (ctx) => {
  const p = new Piece();
  const c = ctx.swatch(PAL.linen);
  const pale = PAL.cream;
  const mid = shade(c, 0.82);
  // one plain field, big quiet shapes on it: an arch, a sun, two bands
  p.box(5.0, 0.012, 3.5, 0, 0, 0, c, 0.004);
  const layer = (outline: [number, number][], y: number, color: string): void => {
    p.slab(outline, y, 0, color, false, 0);
  };
  const arc = (cx: number, cz: number, r: number, from: number, to: number, n = 14) =>
    Array.from({ length: n + 1 }, (_, k): [number, number] => {
      const a = from + ((to - from) * k) / n;
      return [cx + Math.sin(a) * r, cz + Math.cos(a) * r];
    });
  layer(arc(-0.7, 1.68, 1.7, Math.PI / 2, Math.PI * 1.5), 0.0138, mid);
  layer(arc(-0.7, 1.68, 1.28, Math.PI / 2, Math.PI * 1.5), 0.0156, pale);
  layer(arc(-0.7, 1.68, 0.86, Math.PI / 2, Math.PI * 1.5), 0.0174, mid);
  layer(arc(1.45, -0.65, 0.62, 0, Math.PI * 2, 24), 0.0138, pale);
  layer(arc(1.45, -0.65, 0.36, 0, Math.PI * 2, 20), 0.0156, shade(c, 0.66));
  p.box(1.1, 0.0138, 0.09, 1.65, 0, 0.75, shade(c, 0.66));
  p.box(1.1, 0.0138, 0.09, 1.65, 0, 1.0, mid);
  p.box(1.1, 0.0138, 0.09, 1.65, 0, 1.25, pale);
  return p;
};

export const STUDIO_MODELS: Readonly<Record<string, ModelBuilder>> = {
  lowSofa,
  cornerSofa,
  shellChair,
  studioChair,
  slabTable,
  studioTable,
  slatCabinet,
  openShelving,
  platformBed,
  atelierRug,
};
