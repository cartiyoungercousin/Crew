// The big rooms' furniture (Crew House)

import { Color } from 'three';
import { PAL, Piece, glow, seeded, shade } from '../kit';
import type { ModelBuilder } from '../registry';
import { bookRow } from './living';

const FLAME = '#FFC46B';
const CANDLE = '#F3EAD2';

export function lift(hex: string, k: number): string {
  const c = new Color(hex).multiplyScalar(k);
  return `#${c.setRGB(Math.min(1, c.r), Math.min(1, c.g), Math.min(1, c.b)).getHexString()}`;
}

// A turned wooden leg, `h` high, thickest at its bulb.
function turnedLeg(p: Piece, x: number, z: number, h: number, r: number, wood: string): void {
  p.lathe(
    [
      [r * 0.7, 0],
      [r * 0.9, h * 0.04],
      [r * 0.55, h * 0.12],
      [r, h * 0.34],
      [r * 1.05, h * 0.46],
      [r * 0.55, h * 0.66],
      [r * 0.8, h * 0.72],
      [r * 0.8, h],
    ],
    x,
    0,
    z,
    wood,
    10,
  );
}

export function candle(p: Piece, x: number, y: number, z: number, h = 0.12): void {
  p.cyl(0.016, 0.018, h, x, y, z, CANDLE, 8);
  p.ball(0.017, x, y + h + 0.022, z, glow(FLAME), [0.8, 1.7, 0.8], 8);
}

const grandRug: ModelBuilder = (ctx) => {
  const p = new Piece();
  const c = ctx.swatch(PAL.oxblood);
  const field = lift(c, 1.22);
  const band = shade(c, 0.72);
  const gold = PAL.mustard;
  let y = 0.01;
  // One layer of the weave on the last, a hair higher.
  const lay = (w: number, d: number, color: string): void => {
    p.box(w, y, d, 0, 0, 0, color);
    y += 0.0016;
  };
  lay(4.86, 3.5, c);
  lay(4.62, 3.26, PAL.cream);
  lay(4.54, 3.18, band);
  lay(4.06, 2.7, gold);
  lay(4.0, 2.64, PAL.cream);
  lay(3.92, 2.56, field);
  // the wide border: a row of diamonds all the way round
  const motif = (x: number, z: number, r: number, color: string, seg: number): void => {
    p.cyl(r, r, y, x, 0, z, color, seg);
  };
  for (let i = 0; i <= 12; i++)
    for (const s of [-1, 1]) motif(-2.1 + i * 0.35, s * 1.47, 0.075, i % 2 ? gold : PAL.cream, 4);
  for (let i = 0; i <= 7; i++)
    for (const s of [-1, 1]) motif(s * 2.15, -1.22 + i * 0.35, 0.075, i % 2 ? PAL.cream : gold, 4);
  // the field: a stepped medallion with two pendants, a small medallion in every corner and stars
  // between
  for (const s of [-1, 1]) {
    motif(s * 1.12, 0, 0.24, band, 4);
    motif(s * 1.42, 0, 0.12, PAL.cream, 4);
  }
  for (const x of [-1.62, 1.62]) for (const z of [-0.95, 0.95]) motif(x, z, 0.3, band, 4);
  y += 0.0016;
  for (const x of [-1.62, 1.62]) for (const z of [-0.95, 0.95]) motif(x, z, 0.19, PAL.cream, 4);
  for (const x of [-0.95, -0.35, 0.35, 0.95])
    for (const z of [-1.05, 1.05]) motif(x, z, 0.07, gold, 8);
  motif(0, 0, 0.92, band, 8);
  y += 0.0016;
  for (const x of [-1.62, 1.62]) for (const z of [-0.95, 0.95]) motif(x, z, 0.09, c, 4);
  motif(0, 0, 0.82, PAL.cream, 8);
  y += 0.0016;
  motif(0, 0, 0.76, c, 8);
  y += 0.0016;
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2 + Math.PI / 8;
    motif(Math.sin(a) * 0.55, Math.cos(a) * 0.55, 0.085, gold, 4);
  }
  motif(0, 0, 0.34, PAL.cream, 8);
  y += 0.0016;
  motif(0, 0, 0.24, band, 8);
  y += 0.0016;
  motif(0, 0, 0.1, gold, 8);
  // fringes at the two short ends
  for (const s of [-1, 1])
    for (let k = 0; k < 28; k++)
      p.box(0.06, 0.006, 0.03, s * 2.46, 0, -1.68 + k * 0.1245, PAL.cream);
  return p;
};

const woolRug: ModelBuilder = (ctx) => {
  const p = new Piece();
  const c = ctx.swatch(PAL.linen);
  const line = shade(c, 0.74);
  // a thick plain weave with a double border and broad tone-on-tone bands
  p.box(4.0, 0.018, 3.0, 0, 0, 0, c, 0.006);
  p.box(3.72, 0.0196, 2.72, 0, 0, 0, line);
  p.box(3.62, 0.0212, 2.62, 0, 0, 0, lift(c, 1.3));
  p.box(3.56, 0.0228, 2.56, 0, 0, 0, c);
  for (let i = 0; i < 6; i++) p.box(0.3, 0.0244, 2.4, -1.45 + i * 0.58, 0, 0, lift(c, 1.12));
  for (let i = 0; i < 5; i++) p.box(0.02, 0.0244, 2.4, -1.16 + i * 0.58, 0, 0, line);
  return p;
};

