// Furniture: seating.

import {
  PAL,
  ball,
  box,
  cyl,
  darken,
  ellipsoid,
  lathe,
  lighten,
  mix,
  part,
  ring,
  soft,
  tones,
  tube,
  type ProcBuilder,
} from './kit';
import { around, band, rod } from './furnitureParts';

const beanbag: ProcBuilder = (ctx) => {
  const g = part('beanbag');
  const c = tones(ctx, { main: '#C97A5D', dark: '#A35C42', light: '#DA9C85' });
  ellipsoid(g, 0.39, 0.17, 0.38, c.dark, 0, 0.17, 0, 18);
  ellipsoid(g, 0.34, 0.19, 0.31, c.main, 0, 0.23, -0.04, 18);
  ellipsoid(g, 0.26, 0.17, 0.21, c.main, 0, 0.26, -0.16, 16);
  // the seam where the two fabrics meet, and a slouch of lighter cloth on the seat
  ring(g, 0.318, 0.011, c.light, 0, 0.215, 0.0);
  ellipsoid(g, 0.2, 0.05, 0.17, c.light, 0, 0.37, 0.03, 12);
  // the carry loop at the back
  tube(
    g,
    [
      [-0.07, 0.4, -0.2],
      [-0.07, 0.465, -0.2],
      [0.07, 0.465, -0.2],
      [0.07, 0.4, -0.2],
    ],
    0.012,
    c.dark,
    14,
  );
  return { group: g };
};

const STOOL_CUSHION: Readonly<Record<string, string>> = {
  terracotta: '#C97A5D',
  sage: '#8FA68A',
  mustard: '#D1A64A',
  slate: '#6C7F96',
};

const stoolCushion: ProcBuilder = (ctx) => {
  const g = part('stoolCushion');
  const cushion = STOOL_CUSHION[ctx.look ?? 'terracotta'] ?? '#C97A5D';
  const wood = PAL.wood;
  const dark = PAL.woodDark;
  const seatY = 0.33;
  around(
    4,
    (a) => {
      rod(g, [Math.sin(a) * 0.15, seatY, Math.cos(a) * 0.15], [Math.sin(a) * 0.215, 0, Math.cos(a) * 0.215], 0.02, wood);
    },
    Math.PI / 4,
  );
  // a ring brace between the legs, and the seat board
  ring(g, 0.19, 0.012, dark, 0, 0.16, 0);
  cyl(g, 0.225, 0.225, 0.035, PAL.woodLight, 0, seatY + 0.0175, 0, 24);
  cyl(g, 0.23, 0.23, 0.012, dark, 0, seatY + 0.006, 0, 24);
  // the cushion: a turned pad with piping round its waist
  lathe(
    g,
    [
      [0.001, 0],
      [0.2, 0],
      [0.226, 0.014],
      [0.232, 0.04],
      [0.218, 0.068],
      [0.12, 0.08],
      [0.001, 0.082],
    ],
    cushion,
    0,
    seatY + 0.035,
    0,
    24,
  );
  ring(g, 0.231, 0.007, darken(cushion, 0.28), 0, seatY + 0.075, 0);
  ball(g, 0.014, darken(cushion, 0.28), 0, seatY + 0.118, 0, 8);
  return { group: g };
};

/** A tufted leather ottoman */
const ottomanTufted: ProcBuilder = (ctx) => {
  const g = part('ottomanTufted');
  const c = tones(ctx, { main: '#9E5F3E', dark: '#6E3F29', light: '#B97C57' });
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) cyl(g, 0.034, 0.022, 0.1, PAL.woodDark, sx * 0.235, 0.05, sz * 0.235, 10);
  soft(g, 0.62, 0.28, 0.62, 0.08, c.main, 0, 0.24, 0);
  // the piping at the waist and the padded top
  soft(g, 0.632, 0.022, 0.632, 0.011, c.dark, 0, 0.255, 0);
  soft(g, 0.58, 0.07, 0.58, 0.03, c.light, 0, 0.405, 0);
  const topY = 0.44;
  const seam = (ax: number, az: number, bx: number, bz: number): void => {
    const len = Math.hypot(bx - ax, bz - az);
    const s = box(g, 0.01, 0.004, len, c.dark, (ax + bx) / 2, topY + 0.002, (az + bz) / 2);
    s.rotation.y = Math.atan2(bx - ax, bz - az);
  };
  const p = 0.18;
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) seam(0, 0, sx * p, sz * p);
  seam(-p, 0, 0, p);
  seam(0, p, p, 0);
  seam(p, 0, 0, -p);
  seam(0, -p, -p, 0);
  const buttons: [number, number][] = [
    [0, 0],
    [p, p],
    [-p, p],
    [p, -p],
    [-p, -p],
    [p, 0],
    [-p, 0],
    [0, p],
    [0, -p],
  ];
  for (const [x, z] of buttons) ball(g, 0.017, c.dark, x, topY - 0.001, z, 8);
  return { group: g };
};

