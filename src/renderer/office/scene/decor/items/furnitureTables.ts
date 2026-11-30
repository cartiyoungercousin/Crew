// Furniture: side tables and coffee tables.

import { PAL, ball, box, cyl, ellipsoid, lathe, part, ring, soft, tones, type ProcBuilder } from './kit';
import { around, disc, glassMaterial, rod } from './furnitureParts';

const INK = '#3A2E28';

/** A round pedestal table */
const pedestalTable: ProcBuilder = (ctx) => {
  const g = part('pedestalTable');
  const w = tones(ctx, { main: PAL.wood, dark: PAL.woodDark, light: PAL.woodLight });
  lathe(
    g,
    [
      [0.001, 0],
      [0.2, 0],
      [0.21, 0.014],
      [0.19, 0.034],
      [0.1, 0.06],
      [0.05, 0.1],
      [0.04, 0.14],
      [0.06, 0.19],
      [0.036, 0.25],
      [0.04, 0.34],
      [0.066, 0.4],
      [0.08, 0.46],
      [0.001, 0.46],
    ],
    w.dark,
    0,
    0,
    0,
    24,
  );
  // the apron and the top
  cyl(g, 0.2, 0.2, 0.05, w.main, 0, 0.485, 0, 24);
  cyl(g, 0.255, 0.255, 0.03, w.light, 0, 0.525, 0, 28);
  ring(g, 0.253, 0.015, w.main, 0, 0.526, 0);
  disc(g, 0.2, 0.2, 0.004, w.dark, 0, 0.54, 0, 28);
  disc(g, 0.19, 0.19, 0.006, w.light, 0, 0.54, 0, 28);
  ball(g, 0.012, PAL.brass, 0, 0.55, 0, 8);
  return { group: g };
};

const drumTable: ProcBuilder = (ctx) => {
  const g = part('drumTable');
  const w = tones(ctx, { main: '#9A6B47', dark: '#6E4A33', light: '#C9A26B' });
  const R = 0.215;
  cyl(g, R + 0.02, R + 0.02, 0.03, w.dark, 0, 0.015, 0, 24);
  cyl(g, R, R, 0.44, w.main, 0, 0.25, 0, 24);
  // brass bands at foot and shoulder, with studs round them
  for (const y of [0.07, 0.43]) {
    cyl(g, R + 0.006, R + 0.006, 0.026, PAL.brass, 0, y, 0, 24);
    around(16, (a) => {
      const s = box(g, 0.017, 0.017, 0.012, PAL.brass, Math.sin(a) * (R + 0.008), y, Math.cos(a) * (R + 0.008));
      s.rotation.y = a;
    });
  }
  // the lacing: a zig-zag of cord from band to band
  around(14, (a) => {
    for (const dir of [-1, 1]) {
      const holder = part('lace', g);
      holder.position.set(Math.sin(a) * (R + 0.004), 0.25, Math.cos(a) * (R + 0.004));
      holder.rotation.y = a;
      const lace = box(holder, 0.012, 0.31, 0.006, w.light, 0, 0, 0);
      lace.rotation.z = dir * 0.2;
      lace.position.x = dir * 0.012;
    }
  });
  // the lid, with a rim and a darker leather inset
  cyl(g, 0.245, 0.245, 0.034, w.light, 0, 0.481, 0, 28);
  ring(g, 0.244, 0.014, w.main, 0, 0.484, 0);
  disc(g, 0.205, 0.205, 0.006, w.dark, 0, 0.498, 0, 28);
  return { group: g };
};

const nestingTables: ProcBuilder = (ctx) => {
  const g = part('nestingTables');
  const w = tones(ctx, { main: PAL.wood, dark: PAL.woodDark, light: PAL.woodLight });
  const brass = PAL.brass;
  const table = (cx: number, cz: number, s: number, h: number, colour: string): void => {
    soft(g, s, 0.026, s, 0.012, colour, cx, h - 0.013, cz);
    const o = s / 2 - 0.035;
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) rod(g, [cx + sx * o, h - 0.02, cz + sz * o], [cx + sx * (o + 0.02), 0, cz + sz * (o + 0.02)], 0.011, brass);
    // a thin brass band under the top
    box(g, s - 0.06, 0.012, s - 0.06, brass, cx, h - 0.032, cz);
  };
  table(-0.26, -0.06, 0.3, 0.56, w.light);
  table(0.04, 0.06, 0.27, 0.46, w.main);
  table(0.29, -0.04, 0.24, 0.37, w.dark);
  return { group: g };
};

const coffeeRoundGlass: ProcBuilder = (ctx) => {
  const g = part('coffeeRoundGlass');
  const w = tones(ctx, { main: PAL.wood, dark: PAL.woodDark, light: PAL.woodLight });
  const brass = PAL.brass;
  const topY = 0.41;
  const R = 0.36;
  // the glass and its brass rim
  cyl(g, R, R, 0.012, glassMaterial(), 0, topY, 0, 36);
  ring(g, R, 0.011, brass, 0, topY - 0.001, 0);
  // legs
  around(
    3,
    (a) => {
      const s = Math.sin(a);
      const c = Math.cos(a);
      rod(g, [s * 0.3, topY - 0.01, c * 0.3], [s * 0.35, 0.0, c * 0.35], 0.017, brass);
      ball(g, 0.019, brass, s * 0.35, 0.012, c * 0.35, 8);
    },
    0.5,
  );
  // the shelf, held on a brass ring
  ring(g, 0.285, 0.008, brass, 0, 0.14, 0);
  cyl(g, 0.3, 0.3, 0.022, w.main, 0, 0.14 - 0.011 + 0.011, 0, 28);
  cyl(g, 0.3, 0.3, 0.006, w.dark, 0, 0.14 - 0.013, 0, 28);
  // on the shelf, seen through the glass: two books and a bowl
  box(g, 0.2, 0.032, 0.15, '#6C7F96', -0.06, 0.162 + 0.016, 0.04);
  box(g, 0.17, 0.03, 0.13, '#C97B55', -0.05, 0.162 + 0.047, 0.04);
  lathe(
    g,
    [
      [0.001, 0],
      [0.03, 0],
      [0.065, 0.045],
      [0.07, 0.05],
      [0.06, 0.05],
    ],
    '#F6EEDC',
    0.14,
    0.152,
    -0.06,
    14,
  );
  return { group: g };
};