const galleryRunner: ModelBuilder = (ctx) => {
  const p = new Piece();
  const c = ctx.swatch(PAL.oxblood);
  p.box(1.25, 0.01, 4.86, 0, 0, 0, c);
  p.box(1.09, 0.0116, 4.7, 0, 0, 0, PAL.mustard);
  p.box(1.03, 0.0132, 4.64, 0, 0, 0, lift(c, 1.2));
  for (let i = 0; i < 7; i++) {
    const z = -1.98 + i * 0.66;
    p.cyl(0.3, 0.3, 0.0148, 0, 0, z, shade(c, 0.72), 4);
    p.cyl(0.2, 0.2, 0.0164, 0, 0, z, PAL.cream, 4);
    p.cyl(0.11, 0.11, 0.018, 0, 0, z, c, 4);
    if (i < 6)
      for (const s of [-1, 1]) p.cyl(0.06, 0.06, 0.0148, s * 0.38, 0, z + 0.33, PAL.mustard, 4);
  }
  for (const s of [-1, 1])
    for (let k = 0; k < 11; k++)
      p.box(0.03, 0.006, 0.06, -0.58 + k * 0.116, 0, s * 2.46, PAL.cream);
  return p;
};

const wingChair: ModelBuilder = (ctx) => {
  const p = new Piece();
  const c = ctx.swatch(PAL.oxblood);
  const dark = shade(c, 0.72);
  for (const x of [-0.33, 0.33]) {
    turnedLeg(p, x, 0.34, 0.2, 0.035, PAL.darkWood);
    p.box(0.05, 0.2, 0.05, x, 0, -0.36, PAL.darkWood, 0.01, { rx: 0.12 });
  }
  // the deck, the seat cushion, the tall back leaning a little, the wings and the rolled arms
  p.box(0.78, 0.18, 0.78, 0, 0.19, 0, c, 0.04);
  p.box(0.56, 0.13, 0.62, 0, 0.35, 0.08, lift(c, 1.12), 0.05);
  p.box(0.72, 0.82, 0.16, 0, 0.34, -0.3, c, 0.06, { rx: -0.1 });
  p.rod(0.06, 0.66, 0, 1.13, -0.4, c, 12);
  for (const s of [-1, 1]) {
    p.box(0.1, 0.5, 0.3, s * 0.35, 0.62, -0.22, c, 0.045, { rx: -0.1 });
    p.box(0.14, 0.34, 0.66, s * 0.36, 0.28, 0.06, c, 0.045);
    p.rodZ(0.085, 0.64, s * 0.37, 0.64, 0.07, c, 14);
    p.cyl(0.07, 0.07, 0.015, s * 0.37, 0.64, 0.39, dark, 14, { rx: Math.PI / 2 });
    for (let k = 0; k < 5; k++)
      p.ball(0.008, s * 0.4, 0.31 + k * 0.055, 0.392, PAL.brass, [1, 1, 1], 5);
  }
  for (let row = 0; row < 3; row++) {
    const n = 3 - (row % 2);
    for (let i = 0; i < n; i++)
      p.ball(
        0.013,
        (i - (n - 1) / 2) * 0.2,
        0.62 + row * 0.15,
        -0.236 - row * 0.015,
        dark,
        [1, 1, 0.6],
        6,
      );
  }
  return p;
};

const carverChair: ModelBuilder = (ctx) => {
  const p = new Piece();
  const c = ctx.swatch(PAL.oxblood);
  const wood = PAL.walnut;
  // turned front legs, square back posts running up to the finials, stretchers all round
  for (const x of [-0.21, 0.21]) {
    turnedLeg(p, x, 0.2, 0.42, 0.028, wood);
    p.box(0.045, 1.12, 0.045, x, 0, -0.2, wood, 0.008, { rx: -0.03 });
    p.ball(0.03, x, 1.14, -0.235, wood, [1, 1.1, 1], 8);
    p.box(0.026, 0.035, 0.36, x, 0.14, 0, wood, 0.006);
  }
  p.box(0.4, 0.035, 0.026, 0, 0.2, 0.2, wood, 0.006);
  p.box(0.48, 0.05, 0.46, 0, 0.385, 0, wood, 0.012);
  p.box(0.43, 0.05, 0.41, 0, 0.42, 0.01, c, 0.02);
  // the padded back between two carved rails
  p.box(0.4, 0.4, 0.045, 0, 0.6, -0.215, c, 0.018, { rx: -0.03 });
  p.box(0.44, 0.06, 0.05, 0, 0.55, -0.21, wood, 0.01);
  p.box(0.44, 0.09, 0.05, 0, 0.99, -0.225, wood, 0.018);
  for (const x of [-0.17, 0.17])
    for (const y of [0.64, 0.96]) p.ball(0.008, x, y, -0.19, PAL.brass, [1, 1, 1], 5);
  return p;
};

const oakStool: ModelBuilder = () => {
  const p = new Piece();
  const wood = PAL.walnut;
  p.cyl(0.19, 0.18, 0.045, 0, 0.42, 0, lift(wood, 1.12), 18);
  p.cyl(0.17, 0.17, 0.006, 0, 0.465, 0, lift(wood, 1.25), 18);
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI * 2 + Math.PI / 6;
    const sx = Math.sin(a);
    const sz = Math.cos(a);
    p.strut([sx * 0.2, 0, sz * 0.2], [sx * 0.11, 0.43, sz * 0.11], 0.04, 0.04, wood, 0.008);
    const b = a + (Math.PI * 2) / 3;
    p.strut(
      [sx * 0.165, 0.17, sz * 0.165],
      [Math.sin(b) * 0.165, 0.17, Math.cos(b) * 0.165],
      0.022,
      0.022,
      shade(wood, 0.85),
    );
  }
  return p;
};