// A slatted rocking chair
const rockingChair: ProcBuilder = (ctx) => {
  const g = part('rockingChair');
  const w = tones(ctx, { main: PAL.wood, dark: PAL.woodDark, light: PAL.woodLight });
  const rockerY = (z: number): number => 0.024 + 0.1 * (z / 0.38) ** 2;
  for (const sx of [-1, 1]) {
    const x = sx * 0.265;
    // the rocker: a long shallow arc, curling up at both ends
    const pts: [number, number, number][] = [];
    for (let i = 0; i <= 8; i++) {
      const z = -0.38 + (i / 8) * 0.76;
      pts.push([x, rockerY(z), z]);
    }
    tube(g, pts, 0.019, w.dark, 24);
    // front leg up to the arm, back leg curving up into the back post
    tube(g, [[x, rockerY(0.2), 0.2], [x, 0.34, 0.2], [x, 0.64, 0.21]], 0.019, w.main, 8);
    tube(
      g,
      [
        [x, rockerY(-0.18), -0.18],
        [x, 0.42, -0.2],
        [x * 0.96, 0.72, -0.27],
        [x * 0.92, 1.0, -0.33],
      ],
      0.021,
      w.main,
      14,
    );
    ball(g, 0.03, w.dark, x * 0.92, 1.02, -0.33, 8);
    // the arm
    box(g, 0.06, 0.03, 0.56, w.light, x * 1.01, 0.655, -0.04);
  }
  // seat board, cross rails, slats
  box(g, 0.56, 0.035, 0.46, w.light, 0, 0.42, 0);
  box(g, 0.5, 0.03, 0.03, w.dark, 0, 0.3, 0.2);
  box(g, 0.5, 0.03, 0.03, w.dark, 0, 0.3, -0.19);
  for (const [y, h] of [
    [0.72, 0.05],
    [0.81, 0.05],
    [0.9, 0.05],
    [0.99, 0.07],
  ] as const) {
    const z = -0.2 - (y - 0.42) * 0.113;
    box(g, 0.5, h, 0.022, w.main, 0, y, z);
  }
  // the cushion and the back pad, in sage, and a terracotta throw over the left arm
  soft(g, 0.5, 0.07, 0.44, 0.03, '#8FA68A', 0, 0.475, 0.0);
  const pad = soft(g, 0.4, 0.3, 0.07, 0.03, mix('#8FA68A', '#FFFFFF', 0.2), 0, 0.66, -0.235);
  pad.rotation.x = -0.18;
  soft(g, 0.085, 0.05, 0.34, 0.02, '#C97A5D', -0.265, 0.69, -0.04);
  soft(g, 0.085, 0.26, 0.04, 0.02, '#C97A5D', -0.265, 0.56, 0.17);
  return { group: g };
};

