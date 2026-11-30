// Art, sculpture, rugs, plants and the seasonal pieces.

import { PAL, Piece, WALL_FACE, glow, seeded, shade } from '../kit';
import type { ModelBuilder } from '../registry';

const Z = WALL_FACE;

function pot(
  p: Piece,
  r: number,
  h: number,
  x: number,
  z: number,
  color: string = PAL.terracotta,
): void {
  p.lathe(
    [
      [r * 0.7, 0],
      [r * 0.78, 0.01],
      [r * 0.92, h * 0.8],
      [r * 1.02, h * 0.82],
      [r * 1.02, h],
      [r * 0.9, h],
      [0.001, h * 0.92],
    ],
    x,
    0,
    z,
    color,
    18,
  );
  p.cyl(r * 0.88, r * 0.88, 0.01, x, h * 0.9, z, PAL.soil, 16);
}

function leaf(
  p: Piece,
  x: number,
  y: number,
  z: number,
  len: number,
  yaw: number,
  tilt: number,
  color: string,
): void {
  p.ball(
    len / 2,
    x + Math.sin(yaw) * len * 0.45,
    y,
    z + Math.cos(yaw) * len * 0.45,
    color,
    [0.55, 0.08, 1],
    10,
  ).rotation.set(tilt, yaw, 0, 'YXZ');
}

const abstractCanvas: ModelBuilder = (ctx) => {
  const p = new Piece();
  const v = ctx.variant ?? 'sunset';
  const sets: Record<string, string[]> = {
    sunset: [PAL.coral, PAL.butter, PAL.rose, PAL.plum],
    ocean: [PAL.teal, PAL.sky, PAL.navy, PAL.cream],
    meadow: [PAL.sage, PAL.butter, PAL.leaf, PAL.cream],
  };
  const c = sets[v] ?? (sets.sunset as string[]);
  p.box(1.24, 0.9, 0.04, 0, 0, Z + 0.02, PAL.white, 0.006);
  p.box(1.18, 0.38, 0.012, 0, 0.48, Z + 0.042, c[0] as string);
  p.box(0.7, 0.36, 0.012, -0.22, 0.06, Z + 0.042, c[1] as string);
  p.box(0.42, 0.36, 0.012, 0.36, 0.06, Z + 0.042, c[2] as string);
  p.cyl(0.13, 0.13, 0.012, 0.3, 0.6, Z + 0.05, c[3] as string, 24, { rx: Math.PI / 2 });
  p.box(0.62, 0.025, 0.012, -0.1, 0.43, Z + 0.05, c[3] as string, 0, { rz: 0.1 });
  return p;
};

const galleryTrio: ModelBuilder = () => {
  const p = new Piece();
  const frames: [number, number, number, string, string][] = [
    [-0.55, 0.36, 0.46, PAL.sky, PAL.leaf],
    [0, 0.46, 0.6, PAL.blush, PAL.coral],
    [0.55, 0.36, 0.46, PAL.mint, PAL.teal],
  ];
  frames.forEach(([x, w, h, a, b], i) => {
    const y = (0.6 - h) / 2;
    p.box(w, h, 0.03, x, y, Z + 0.015, i === 1 ? PAL.brass : PAL.ink, 0.006);
    p.box(w - 0.06, h - 0.06, 0.008, x, y + 0.03, Z + 0.032, PAL.white);
    p.box(w - 0.14, h - 0.14, 0.006, x, y + 0.07, Z + 0.038, a);
    if (i === 1) p.cyl(0.08, 0.08, 0.006, x, y + 0.34, Z + 0.042, b, 18, { rx: Math.PI / 2 });
    else {
      p.cone(0.1, 0.16, x - 0.04, y + 0.07, Z + 0.042, b, 3, { rx: 0 });
      p.cone(0.07, 0.11, x + 0.07, y + 0.07, Z + 0.043, shade(b, 0.8), 3);
    }
  });
  return p;
};