const tavernStool: ModelBuilder = (ctx) => {
  const p = new Piece();
  const wood = ctx.swatch(PAL.walnut);
  // a buttoned leather seat on four raked legs, a brass ring for the feet
  p.cyl(0.18, 0.165, 0.04, 0, 0.625, 0, lift(wood, 1.12), 18);
  p.cyl(0.17, 0.175, 0.04, 0, 0.662, 0, PAL.oxblood, 18);
  p.cyl(0.018, 0.018, 0.006, 0, 0.7, 0, shade(PAL.oxblood, 0.75), 8);
  const at = (a: number, r: number, y: number): [number, number, number] => [
    Math.sin(a) * r,
    y,
    Math.cos(a) * r,
  ];
  for (let k = 0; k < 4; k++) {
    const a = ((k + 0.5) / 4) * Math.PI * 2;
    p.strut(at(a, 0.19, 0), at(a, 0.12, 0.63), 0.034, 0.034, wood, 0.007);
  }
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * Math.PI * 2;
    p.strut(at(a, 0.175, 0.23), at(a + Math.PI / 6, 0.175, 0.23), 0.018, 0.018, PAL.brass, 0.005);
  }
  return p;
};

const oakPew: ModelBuilder = () => {
  const p = new Piece();
  const wood = PAL.walnut;
  const dark = shade(wood, 0.8);
  // solid shaped ends with poppy heads, the seat and a panelled back
  for (const s of [-1, 1]) {
    p.box(0.06, 0.62, 0.48, s * 0.96, 0, 0, wood, 0.015);
    p.box(0.06, 0.44, 0.16, s * 0.96, 0.6, -0.15, wood, 0.015);
    p.ball(0.055, s * 0.96, 1.07, -0.15, wood, [0.7, 1.2, 1], 10);
    p.box(0.012, 0.36, 0.26, s * 0.99, 0.14, 0.02, dark, 0.004);
  }
  p.box(1.88, 0.045, 0.42, 0, 0.42, 0.02, lift(wood, 1.12), 0.012);
  p.box(1.88, 0.5, 0.04, 0, 0.46, -0.18, wood, 0.01, { rx: -0.05 });
  for (let i = 0; i < 4; i++)
    p.box(0.38, 0.32, 0.016, -0.69 + i * 0.46, 0.55, -0.165, dark, 0.006, { rx: -0.05 });
  p.box(1.92, 0.05, 0.08, 0, 0.95, -0.205, lift(wood, 1.12), 0.015);
  p.box(1.86, 0.06, 0.05, 0, 0.1, -0.12, dark, 0.01);
  return p;
};

const chaiseLongue: ModelBuilder = (ctx) => {
  const p = new Piece();
  const c = ctx.swatch(PAL.sage);
  const dark = shade(c, 0.75);
  for (const x of [-0.72, 0.72])
    for (const z of [-0.26, 0.26]) turnedLeg(p, x, z, 0.2, 0.03, PAL.darkWood);
  p.box(1.66, 0.07, 0.66, 0, 0.17, 0, PAL.walnut, 0.02);
  p.box(1.6, 0.17, 0.62, 0, 0.23, 0, c, 0.06);
  // the scrolled head end, the low back that runs down from it, and a bolster
  p.box(0.16, 0.42, 0.62, -0.74, 0.26, 0, c, 0.06, { rz: 0.16 });
  p.rodZ(0.095, 0.62, -0.77, 0.74, 0, c, 16);
  for (const s of [-1, 1])
    p.cyl(0.075, 0.075, 0.012, -0.77, 0.74, s > 0 ? 0.31 : -0.322, dark, 14, { rx: Math.PI / 2 });
  p.box(0.95, 0.24, 0.1, -0.27, 0.36, -0.27, c, 0.045, { rz: -0.07 });
  p.rodZ(0.08, 0.5, -0.56, 0.47, 0.03, lift(c, 1.3), 14);
  for (let i = 0; i < 4; i++) p.ball(0.013, -0.3 + i * 0.3, 0.402, 0.04, dark, [1, 0.5, 1], 6);
  return p;
};

const refectoryTable: ModelBuilder = (ctx) => {
  const p = new Piece();
  const wood = ctx.swatch(PAL.walnut);
  const light = lift(wood, 1.12);
  // a top of five planks with bread-board ends on three trestles, a stretcher right through them
  for (let i = 0; i < 5; i++)
    p.box(3.0, 0.06, 0.186, 0, 0.7, -0.38 + i * 0.19, i % 2 ? wood : light, 0.008);
  for (const s of [-1, 1]) p.box(0.12, 0.064, 0.96, s * 1.56, 0.698, 0, shade(wood, 0.86), 0.01);
  for (const x of [-1.15, 0, 1.15]) {
    p.box(0.14, 0.08, 0.84, x, 0, 0, shade(wood, 0.8), 0.02);
    p.box(0.12, 0.56, 0.16, x, 0.07, 0, wood, 0.015);
    p.box(0.14, 0.09, 0.8, x, 0.61, 0, shade(wood, 0.8), 0.015);
    for (const s of [-1, 1])
      p.strut([x, 0.3, s * 0.06], [x, 0.62, s * 0.32], 0.07, 0.06, wood, 0.01);
  }
  p.box(2.5, 0.09, 0.06, 0, 0.26, 0, shade(wood, 0.86), 0.012);
  return p;
};