/** An egg-shaped pod chair: an open rattan shell on a trumpet stand, lined and cushioned inside */
const podChair: ProcBuilder = (ctx) => {
  const g = part('podChair');
  const c = tones(ctx, { main: '#C97A5D', dark: '#A35C42', light: '#DA9C85' });
  const shell = ctx.tone ? mix(c.light, '#C9A26B', 0.6) : '#CDAE7C';
  const shellDark = darken(shell, 0.2);
  const stand = '#4A4A4C';
  // the stand: a weighted foot, a slim stem and a collar under the shell
  lathe(
    g,
    [
      [0.001, 0],
      [0.27, 0],
      [0.27, 0.014],
      [0.22, 0.03],
      [0.1, 0.07],
      [0.05, 0.16],
      [0.042, 0.3],
      [0.07, 0.34],
      [0.001, 0.34],
    ],
    stand,
    0,
    0,
    0,
    24,
  );
  const yc = 0.76;
  const a = 0.4;
  const b = 0.36;
  const th = 0.022;
  const tmax = 1.75;
  const N = 12;
  const outer: [number, number][] = [];
  for (let i = 0; i <= N; i++) {
    const t = (i / N) * tmax;
    outer.push([Math.max(0.001, a * Math.sin(t)), b * (1 - Math.cos(t))]);
  }
  const rimH = b * (1 - Math.cos(tmax));
  const inner: [number, number][] = [];
  for (let i = N; i >= 0; i--) {
    const t = (i / N) * tmax;
    inner.push([Math.max(0.001, (a - th) * Math.sin(t)), b - (b - th) * Math.cos(t)]);
  }
  const lining: [number, number][] = [];
  for (let i = 0; i <= N; i++) {
    const t = (i / N) * tmax;
    lining.push([Math.max(0.001, (a - th - 0.012) * Math.sin(t)), b - (b - th - 0.012) * Math.cos(t)]);
  }
  const tilt = part('tilt', g);
  tilt.position.set(0, yc, 0.02);
  tilt.rotation.x = -0.4;
  const shellMesh = lathe(tilt, [...outer, ...inner], shell, 0, 0, 0, 28);
  shellMesh.rotation.x = Math.PI / 2;
  shellMesh.position.z = -b;
  const lin = lathe(tilt, lining, c.dark, 0, 0, 0, 28);
  lin.rotation.x = Math.PI / 2;
  lin.position.z = -b;
  void rimH;
  // woven bands round the outside of the shell
  for (const t of [0.7, 1.15, 1.6]) {
    const r = a * Math.sin(t) + 0.004;
    band(tilt, r, 0.016, shellDark, 0, 0, -b + b * (1 - Math.cos(t)), 28).rotation.x = Math.PI / 2;
  }
  // the rim and the cushions inside
  const rimR = a * Math.sin(tmax) - 0.004;
  ring(tilt, rimR, 0.022, shellDark, 0, 0, -b + rimH, 0);
  ellipsoid(tilt, 0.27, 0.3, 0.07, c.main, 0, 0.03, -0.23, 16);
  ellipsoid(tilt, 0.28, 0.085, 0.25, c.light, 0, -0.27, 0.0, 16);
  // the collar joins the stem to the shell
  cyl(g, 0.075, 0.07, 0.05, stand, 0, 0.365, 0, 12);
  return { group: g };
};