const marbleBust: ModelBuilder = () => {
  const p = new Piece();
  // the fluted plinth
  p.box(0.44, 0.06, 0.44, 0, 0, 0, PAL.marble, 0.01);
  p.cyl(0.16, 0.18, 0.92, 0, 0.06, 0, PAL.marble, 16);
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * Math.PI * 2;
    p.box(
      0.02,
      0.86,
      0.02,
      Math.sin(a) * 0.17,
      0.09,
      Math.cos(a) * 0.17,
      shade(PAL.marble, 0.9),
      0.008,
      { ry: a },
    );
  }
  p.box(0.42, 0.06, 0.42, 0, 0.98, 0, PAL.marble, 0.01);
  // the bust: base, shoulders, neck, head with a bun, nose and brow
  p.cyl(0.08, 0.1, 0.06, 0, 1.04, 0, PAL.marble, 14);
  p.ball(0.17, 0, 1.18, 0, PAL.marble, [1.2, 0.55, 0.7], 16);
  p.cyl(0.05, 0.055, 0.12, 0, 1.22, 0.0, PAL.marble, 12);
  p.ball(0.1, 0, 1.42, 0.01, PAL.marble, [0.9, 1.15, 1], 16);
  p.ball(0.06, 0, 1.47, -0.08, shade(PAL.marble, 0.94), [1, 0.9, 0.9], 12);
  p.box(0.02, 0.05, 0.03, 0, 1.39, 0.1, PAL.marble, 0.008, { rx: -0.3 });
  p.box(0.12, 0.012, 0.02, 0, 1.45, 0.09, shade(PAL.marble, 0.92), 0.004);
  return p;
};

const ribbonSculpture: ModelBuilder = (ctx) => {
  const p = new Piece();
  const c = ctx.swatch(PAL.copper);
  p.box(0.6, 0.18, 0.6, 0, 0, 0, PAL.granite, 0.03);
  const pts: [number, number, number][] = [];
  for (let i = 0; i <= 28; i++) {
    const t = i / 28;
    const a = t * Math.PI * 3.2;
    pts.push([
      Math.sin(a) * 0.22 * (1 - t * 0.3),
      0.2 + t * 1.25,
      Math.cos(a) * 0.2 * (1 - t * 0.3),
    ]);
  }
  p.tube(pts, 0.035, c, false, 80);
  p.ball(
    0.06,
    pts[pts.length - 1]![0],
    pts[pts.length - 1]![1],
    pts[pts.length - 1]![2],
    c,
    [1, 1, 1],
    12,
  );
  return p;
};

const persianRug: ModelBuilder = (ctx) => {
  const p = new Piece();
  const c = ctx.swatch(PAL.oxblood);
  const inner = shade(c, 1.35);
  p.box(2.5, 0.012, 1.75, 0, 0, 0, c, 0.004);
  p.box(2.22, 0.014, 1.47, 0, 0, 0, PAL.cream);
  p.box(2.1, 0.016, 1.35, 0, 0, 0, inner);
  p.cyl(0.42, 0.42, 0.018, 0, 0, 0, c, 8);
  p.cyl(0.3, 0.3, 0.02, 0, 0, 0, PAL.cream, 8);
  p.cyl(0.14, 0.14, 0.022, 0, 0, 0, PAL.mustard, 8);
  for (const [x, z] of [
    [-0.85, -0.5],
    [0.85, -0.5],
    [-0.85, 0.5],
    [0.85, 0.5],
  ] as const)
    p.cyl(0.14, 0.14, 0.018, x, 0, z, c, 4);
  // fringes at the two short ends
  for (const s of [-1, 1])
    for (let k = 0; k < 14; k++)
      p.box(0.02, 0.006, 0.05, s * 1.265, 0, -0.78 + k * 0.12, PAL.cream, 0, { ry: Math.PI / 2 });
  return p;
};