const councilTable: ModelBuilder = (ctx) => {
  const p = new Piece();
  const wood = ctx.swatch(PAL.walnut);
  const dark = shade(wood, 0.78);
  // a boat-shaped top with an inlaid band, on two carved pedestals
  const outline = (k: number): [number, number][] => [
    [-1.72 * k, 0.45 * k],
    [-0.9 * k, 0.57 * k],
    [0, 0.6 * k],
    [0.9 * k, 0.57 * k],
    [1.72 * k, 0.45 * k],
    [1.72 * k, -0.45 * k],
    [0.9 * k, -0.57 * k],
    [0, -0.6 * k],
    [-0.9 * k, -0.57 * k],
    [-1.72 * k, -0.45 * k],
  ];
  p.slab(outline(1), 0.06, 0.7, wood, false, 0.012);
  p.slab(outline(0.93), 0.004, 0.7595, lift(wood, 1.35), false, 0);
  p.slab(outline(0.915), 0.0055, 0.7595, lift(wood, 1.06), false, 0);
  p.box(3.0, 0.1, 0.72, 0, 0.6, 0, dark, 0.02);
  for (const x of [-1.02, 1.02]) {
    p.box(0.2, 0.09, 0.96, x, 0, 0, dark, 0.03);
    p.lathe(
      [
        [0.16, 0],
        [0.17, 0.05],
        [0.1, 0.12],
        [0.15, 0.28],
        [0.12, 0.42],
        [0.17, 0.52],
      ],
      x,
      0.08,
      0,
      wood,
      16,
    );
    for (const s of [-1, 1]) p.ball(0.06, x, 0.05, s * 0.46, dark, [1.3, 0.8, 1], 10);
  }
  p.box(1.9, 0.07, 0.1, 0, 0.16, 0, dark, 0.02);
  return p;
};

function drawerFronts(
  p: Piece,
  x: number,
  z: number,
  w: number,
  h: number,
  n: number,
  wood: string,
  face: 1 | -1,
): void {
  const each = (h - 0.06) / n;
  for (let i = 0; i < n; i++) {
    const y = 0.09 + i * each;
    p.box(w - 0.06, each - 0.03, 0.02, x, y, z + face * 0.004, lift(wood, 1.14), 0.006);
    p.ball(0.014, x, y + each / 2 - 0.015, z + face * 0.022, PAL.brass, [1.8, 1, 1], 7);
  }
}

const partnersDesk: ModelBuilder = (ctx) => {
  const p = new Piece();
  const leather = ctx.swatch(PAL.emerald);
  const wood = PAL.walnut;
  // two pedestals of drawers that open on both sides, a kneehole between them, a leather top with a
  // tooled edge
  for (const x of [-0.72, 0.72]) {
    p.box(0.5, 0.62, 1.1, x, 0.05, 0, wood, 0.012);
    p.box(0.54, 0.06, 1.14, x, 0, 0, shade(wood, 0.78), 0.012);
    for (const f of [-1, 1] as const) drawerFronts(p, x, f * 0.55, 0.5, 0.62, 3, wood, f);
  }
  p.box(1.94, 0.05, 1.18, 0, 0.66, 0, shade(wood, 0.86), 0.01);
  p.box(1.98, 0.045, 1.22, 0, 0.705, 0, wood, 0.014);
  p.box(1.72, 0.0035, 0.98, 0, 0.7495, 0, PAL.brass);
  p.box(1.68, 0.0055, 0.94, 0, 0.7495, 0, leather);
  return p;
};

const writingDesk: ModelBuilder = (ctx) => {
  const p = new Piece();
  const leather = ctx.swatch(PAL.oxblood);
  const wood = PAL.walnut;
  // turned legs, a frieze of three drawers, a leather top and a gallery of pigeonholes along the
  // back
  for (const x of [-0.66, 0.66])
    for (const z of [-0.28, 0.28]) turnedLeg(p, x, z, 0.62, 0.04, wood);
  p.box(1.44, 0.1, 0.66, 0, 0.61, 0, wood, 0.012);
  for (const x of [-0.47, 0, 0.47]) {
    p.box(0.42, 0.07, 0.02, x, 0.625, 0.33, lift(wood, 1.14), 0.006);
    p.ball(0.014, x, 0.66, 0.35, PAL.brass, [1.8, 1, 1], 7);
  }
  p.box(1.5, 0.045, 0.74, 0, 0.705, 0, wood, 0.012);
  p.box(1.24, 0.0055, 0.44, 0, 0.7495, 0.08, leather);
  p.box(1.42, 0.22, 0.02, 0, 0.75, -0.35, shade(wood, 0.82), 0.006);
  p.box(1.42, 0.02, 0.17, 0, 0.96, -0.275, wood, 0.006);
  for (let i = 0; i < 7; i++) p.box(0.016, 0.22, 0.16, -0.702 + i * 0.234, 0.75, -0.275, wood);
  const rand = seeded(12);
  for (let i = 0; i < 6; i++) {
    const x = -0.585 + i * 0.234;
    if (i % 3 === 1)
      for (let k = 0; k < 3; k++)
        p.rodZ(0.022, 0.12, x - 0.05 + k * 0.05, 0.775, -0.27, PAL.linen, 8);
    else
      for (let k = 0; k < 2 + Math.floor(rand() * 3); k++)
        p.box(
          0.17,
          0.018,
          0.12,
          x,
          0.752 + k * 0.022,
          -0.275,
          k % 2 ? PAL.cream : PAL.linen,
          0.003,
        );
  }
  for (const x of [-0.66, 0.66]) p.box(0.05, 0.05, 0.56, x, 0.16, 0, shade(wood, 0.82), 0.012);
  p.box(1.3, 0.05, 0.05, 0, 0.16, -0.05, shade(wood, 0.82), 0.012);
  return p;
};