const papasanChair: ProcBuilder = (ctx) => {
  const g = part('papasanChair');
  const c = tones(ctx, { main: '#C97A5D', dark: '#A35C42', light: '#DA9C85' });
  const rattan = '#C9A26B';
  const rattanDark = '#9A7442';
  const frame = PAL.woodDark;
  const a = 0.45;
  const D = 0.26;
  const y0 = 0.3;
  const Rc = (a * a + D * D) / (2 * D);
  const phi = Math.asin(a / Rc);
  const bowl: [number, number][] = [];
  const N = 12;
  for (let i = 0; i <= N; i++) {
    const p = (i / N) * phi;
    bowl.push([Math.max(0.001, Rc * Math.sin(p)), Rc * (1 - Math.cos(p))]);
  }
  lathe(g, bowl, rattan, 0, y0, 0, 28);
  // woven bands round the bowl and the rim
  for (const f of [0.35, 0.6, 0.85]) {
    const p = f * phi;
    band(g, Rc * Math.sin(p) + 0.004, 0.016, rattanDark, 0, y0 + Rc * (1 - Math.cos(p)), 0, 28);
  }
  ring(g, a + 0.01, 0.024, rattanDark, 0, y0 + D, 0);
  // the base ring and four bowed legs up to the rim
  ring(g, 0.3, 0.024, frame, 0, 0.024, 0);
  around(
    4,
    (ang) => {
      const s = Math.sin(ang);
      const k = Math.cos(ang);
      tube(
        g,
        [
          [s * 0.3, 0.024, k * 0.3],
          [s * 0.37, 0.2, k * 0.37],
          [s * 0.43, 0.4, k * 0.43],
          [s * (a + 0.01), y0 + D - 0.02, k * (a + 0.01)],
        ],
        0.022,
        frame,
        14,
      );
    },
    Math.PI / 4,
  );
  // the cushion: follows the bowl, rolls over the rim and dips in the middle
  const cs = 0.014;
  const pEnd = Math.asin((a - 0.09) / (Rc - cs));
  const cush: [number, number][] = [];
  for (let i = 0; i <= 8; i++) {
    const p = (i / 8) * pEnd;
    cush.push([Math.max(0.001, (Rc - cs) * Math.sin(p)), y0 + cs + (Rc - cs) * (1 - Math.cos(p))]);
  }
  const rx = (Rc - cs) * Math.sin(pEnd);
  const hy = y0 + cs + (Rc - cs) * (1 - Math.cos(pEnd));
  cush.push([rx + 0.03, hy + 0.035], [rx + 0.035, hy + 0.09], [rx + 0.005, hy + 0.135]);
  cush.push([rx * 0.75, hy + 0.12], [rx * 0.45, hy + 0.04], [rx * 0.2, y0 + 0.17], [0.001, y0 + 0.165]);
  lathe(g, cush, c.main, 0, 0, 0, 28);
  ring(g, rx + 0.03, 0.008, c.dark, 0, hy + 0.04, 0);
  // a lighter seat pad lying in the dip, with a button in its middle
  ellipsoid(g, rx * 0.66, 0.035, rx * 0.66, c.light, 0, y0 + 0.17, 0, 18);
  ball(g, 0.016, c.dark, 0, y0 + 0.2, 0, 8);
  return { group: g };
};

const wingbackChair: ProcBuilder = (ctx) => {
  const g = part('wingbackChair');
  const c = tones(ctx, { main: '#8FA68A', dark: '#6E856A', light: '#AFC2AB' });
  const leg = PAL.woodDark;
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) cyl(g, 0.038, 0.022, 0.13, leg, sx * 0.3, 0.065, sz * 0.27, 10);
  soft(g, 0.74, 0.2, 0.72, 0.05, c.main, 0, 0.22, 0.0);
  box(g, 0.76, 0.03, 0.74, c.dark, 0, 0.145, 0.0);
  // seat cushion and the back with its wings
  soft(g, 0.6, 0.11, 0.56, 0.05, c.light, 0, 0.38, 0.06);
  soft(g, 0.64, 0.8, 0.14, 0.06, c.main, 0, 0.71, -0.3);
  const crest = cyl(g, 0.07, 0.07, 0.64, c.main, 0, 1.09, -0.3, 12);
  crest.rotation.z = Math.PI / 2;
  for (const sx of [-1, 1]) {
    box(g, 0.1, 0.6, 0.36, c.main, sx * 0.34, 0.82, -0.14);
    // rolled arm: a panel with a roll on top
    box(g, 0.1, 0.3, 0.64, c.main, sx * 0.335, 0.4, 0.0);
    const roll = cyl(g, 0.065, 0.065, 0.66, c.main, sx * 0.335, 0.58, 0.0, 12);
    roll.rotation.x = Math.PI / 2;
    ball(g, 0.065, c.dark, sx * 0.335, 0.58, 0.33, 10);
    // nail heads along the wing and the arm front
    for (let k = 0; k < 6; k++) box(g, 0.02, 0.02, 0.012, PAL.brass, sx * 0.34, 0.6 + k * 0.085, 0.04);
    for (let k = 0; k < 4; k++) box(g, 0.012, 0.02, 0.02, PAL.brass, sx * 0.389, 0.32 + k * 0.05, 0.3);
  }
  const back = soft(g, 0.46, 0.36, 0.1, 0.05, lighten(c.light, 0.15), 0, 0.68, -0.2);
  back.rotation.x = -0.14;
  return { group: g };
};

export const FURNITURE_SEATING_BUILDERS: Readonly<Record<string, ProcBuilder>> = {
  beanbag,
  stoolCushion,
  ottomanTufted,
  rockingChair,
  podChair,
  papasanChair,
  wingbackChair,
};