const shagRug: ModelBuilder = (ctx) => {
  const p = new Piece();
  const c = ctx.swatch(PAL.linen);
  p.cyl(0.86, 0.87, 0.02, 0, 0, 0, c, 40);
  const rand = seeded(17);
  // tufts: a scatter of soft lumps over the pile
  for (let i = 0; i < 60; i++) {
    const r = Math.sqrt(rand()) * 0.8;
    const a = rand() * Math.PI * 2;
    p.ball(
      0.06,
      Math.sin(a) * r,
      0.02,
      Math.cos(a) * r,
      i % 3 ? c : shade(c, 0.93),
      [1, 0.35, 1],
      6,
    );
  }
  return p;
};

const monstera: ModelBuilder = () => {
  const p = new Piece();
  pot(p, 0.22, 0.34, 0, 0);
  const rand = seeded(23);
  for (let i = 0; i < 9; i++) {
    const yaw = (i / 9) * Math.PI * 2 + rand() * 0.4;
    const h = 0.55 + rand() * 0.5;
    const out = 0.08 + rand() * 0.1;
    const tip: [number, number, number] = [Math.sin(yaw) * out, h, Math.cos(yaw) * out];
    p.tube([[0, 0.32, 0], [tip[0] * 0.5, h * 0.7, tip[2] * 0.5], tip], 0.008, PAL.moss, false, 8);
    const len = 0.28 + rand() * 0.08;
    const c = i % 2 ? PAL.leaf : PAL.emerald;
    leaf(p, tip[0], tip[1], tip[2], len, yaw, -0.35 - rand() * 0.3, c);
    // the splits: two notches cut as darker slivers across the leaf
    leaf(
      p,
      tip[0] + Math.sin(yaw) * 0.04,
      tip[1] + 0.012,
      tip[2] + Math.cos(yaw) * 0.04,
      len * 0.5,
      yaw + 0.5,
      -0.45,
      shade(c, 0.75),
    );
  }
  return p;
};

const oliveTree: ModelBuilder = () => {
  const p = new Piece();
  p.box(0.56, 0.48, 0.56, 0, 0, 0, PAL.stone, 0.04);
  p.box(0.48, 0.02, 0.48, 0, 0.47, 0, PAL.soil);
  p.tube(
    [
      [0, 0.45, 0],
      [0.04, 0.9, 0.02],
      [-0.03, 1.3, -0.02],
      [0.02, 1.55, 0],
    ],
    0.04,
    PAL.granite,
    false,
    14,
  );
  p.tube(
    [
      [0.0, 1.1, 0],
      [0.18, 1.35, 0.05],
      [0.26, 1.55, 0.08],
    ],
    0.022,
    PAL.granite,
    false,
    10,
  );
  p.tube(
    [
      [0.0, 1.2, 0],
      [-0.2, 1.45, -0.04],
      [-0.26, 1.62, -0.1],
    ],
    0.02,
    PAL.granite,
    false,
    10,
  );
  const rand = seeded(41);
  const sage = PAL.sage;
  for (let i = 0; i < 16; i++) {
    const a = rand() * Math.PI * 2;
    const r = 0.1 + rand() * 0.24;
    p.ball(
      0.12 + rand() * 0.06,
      Math.sin(a) * r,
      1.45 + rand() * 0.42,
      Math.cos(a) * r,
      i % 3 ? sage : shade(sage, 0.85),
      [1, 0.75, 1],
      8,
    );
  }
  for (let i = 0; i < 6; i++)
    p.ball(
      0.018,
      -0.25 + rand() * 0.5,
      1.45 + rand() * 0.35,
      0.2 + rand() * 0.05,
      PAL.plum,
      [1, 1.2, 1],
      6,
    );
  return p;
};