const trunkTable: ProcBuilder = (ctx) => {
  const g = part('trunkTable');
  const w = tones(ctx, { main: '#9A6B47', dark: '#6E4A33', light: '#B98660' });
  const metal = '#4A4A4C';
  const brass = PAL.brass;
  const W = 0.98;
  const D = 0.58;
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) box(g, 0.07, 0.04, 0.07, w.dark, sx * 0.43, 0.02, sz * 0.24);
  box(g, W, 0.29, D, w.main, 0, 0.185, 0);
  // plank lines along the front and the right side
  for (const y of [0.12, 0.2, 0.28]) {
    box(g, W, 0.006, 0.004, w.dark, 0, y, D / 2 + 0.001);
    box(g, 0.004, 0.006, D, w.dark, W / 2 + 0.001, y, 0);
  }
  // the lid: a plank slab a little wider, with a lighter top
  box(g, W + 0.02, 0.07, D + 0.02, w.dark, 0, 0.365, 0);
  box(g, W + 0.012, 0.03, D + 0.012, w.light, 0, 0.405, 0);
  // corners and straps in dark metal
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      box(g, 0.07, 0.12, 0.07, metal, sx * (W / 2 - 0.026), 0.1, sz * (D / 2 - 0.026));
      box(g, 0.07, 0.07, 0.07, metal, sx * (W / 2 - 0.026), 0.37, sz * (D / 2 - 0.026));
    }
  for (const x of [-0.27, 0.27]) {
    box(g, 0.05, 0.3, 0.008, metal, x, 0.19, D / 2 + 0.004);
    box(g, 0.05, 0.008, D + 0.03, metal, x, 0.422, 0);
  }
  // the lock plate and keyhole, and a handle on each end
  box(g, 0.07, 0.09, 0.012, brass, 0, 0.3, D / 2 + 0.014);
  box(g, 0.012, 0.03, 0.014, INK, 0, 0.3, D / 2 + 0.017);
  for (const sx of [-1, 1]) {
    ring(g, 0.04, 0.007, brass, sx * (W / 2 + 0.015), 0.2, 0, 0).rotation.set(0, Math.PI / 2, 0);
    box(g, 0.02, 0.03, 0.05, brass, sx * (W / 2 + 0.006), 0.2 + 0.045, 0);
  }
  return { group: g };
};

const stumpTable: ProcBuilder = (ctx) => {
  const g = part('stumpTable');
  const w = tones(ctx, { main: PAL.wood, dark: PAL.woodDark, light: PAL.woodLight });
  const bark = '#6B4A33';
  const barkDark = '#4E3626';
  lathe(
    g,
    [
      [0.001, 0],
      [0.33, 0],
      [0.3, 0.05],
      [0.285, 0.12],
      [0.28, 0.26],
      [0.296, 0.35],
      [0.3, 0.394],
      [0.001, 0.394],
    ],
    bark,
    0,
    0,
    0,
    18,
  );
  // roots flaring at the foot and ridges of bark
  around(
    5,
    (a) => {
      const r = 0.27;
      const root = ellipsoid(g, 0.08, 0.05, 0.045, bark, Math.sin(a) * r, 0.05, Math.cos(a) * r, 8);
      root.rotation.y = a + Math.PI / 2;
    },
    0.3,
  );
  around(
    14,
    (a, i) => {
      const r = 0.29 + (i % 3) * 0.004;
      const rid = box(g, 0.026, 0.25 + (i % 4) * 0.025, 0.02, barkDark, Math.sin(a) * r, 0.24 + (i % 2) * 0.03, Math.cos(a) * r);
      rid.rotation.y = a;
    },
    0.2,
  );
  // the sawn top, with a lip of bark and growth rings
  cyl(g, 0.3, 0.3, 0.012, w.light, 0, 0.394, 0, 28);
  for (const [r, c] of [
    [0.27, w.main],
    [0.2, w.main],
    [0.13, w.main],
    [0.065, w.main],
  ] as const)
    lathe(g, [[r + 0.006, 0], [r - 0.006, 0]], c, 0, 0.401, 0, 40);
  lathe(g, [[0.298, 0], [0.285, 0]], barkDark, 0, 0.401, 0, 32);
  ball(g, 0.012, w.dark, 0.02, 0.404, 0.01, 8);
  return { group: g };
};

export const FURNITURE_TABLE_BUILDERS: Readonly<Record<string, ProcBuilder>> = {
  pedestalTable,
  drumTable,
  nestingTables,
  coffeeRoundGlass,
  trunkTable,
  stumpTable,
};