const workbench: ModelBuilder = () => {
  const p = new Piece();
  const wood = PAL.oak;
  const dark = PAL.walnut;
  p.box(2.2, 0.09, 0.72, 0, 0.67, 0, wood, 0.012);
  p.box(2.2, 0.05, 0.05, 0, 0.62, 0.32, dark, 0.008);
  for (const x of [-0.98, 0.98])
    for (const z of [-0.28, 0.28]) p.box(0.1, 0.67, 0.1, x, 0, z, dark, 0.012);
  p.box(2.0, 0.035, 0.6, 0, 0.17, 0, dark, 0.008);
  for (const x of [-0.98, 0.98]) p.box(0.06, 0.08, 0.5, x, 0.42, 0, dark, 0.01);
  p.box(0.42, 0.2, 0.3, -0.7, 0.205, -0.05, shade(wood, 0.9), 0.012);
  p.box(0.34, 0.15, 0.26, 0.72, 0.205, -0.08, PAL.slate, 0.02);
  for (let k = 0; k < 4; k++)
    p.rod(
      0.035,
      0.5,
      0.12,
      0.24 + (k > 2 ? 0.065 : 0),
      -0.17 + (k % 3) * 0.075,
      k % 2 ? wood : shade(wood, 0.82),
      8,
    );
  // the vice at the front right corner
  p.box(0.2, 0.12, 0.05, 1.0, 0.66, 0.37, PAL.charcoal, 0.012);
  p.box(0.2, 0.12, 0.05, 1.0, 0.66, 0.31, PAL.slate, 0.012);
  p.rodZ(0.014, 0.1, 1.0, 0.71, 0.35, PAL.steel, 8);
  // the tool rail
  p.box(2.16, 0.36, 0.035, 0, 0.76, -0.34, dark, 0.008);
  p.box(2.16, 0.03, 0.09, 0, 1.1, -0.3, lift(dark, 1.15), 0.008);
  const tools = [-0.95, -0.76, -0.57, -0.3, -0.13, 0.05, 0.3, 0.5, 0.72, 0.94];
  tools.forEach((x, i) => {
    const kind = i % 3;
    const len = 0.15 + (i % 4) * 0.02;
    p.box(0.024, len, 0.024, x, 1.08 - len, -0.29, kind === 1 ? PAL.terracotta : PAL.oak, 0.008);
    if (kind === 0) p.box(0.13, 0.05, 0.05, x, 1.08 - len - 0.03, -0.29, PAL.charcoal, 0.012);
    else if (kind === 1) p.box(0.03, 0.12, 0.012, x, 1.08 - len - 0.11, -0.29, PAL.steel, 0.003);
    else p.box(0.05, 0.05, 0.016, x, 1.08 - len - 0.04, -0.29, PAL.chrome, 0.005);
  });
  return p;
};

const dressingTable: ModelBuilder = (ctx) => {
  const p = new Piece();
  const c = ctx.swatch(PAL.blush);
  const wood = PAL.walnut;
  // two little drawer stacks on feet, a triple mirror, bottles, and its own stool pulled up in
  // front
  for (const x of [-0.44, 0.44]) {
    p.box(0.32, 0.55, 0.42, x, 0.14, -0.26, wood, 0.012);
    for (let i = 0; i < 3; i++) {
      p.box(0.27, 0.14, 0.02, x, 0.17 + i * 0.165, -0.045, lift(wood, 1.16), 0.006);
      p.ball(0.012, x, 0.24 + i * 0.165, -0.028, PAL.brass, [1.6, 1, 1], 7);
    }
    for (const dx of [-0.12, 0.12])
      for (const z of [-0.42, -0.1]) p.cyl(0.024, 0.014, 0.14, x + dx, 0, z, PAL.darkWood, 8);
  }
  p.box(1.22, 0.04, 0.46, 0, 0.68, -0.26, lift(wood, 1.1), 0.014);
  p.box(0.58, 0.09, 0.4, 0, 0.6, -0.27, wood, 0.01);
  p.box(0.5, 0.76, 0.03, 0, 0.72, -0.46, PAL.brass, 0.012);
  p.box(0.45, 0.68, 0.012, 0, 0.76, -0.444, PAL.glass);
  for (const s of [-1, 1]) {
    p.box(0.3, 0.6, 0.028, s * 0.385, 0.72, -0.405, PAL.brass, 0.01, { ry: -s * 0.42 });
    p.box(0.25, 0.53, 0.012, s * 0.378, 0.755, -0.389, PAL.glass, 0, { ry: -s * 0.42 });
  }
  p.lathe(
    [
      [0.03, 0],
      [0.04, 0.03],
      [0.035, 0.08],
      [0.012, 0.1],
      [0.016, 0.13],
    ],
    -0.5,
    0.72,
    -0.16,
    PAL.plum,
    12,
  );
  p.lathe(
    [
      [0.025, 0],
      [0.03, 0.04],
      [0.01, 0.07],
      [0.014, 0.1],
    ],
    -0.4,
    0.72,
    -0.12,
    PAL.teal,
    12,
  );
  p.box(0.16, 0.06, 0.1, 0.46, 0.72, -0.15, PAL.oxblood, 0.012);
  // the stool
  for (const x of [-0.16, 0.16])
    for (const z of [0.18, 0.42]) p.cyl(0.02, 0.014, 0.38, x, 0, z, PAL.darkWood, 8);
  p.box(0.42, 0.05, 0.34, 0, 0.37, 0.3, wood, 0.012);
  p.box(0.4, 0.07, 0.32, 0, 0.41, 0.3, c, 0.03);
  return p;
};