const bonsai: ModelBuilder = () => {
  const p = new Piece();
  // the stand
  p.box(0.44, 0.04, 0.44, 0, 0.58, 0, PAL.darkWood, 0.01);
  for (const x of [-0.18, 0.18])
    for (const z of [-0.18, 0.18]) p.box(0.04, 0.58, 0.04, x, 0, z, PAL.darkWood, 0.008);
  p.box(0.4, 0.03, 0.4, 0, 0.15, 0, PAL.darkWood, 0.005);
  // the shallow tray, the trunk and the cloud pads
  p.box(0.36, 0.07, 0.24, 0, 0.62, 0, PAL.slate, 0.015);
  p.box(0.32, 0.01, 0.2, 0, 0.69, 0, PAL.moss);
  p.tube(
    [
      [-0.05, 0.69, 0],
      [0.04, 0.76, 0.01],
      [0.0, 0.82, 0],
      [-0.08, 0.86, 0],
      [0.06, 0.9, 0],
    ],
    0.022,
    PAL.walnut,
    false,
    12,
  );
  for (const [x, y, z, r] of [
    [-0.1, 0.86, 0.02, 0.07],
    [0.08, 0.9, -0.02, 0.08],
    [0.0, 0.93, 0.03, 0.06],
    [0.13, 0.83, 0.04, 0.05],
  ] as const)
    p.ball(r, x, y, z, PAL.emerald, [1.4, 0.55, 1.1], 10);
  return p;
};

const holidayTree: ModelBuilder = () => {
  const p = new Piece();
  // the stand and the trunk
  p.cyl(0.24, 0.28, 0.16, 0, 0, 0, PAL.oxblood, 16);
  p.cyl(0.05, 0.05, 0.3, 0, 0.12, 0, PAL.walnut, 8);
  // tiers of boughs
  const tiers = [
    [0.48, 0.55, 0.3],
    [0.4, 0.5, 0.72],
    [0.31, 0.45, 1.1],
    [0.22, 0.4, 1.44],
  ] as const;
  tiers.forEach(([r, h, y], i) => p.cone(r, h, 0, y, 0, i % 2 ? PAL.emerald : PAL.moss, 14));
  p.cone(0.12, 0.3, 0, 1.72, 0, PAL.emerald, 12);
  // baubles and warm bulbs round the tiers, a star on top
  const rand = seeded(29);
  const balls = [PAL.red, PAL.brass, PAL.sky, PAL.white];
  tiers.forEach(([r, h, y]) => {
    for (let k = 0; k < 7; k++) {
      const a = (k / 7) * Math.PI * 2 + rand();
      const t = 0.2 + rand() * 0.25;
      const rr = r * (1 - t) + 0.01;
      p.ball(
        0.035,
        Math.sin(a) * rr,
        y + h * t,
        Math.cos(a) * rr,
        balls[k % balls.length] as string,
        [1, 1, 1],
        8,
      );
      const b = a + 0.4;
      const tb = 0.1 + rand() * 0.4;
      p.ball(
        0.018,
        Math.sin(b) * (r * (1 - tb) + 0.012),
        y + h * tb,
        Math.cos(b) * (r * (1 - tb) + 0.012),
        glow('#FFD98A'),
        [1, 1, 1],
        6,
      );
    }
  });
  p.cone(0.07, 0.1, 0, 1.98, 0, glow('#FFE07A'), 5, { rz: 0 });
  p.cone(0.07, 0.08, 0, 2.08, 0, glow('#FFE07A'), 5, { rx: Math.PI });
  // presents under it
  for (const [x, z, w, c] of [
    [-0.32, 0.3, 0.2, PAL.red],
    [0.3, 0.26, 0.16, PAL.sky],
    [0.05, 0.42, 0.14, PAL.butter],
  ] as const) {
    p.box(w, w * 0.8, w, x, 0, z, c, 0.01);
    p.box(w + 0.004, w * 0.8 + 0.004, 0.025, x, 0, z, PAL.white);
  }
  return p;
};