const chessTable: ModelBuilder = () => {
  const p = new Piece();
  const wood = PAL.walnut;
  p.box(0.74, 0.045, 0.74, 0, 0.68, 0, wood, 0.014);
  p.box(0.54, 0.0025, 0.54, 0, 0.7245, 0, PAL.darkWood);
  const sq = 0.064;
  for (let i = 0; i < 8; i++)
    for (let k = 0; k < 8; k++)
      if ((i + k) % 2) p.box(sq, 0.004, sq, (i - 3.5) * sq, 0.7245, (k - 3.5) * sq, PAL.cream);
  // a game half played: pawns and a few taller men
  const man = (i: number, k: number, h: number, c: string): void => {
    p.cyl(0.014, 0.021, h, (i - 3.5) * sq, 0.727, (k - 3.5) * sq, c, 8);
    p.ball(0.016, (i - 3.5) * sq, 0.735 + h, (k - 3.5) * sq, c, [1, 1, 1], 8);
  };
  const white: [number, number, number][] = [
    [0, 6, 0.03],
    [1, 6, 0.03],
    [2, 5, 0.03],
    [4, 4, 0.03],
    [5, 6, 0.03],
    [7, 6, 0.03],
    [3, 7, 0.085],
    [4, 7, 0.09],
    [6, 5, 0.06],
  ];
  const black: [number, number, number][] = [
    [0, 1, 0.03],
    [2, 1, 0.03],
    [3, 3, 0.03],
    [5, 2, 0.03],
    [6, 1, 0.03],
    [7, 1, 0.03],
    [3, 0, 0.085],
    [4, 0, 0.09],
    [2, 2, 0.06],
  ];
  for (const [i, k, h] of white) man(i, k, h, PAL.cream);
  for (const [i, k, h] of black) man(i, k, h, PAL.ink);
  p.lathe(
    [
      [0.12, 0],
      [0.05, 0.06],
      [0.075, 0.22],
      [0.045, 0.4],
      [0.08, 0.54],
    ],
    0,
    0.1,
    0,
    wood,
    14,
  );
  p.box(0.4, 0.05, 0.4, 0, 0.63, 0, shade(wood, 0.82), 0.012);
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
    p.strut([0, 0.16, 0], [Math.sin(a) * 0.36, 0.03, Math.cos(a) * 0.36], 0.05, 0.05, wood, 0.012);
  }
  return p;
};

const oakBookcase: ModelBuilder = () => {
  const p = new Piece();
  const wood = PAL.walnut;
  const rand = seeded(23);
  const zb = -0.235;
  const d = 0.4;
  // cupboards below, five boards of books above, a deep cornice with dentils
  p.box(1.46, 0.08, 0.46, 0, 0, 0, shade(wood, 0.78), 0.01);
  p.box(1.44, 0.6, 0.45, 0, 0.08, 0, wood, 0.01);
  for (const x of [-0.35, 0.35]) {
    p.box(0.62, 0.48, 0.02, x, 0.14, 0.228, lift(wood, 1.12), 0.01);
    p.box(0.44, 0.3, 0.012, x, 0.23, 0.236, shade(wood, 0.92), 0.004);
    p.ball(0.015, x + (x < 0 ? 0.26 : -0.26), 0.38, 0.246, PAL.brass, [1, 1, 1], 7);
  }
  p.box(1.5, 0.045, 0.49, 0, 0.68, 0, lift(wood, 1.12), 0.012);
  p.box(1.44, 1.58, 0.03, 0, 0.72, zb + 0.015, shade(wood, 0.72));
  for (const x of [-0.7, 0, 0.7])
    p.box(0.05, 1.56, d - 0.06, x, 0.72, zb + d / 2 - 0.03, wood, 0.008);
  const boards = [0.725, 1.06, 1.38, 1.69, 1.99, 2.27];
  for (const y of boards.slice(1))
    p.box(1.42, 0.028, d - 0.08, 0, y, zb + d / 2 - 0.04, wood, 0.004);
  for (let s = 0; s < boards.length - 1; s++) {
    const y = (boards[s] as number) + (s ? 0.028 : 0);
    const room = (boards[s + 1] as number) - y - 0.03;
    for (const [a, b] of [
      [-0.675, -0.025],
      [0.025, 0.675],
    ] as const) {
      if ((s * 2 + (a < 0 ? 0 : 1)) % 7 === 4) {
        // an object among the books: a brass vase
        bookRow(p, a, a + 0.28, y, zb + 0.03, 0.24, room, rand);
        p.lathe(
          [
            [0.05, 0],
            [0.075, 0.06],
            [0.05, 0.15],
            [0.03, 0.18],
            [0.04, 0.2],
          ],
          b - 0.16,
          y,
          zb + 0.18,
          PAL.brass,
          14,
        );
      } else bookRow(p, a, b, y, zb + 0.03, 0.24, room, rand);
    }
  }
  p.box(1.5, 0.07, 0.46, 0, 2.28, -0.01, shade(wood, 0.86), 0.012);
  p.box(1.54, 0.05, 0.5, 0, 2.35, 0, wood, 0.016);
  for (let i = 0; i < 12; i++)
    p.box(0.05, 0.03, 0.02, -0.66 + i * 0.12, 2.305, 0.225, lift(wood, 1.2));
  return p;
};

const oakSideboard: ModelBuilder = (ctx) => {
  const p = new Piece();
  const wood = ctx.swatch(PAL.walnut);
  p.box(1.92, 0.07, 0.42, 0, 0.03, -0.01, shade(wood, 0.75), 0.01);
  for (const x of [-0.9, 0.9])
    for (const z of [-0.18, 0.17]) p.ball(0.04, x, 0.035, z, PAL.darkWood, [1, 0.9, 1], 8);
  p.box(1.94, 0.78, 0.44, 0, 0.09, -0.01, wood, 0.014);
  [-0.72, -0.24, 0.24, 0.72].forEach((x, i) => {
    p.box(0.44, 0.14, 0.02, x, 0.7, 0.212, lift(wood, 1.16), 0.008);
    p.ball(0.014, x, 0.77, 0.23, PAL.brass, [1.8, 1, 1], 7);
    p.box(0.44, 0.52, 0.02, x, 0.14, 0.212, lift(wood, 1.1), 0.01);
    p.box(0.3, 0.36, 0.012, x, 0.22, 0.221, shade(wood, 0.9), 0.004);
    p.ball(0.014, x + (i % 2 ? -0.18 : 0.18), 0.42, 0.23, PAL.brass, [1, 1, 1], 7);
  });
  p.box(2.0, 0.05, 0.49, 0, 0.87, 0, lift(wood, 1.12), 0.015);
  // on it: a candlestick at each end, a brass charger on its stand, a jug and a bowl of apples
  for (const s of [-1, 1]) {
    p.lathe(
      [
        [0.06, 0],
        [0.02, 0.03],
        [0.026, 0.12],
        [0.014, 0.2],
        [0.03, 0.22],
      ],
      s * 0.78,
      0.92,
      -0.04,
      PAL.brass,
      12,
    );
    candle(p, s * 0.78, 1.14, -0.04, 0.13);
  }
  p.cyl(0.17, 0.17, 0.018, 0, 1.1, -0.16, PAL.brass, 24, { rx: Math.PI / 2 - 0.14 });
  p.cyl(0.11, 0.11, 0.022, 0, 1.1, -0.157, lift(PAL.brass, 1.3), 24, { rx: Math.PI / 2 - 0.14 });
  p.box(0.12, 0.04, 0.08, 0, 0.92, -0.12, PAL.darkWood, 0.008);
  p.lathe(
    [
      [0.05, 0],
      [0.075, 0.05],
      [0.07, 0.12],
      [0.035, 0.19],
      [0.05, 0.22],
    ],
    -0.4,
    0.92,
    -0.02,
    PAL.copper,
    14,
  );
  p.lathe(
    [
      [0.05, 0],
      [0.03, 0.02],
      [0.11, 0.08],
      [0.12, 0.09],
    ],
    0.4,
    0.92,
    0,
    PAL.copper,
    16,
  );
  for (const [x, z, c] of [
    [0.36, 0.02, PAL.red],
    [0.43, 0.03, PAL.butter],
    [0.4, -0.04, PAL.red],
  ] as const)
    p.ball(0.037, x, 1.03, z, c, [1, 1, 1], 10);
  return p;
};

const armoire: ModelBuilder = (ctx) => {
  const p = new Piece();
  const c = ctx.swatch(PAL.walnut);
  const light = lift(c, 1.14);
  const dark = shade(c, 0.86);
  p.box(1.7, 0.12, 0.64, 0, 0, 0, shade(c, 0.75), 0.02);
  p.box(1.64, 1.9, 0.6, 0, 0.12, -0.01, c, 0.014);
  // the drawer at the foot, two tall doors with panels, brass pulls, corner columns and an arched
  // crest
  p.box(1.42, 0.22, 0.02, 0, 0.17, 0.295, light, 0.01);
  for (const x of [-0.35, 0.35]) p.ring(0.035, 0.007, x, 0.27, 0.313, PAL.brass);
  for (const s of [-1, 1]) {
    const x = s * 0.355;
    p.box(0.69, 1.52, 0.022, x, 0.44, 0.295, light, 0.012);
    p.box(0.5, 0.86, 0.014, x, 0.98, 0.304, dark, 0.005);
    p.box(0.42, 0.78, 0.012, x, 1.02, 0.31, light, 0.005);
    p.box(0.5, 0.36, 0.014, x, 0.53, 0.304, dark, 0.005);
    p.box(0.42, 0.28, 0.012, x, 0.57, 0.31, light, 0.005);
    p.box(0.016, 0.12, 0.02, s * 0.045, 1.06, 0.318, PAL.brass, 0.005);
    p.cyl(0.04, 0.04, 1.6, s * 0.77, 0.4, 0.28, dark, 12);
  }
  p.box(1.76, 0.08, 0.7, 0, 2.0, 0, light, 0.02);
  const crest = p.slab(
    [
      [-0.8, 0],
      [0.8, 0],
      [0.8, -0.05],
      [0.4, -0.13],
      [0, -0.17],
      [-0.4, -0.13],
      [-0.8, -0.05],
    ],
    0.05,
    0,
    c,
    false,
    0.008,
  );
  // (stood up: the outline's -z points up)
  crest.rotation.x = Math.PI / 2;
  crest.position.set(0, 2.07, 0.24);
  p.ball(0.05, 0, 2.14, 0.29, light, [1.3, 1, 0.5], 12);
  return p;
};

const blanketChest: ModelBuilder = (ctx) => {
  const p = new Piece();
  const c = ctx.swatch(PAL.walnut);
  for (const x of [-0.52, 0.52])
    for (const z of [-0.16, 0.16]) p.ball(0.045, x, 0.04, z, PAL.darkWood, [1, 0.9, 1], 8);
  p.box(1.18, 0.34, 0.44, 0, 0.06, 0, c, 0.014);
  p.box(1.24, 0.1, 0.49, 0, 0.42, 0, lift(c, 1.12), 0.03);
  for (const x of [-0.24, 0.24]) p.box(0.3, 0.22, 0.014, x, 0.12, 0.218, shade(c, 0.85), 0.005);
  for (const x of [-0.45, 0.45]) p.box(0.05, 0.47, 0.5, x, 0.06, 0, PAL.charcoal, 0.008);
  p.box(0.1, 0.12, 0.02, 0, 0.35, 0.25, PAL.brass, 0.008);
  return p;
};

const foldingScreen: ModelBuilder = (ctx) => {
  const p = new Piece();
  const c = ctx.swatch(PAL.navy);
  // three leaves, folded like a Z seen from above, each with a gilt branch in blossom
  const leaf = (x: number, ry: number, i: number): void => {
    const q = new Piece();
    q.box(0.58, 1.72, 0.03, 0, 0.02, 0, PAL.darkWood, 0.01);
    q.box(0.52, 1.5, 0.036, 0, 0.14, 0, c, 0.004);
    q.box(0.52, 0.02, 0.044, 0, 0.4, 0, PAL.brass);
    q.tube(
      [
        [-0.2, 0.46, 0.022],
        [-0.05 + i * 0.04, 0.8, 0.022],
        [0.1, 1.1, 0.022],
        [0.02, 1.5, 0.022],
      ],
      0.01,
      PAL.brass,
      false,
      14,
    );
    const rand = seeded(5 + i * 7);
    for (let k = 0; k < 9; k++) {
      const t = k / 8;
      const bx = -0.18 + t * 0.26 + (rand() - 0.5) * 0.16;
      q.ball(0.032, bx, 0.55 + t * 0.95, 0.022, k % 3 ? PAL.cream : PAL.rose, [1, 1, 0.25], 8);
    }
    q.group.position.set(x, 0, 0);
    q.group.rotation.y = ry;
    p.group.add(q.group);
  };
  leaf(-0.55, 0.38, 0);
  leaf(0, -0.38, 1);
  leaf(0.55, 0.38, 2);
  return p;
};