const pumpkinTrio: ModelBuilder = () => {
  const p = new Piece();
  const one = (x: number, z: number, r: number, c: string): void => {
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      p.ball(
        r * 0.55,
        x + Math.sin(a) * r * 0.45,
        r * 0.75,
        z + Math.cos(a) * r * 0.45,
        k % 2 ? c : shade(c, 0.9),
        [0.8, 1.05, 0.8],
        10,
      );
    }
    p.cyl(r * 0.08, r * 0.12, r * 0.3, x, r * 1.4, z, PAL.moss, 6, { rz: 0.2 });
  };
  one(-0.18, 0.02, 0.17, PAL.orange);
  one(0.18, -0.06, 0.13, PAL.butter);
  one(0.12, 0.14, 0.09, PAL.cream);
  return p;
};

const snowman: ModelBuilder = () => {
  const p = new Piece();
  p.ball(0.32, 0, 0.28, 0, PAL.snow, [1, 0.9, 1], 18);
  p.ball(0.23, 0, 0.72, 0, PAL.snow, [1, 0.95, 1], 16);
  p.ball(0.16, 0, 1.06, 0, PAL.snow, [1, 1, 1], 16);
  for (const y of [0.62, 0.74, 0.86]) p.ball(0.022, 0, y, 0.215, PAL.ink, [1, 1, 1], 6);
  for (const x of [-0.05, 0.05]) p.ball(0.018, x, 1.1, 0.145, PAL.ink, [1, 1, 1], 6);
  p.cone(0.025, 0.14, 0, 1.06, 0.15, PAL.orange, 8, { rx: Math.PI / 2 });
  // scarf and hat
  p.ring(0.15, 0.04, 0, 0.92, 0, PAL.red, { rx: Math.PI / 2 });
  p.box(0.08, 0.22, 0.03, 0.08, 0.72, 0.16, PAL.red, 0.01, { rz: 0.15 });
  p.cyl(0.17, 0.17, 0.02, 0, 1.18, 0, PAL.ink, 18);
  p.cyl(0.1, 0.11, 0.18, 0, 1.2, 0, PAL.ink, 16);
  p.cyl(0.111, 0.111, 0.035, 0, 1.22, 0, PAL.red, 16);
  // twig arms
  for (const s of [-1, 1])
    p.tube(
      [
        [s * 0.2, 0.78, 0],
        [s * 0.38, 0.92, 0.02],
        [s * 0.46, 1.02, 0],
      ],
      0.012,
      PAL.walnut,
      false,
      8,
    );
  return p;
};

const neonSign: ModelBuilder = (ctx) => {
  const p = new Piece();
  const c = ctx.swatch(PAL.pink);
  p.box(0.96, 0.46, 0.02, 0, 0.02, Z + 0.01, glow('#22252C', 'screen'));
  for (const [x, y] of [
    [-0.42, 0.42],
    [0.42, 0.42],
    [-0.42, 0.06],
    [0.42, 0.06],
  ] as const)
    p.cyl(0.012, 0.012, 0.04, x, y, Z + 0.02, PAL.chrome, 6, { rx: Math.PI / 2 });
  const wave: [number, number, number][] = [];
  for (let i = 0; i <= 24; i++) {
    const t = i / 24;
    wave.push([-0.36 + t * 0.72, 0.25 + Math.sin(t * Math.PI * 3) * 0.1, Z + 0.05]);
  }
  p.tube(wave, 0.016, glow(c), false, 60);
  p.tube(
    wave.map(([x, y, z]) => [x, y - 0.1, z] as [number, number, number]),
    0.01,
    glow(shade(c, 1.3)),
    false,
    60,
  );
  return p;
};

export const DECOR_MODELS: Record<string, ModelBuilder> = {
  abstractCanvas,
  galleryTrio,
  marbleBust,
  ribbonSculpture,
  persianRug,
  shagRug,
  monstera,
  oliveTree,
  bonsai,
  holidayTree,
  pumpkinTrio,
  snowman,
  neonSign,
};