const barCounter: ModelBuilder = (ctx) => {
  const p = new Piece();
  const c = ctx.swatch(PAL.walnut);
  const dark = shade(c, 0.76);
  const light = lift(c, 1.12);
  // a panelled front with a brass foot rail, a thick polished top, three hand pumps, tankards and a
  // drip tray
  p.box(2.9, 0.1, 0.5, 0, 0, -0.06, dark, 0.01);
  p.box(2.86, 0.88, 0.5, 0, 0.1, -0.06, c, 0.012);
  for (let i = 0; i < 5; i++) {
    const x = -1.14 + i * 0.57;
    p.box(0.46, 0.62, 0.02, x, 0.2, 0.196, dark, 0.01);
    p.box(0.36, 0.52, 0.02, x, 0.25, 0.204, light, 0.01);
  }
  for (const x of [-1.42, -0.86, -0.29, 0.29, 0.86, 1.42])
    p.box(0.06, 0.88, 0.04, x, 0.1, 0.2, light, 0.01);
  p.box(3.0, 0.07, 0.74, 0, 0.98, 0, lift(c, 1.16), 0.025);
  p.rod(0.02, 2.8, 0, 0.18, 0.32, PAL.brass, 10);
  for (const x of [-1.2, 0, 1.2]) p.box(0.03, 0.03, 0.12, x, 0.165, 0.27, PAL.brass, 0.006);
  p.box(0.66, 0.02, 0.3, -0.5, 1.049, -0.04, PAL.steel, 0.006);
  for (let i = 0; i < 3; i++) {
    const x = -0.72 + i * 0.22;
    p.cyl(0.032, 0.036, 0.12, x, 1.06, -0.1, PAL.brass, 12);
    p.cyl(0.02, 0.014, 0.2, x, 1.18, -0.1, [PAL.oxblood, PAL.emerald, PAL.navy][i] as string, 10);
    p.box(0.02, 0.02, 0.1, x, 1.11, -0.03, PAL.brass, 0.004);
  }
  for (const [x, z] of [
    [0.35, 0.1],
    [0.5, 0.05],
    [1.1, 0.12],
  ] as const) {
    p.cyl(0.04, 0.045, 0.12, x, 1.05, z, PAL.steel, 12);
    p.cyl(0.036, 0.036, 0.012, x, 1.165, z, PAL.cream, 12);
    p.ring(0.03, 0.007, x + 0.05, 1.11, z, PAL.steel);
  }
  return p;
};

const backBar: ModelBuilder = (ctx) => {
  const p = new Piece();
  const c = ctx.swatch(PAL.walnut);
  p.box(2.94, 0.86, 0.46, 0, 0, -0.01, c, 0.012);
  p.box(3.0, 0.05, 0.5, 0, 0.86, 0, lift(c, 1.14), 0.014);
  for (let i = 0; i < 6; i++) {
    const x = -1.21 + i * 0.484;
    p.box(0.44, 0.66, 0.018, x, 0.1, 0.222, lift(c, 1.1), 0.008);
    p.box(0.3, 0.48, 0.012, x, 0.19, 0.23, shade(c, 0.74), 0.004);
    p.ball(0.013, x + (i % 2 ? -0.18 : 0.18), 0.46, 0.236, PAL.brass, [1, 1, 1], 7);
  }
  // the upper stage: a mirrored back, three bays of bottles on three shelves, columns and a deep
  // cornice
  p.box(2.88, 1.26, 0.02, 0, 0.91, -0.23, PAL.glass);
  for (const x of [-1.43, -0.48, 0.48, 1.43]) p.box(0.07, 1.26, 0.26, x, 0.91, -0.11, c, 0.012);
  for (const y of [1.3, 1.72]) p.box(2.86, 0.03, 0.24, 0, y, -0.12, lift(c, 1.12), 0.006);
  const rand = seeded(44);
  const glass = [PAL.emerald, PAL.copper, PAL.oxblood, PAL.teal, PAL.mustard, PAL.navy];
  for (const y of [0.91, 1.33, 1.75])
    for (let i = 0; i < 24; i++) {
      const x = -1.34 + i * 0.1165;
      if (Math.abs(Math.abs(x) - 0.48) < 0.075 || rand() < 0.12) continue;
      const h = 0.16 + rand() * 0.06;
      const col = glass[Math.floor(rand() * glass.length)] as string;
      p.cyl(0.03, 0.032, h, x, y, -0.12, col, 8);
      p.cyl(0.011, 0.018, 0.07, x, y + h, -0.12, col, 8);
    }
  p.box(2.98, 0.1, 0.36, 0, 2.16, -0.07, shade(c, 0.9), 0.014);
  p.box(3.02, 0.05, 0.42, 0, 2.25, -0.04, lift(c, 1.12), 0.016);
  return p;
};

export const MANOR_MODELS: Record<string, ModelBuilder> = {
  grandRug,
  woolRug,
  galleryRunner,
  wingChair,
  carverChair,
  oakStool,
  tavernStool,
  oakPew,
  chaiseLongue,
  refectoryTable,
  councilTable,
  partnersDesk,
  writingDesk,
  workbench,
  dressingTable,
  chessTable,
  oakBookcase,
  oakSideboard,
  armoire,
  blanketChest,
  foldingScreen,
  barCounter,
  backBar,
};
