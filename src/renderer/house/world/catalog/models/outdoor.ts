import { PAL, Piece, glow, seeded, shade } from '../kit';
import type { ModelBuilder } from '../registry';

/** Where the gadgets draw on these pieces (item frame, metres) */
export const OUTDOOR_POINTS = {
  fountain: {
    bowls: [
      { y: 0.42, r: 0.66 },
      { y: 0.98, r: 0.36 },
      { y: 1.38, r: 0.18 },
    ],
    spout: 1.62,
  },
  hotTub: { y: 0.82, r: 0.86 },
  grill: { x: -0.12, y: 0.86, z: 0.1 },
} as const;

const hammock: ModelBuilder = () => {
  const p = new Piece();
  const wood = PAL.oak;
  // the stand: a long base and two curved arms
  p.box(2.9, 0.08, 0.1, 0, 0, 0, wood, 0.02);
  for (const s of [-1, 1]) {
    p.box(0.1, 0.06, 1.1, s * 1.35, 0, 0, wood, 0.02);
    p.tube(
      [
        [s * 1.3, 0.06, 0],
        [s * 1.38, 0.7, 0],
        [s * 1.28, 1.25, 0],
        [s * 1.16, 1.36, 0],
      ],
      0.045,
      wood,
      false,
      14,
    );
  }
  // the bed of the hammock: a sagging striped sling held by ropes, a spreader bar at each end
  const stripes = [PAL.coral, PAL.cream, PAL.teal, PAL.cream];
  const sag = (x: number): number => 0.62 + (x / 0.95) ** 2 * 0.28;
  for (let i = 0; i < 12; i++) {
    const x0 = -0.95 + (i / 12) * 1.9;
    const x1 = -0.95 + ((i + 1) / 12) * 1.9;
    const y0 = sag(x0);
    const y1 = sag(x1);
    const len = Math.hypot(x1 - x0, y1 - y0);
    p.box(
      len + 0.01,
      0.025,
      0.9,
      (x0 + x1) / 2,
      (y0 + y1) / 2 - 0.012,
      0,
      stripes[Math.floor(i / 1.5) % 4] as string,
      0.008,
      { rz: Math.atan2(y1 - y0, x1 - x0) },
    );
  }
  for (const s of [-1, 1]) {
    p.rodZ(0.02, 0.95, s * 0.97, sag(0.95) + 0.01, 0, PAL.walnut, 8);
    for (const z of [-0.4, 0, 0.4])
      p.tube(
        [
          [s * 0.97, sag(0.95), z],
          [s * 1.16, 1.34, 0],
        ],
        0.006,
        PAL.cream,
        false,
        4,
      );
  }
  p.box(0.42, 0.1, 0.26, -0.55, sag(0.55) + 0.02, 0, PAL.butter, 0.04, { rz: 0.25 });
  return p;
};

const pergola: ModelBuilder = () => {
  const p = new Piece();
  const wood = PAL.oak;
  // posts, beams and rafters
  for (const x of [-1.4, 1.4])
    for (const z of [-1.4, 1.4]) {
      p.box(0.12, 2.5, 0.12, x, 0, z, wood, 0.02);
      p.box(0.2, 0.08, 0.2, x, 0, z, PAL.granite, 0.02);
    }
  for (const z of [-1.4, 1.4]) p.box(3.0, 0.14, 0.08, 0, 2.38, z, wood, 0.015);
  for (let k = 0; k < 7; k++)
    p.box(0.06, 0.1, 3.1, -1.38 + k * 0.46, 2.5, 0, shade(wood, 0.92), 0.012);
  // festoon lights strung between the beams
  for (const x of [-0.92, 0, 0.92]) {
    const pts: [number, number, number][] = [];
    for (let i = 0; i <= 8; i++) {
      const t = i / 8;
      pts.push([x, 2.36 - Math.sin(t * Math.PI) * 0.22, -1.38 + t * 2.76]);
    }
    p.tube(pts, 0.005, PAL.ink, false, 24);
    for (let i = 1; i < 8; i++)
      p.ball(0.03, pts[i]![0], pts[i]![1] - 0.04, pts[i]![2], glow('#FFD98A'), [1, 1.2, 1], 8);
  }
  // the outdoor sofa and coffee table under it, a rug
  p.box(2.2, 0.01, 1.4, 0, 0, 0.1, PAL.sand, 0.004);
  p.box(2.1, 0.3, 0.8, 0, 0.08, -0.85, PAL.slate, 0.03);
  for (const x of [-0.7, 0, 0.7]) p.box(0.68, 0.12, 0.68, x, 0.38, -0.8, PAL.cream, 0.05);
  p.box(2.1, 0.42, 0.16, 0, 0.38, -1.2, PAL.slate, 0.04);
  for (const x of [-0.6, 0.6])
    p.box(0.5, 0.42, 0.14, x, 0.48, -1.08, PAL.cream, 0.06, { rx: -0.12 });
  for (const s of [-1, 1]) p.box(0.14, 0.52, 0.8, s * 1.05, 0.08, -0.85, PAL.slate, 0.03);
  p.box(0.9, 0.06, 0.5, 0, 0.38, 0.25, wood, 0.015);
  for (const x of [-0.4, 0.4]) for (const z of [0.05, 0.45]) p.box(0.05, 0.38, 0.05, x, 0, z, wood);
  p.cyl(0.06, 0.05, 0.12, 0.2, 0.44, 0.25, PAL.terracotta, 10);
  p.ball(0.08, 0.2, 0.6, 0.25, PAL.leaf, [1, 0.8, 1], 8);
  return p;
};

const fountain: ModelBuilder = () => {
  const p = new Piece();
  const st = PAL.stone;
  const [b0, b1, b2] = OUTDOOR_POINTS.fountain.bowls;
  // the basin: a low round wall with a lip, the water floor
  p.lathe(
    [
      [0.7, 0],
      [0.74, 0.02],
      [0.74, 0.4],
      [0.76, 0.42],
      [0.76, 0.48],
      [0.68, 0.48],
      [0.68, 0.1],
      [0.001, 0.1],
    ],
    0,
    0,
    0,
    st,
    32,
  );
  p.cyl(b0.r, b0.r, 0.01, 0, b0.y - 0.06, 0, shade(PAL.water, 0.85), 28);
  // the column and the two upper bowls
  p.lathe(
    [
      [0.14, 0.1],
      [0.1, 0.3],
      [0.08, 0.6],
      [0.12, 0.85],
      [b1.r, b1.y - 0.02],
      [b1.r + 0.02, b1.y + 0.04],
      [b1.r - 0.03, b1.y + 0.04],
      [0.001, b1.y - 0.04],
    ],
    0,
    0,
    0,
    st,
    28,
  );
  p.lathe(
    [
      [0.05, b1.y],
      [0.05, 1.22],
      [0.07, 1.28],
      [b2.r, b2.y - 0.02],
      [b2.r + 0.015, b2.y + 0.03],
      [b2.r - 0.02, b2.y + 0.03],
      [0.001, b2.y - 0.02],
    ],
    0,
    0,
    0,
    shade(st, 1.05),
    24,
  );
  p.cyl(0.025, 0.035, 0.2, 0, b2.y, 0, st, 10);
  p.ball(0.04, 0, OUTDOOR_POINTS.fountain.spout, 0, st, [1, 1.3, 1], 10);
  // moss at the foot and a few stones
  const rand = seeded(61);
  for (let i = 0; i < 9; i++) {
    const a = rand() * Math.PI * 2;
    p.ball(
      0.04 + rand() * 0.03,
      Math.sin(a) * 0.68,
      0.035,
      Math.cos(a) * 0.68,
      i % 2 ? PAL.moss : PAL.granite,
      [1.3, 0.6, 1.1],
      8,
    );
  }
  return p;
};

/** A garden gnome at (x, z) with a hat colour, holding a lantern or a spade */
function gnome(p: Piece, x: number, z: number, hat: string, s: number, yaw: number): void {
  const g = new Piece();
  g.cyl(0.07, 0.08, 0.12, 0, 0, 0, PAL.navy, 12);
  g.ball(0.075, 0, 0.15, 0, PAL.navy, [1, 0.8, 0.9], 12);
  g.box(0.13, 0.025, 0.11, 0, 0.11, 0, PAL.walnut, 0.006);
  g.ball(0.055, 0, 0.23, 0.01, PAL.blush, [1, 1, 1], 12);
  g.cone(0.07, 0.07, 0, 0.17, 0.05, PAL.white, 10, { rx: 0.3 });
  g.ball(0.016, 0, 0.23, 0.065, PAL.rose, [1, 1, 1], 6);
  g.cone(0.065, 0.18, 0, 0.26, 0, hat, 12, { rx: -0.15 });
  g.ball(0.02, 0.06, 0.15, 0.04, PAL.blush, [1, 1, 1], 6);
  g.cyl(0.006, 0.006, 0.12, 0.08, 0.06, 0.06, PAL.walnut, 4);
  g.box(0.04, 0.05, 0.01, 0.08, 0.02, 0.06, PAL.steel, 0.004);
  g.group.scale.setScalar(s);
  p.addGroup(g.group, x, 0, z, yaw);
}

const gnomeSet: ModelBuilder = () => {
  const p = new Piece();
  gnome(p, -0.24, 0.02, PAL.red, 1.2, 0.3);
  gnome(p, 0.06, -0.08, PAL.leaf, 1.4, 0);
  gnome(p, 0.28, 0.08, PAL.butter, 1.05, -0.4);
  p.ball(0.06, 0.02, 0.02, 0.16, PAL.granite, [1.4, 0.6, 1], 8);
  return p;
};

const hotTub: ModelBuilder = () => {
  const p = new Piece();
  const cedar = PAL.oak;
  const t = OUTDOOR_POINTS.hotTub;
  // staves round the tub, two steel bands, the rim
  for (let k = 0; k < 28; k++) {
    const a = (k / 28) * Math.PI * 2;
    p.box(
      0.19,
      0.86,
      0.06,
      Math.sin(a) * 0.9,
      0,
      Math.cos(a) * 0.9,
      k % 2 ? cedar : shade(cedar, 0.92),
      0.01,
      { ry: a },
    );
  }
  for (const y of [0.2, 0.65]) p.ring(0.935, 0.012, 0, y, 0, PAL.charcoal, { rx: Math.PI / 2 });
  p.ring(0.9, 0.05, 0, 0.88, 0, shade(cedar, 0.85), { rx: Math.PI / 2 });
  // the water and the bench inside
  p.cyl(t.r, t.r, 0.02, 0, t.y - 0.02, 0, shade(PAL.water, 0.9), 32);
  p.ring(0.7, 0.07, 0, t.y - 0.1, 0, shade(cedar, 0.8), { rx: Math.PI / 2 });
  // two steps up the side
  p.box(0.8, 0.22, 0.32, 0, 0, 1.0, cedar, 0.02);
  p.box(0.8, 0.22, 0.2, 0, 0.22, 0.92, cedar, 0.02);
  // a towel and a pair of drinks on the rim
  p.box(0.3, 0.04, 0.16, -0.6, 0.9, -0.5, PAL.white, 0.02, { ry: 0.8 });
  for (const s of [0, 1])
    p.cyl(0.03, 0.025, 0.1, 0.55 + s * 0.08, 0.92, -0.62, glow(s ? '#FFB36B' : '#9FE0C8'), 10);
  return p;
};

const festoonPosts: ModelBuilder = () => {
  const p = new Piece();
  for (const s of [-1, 1]) {
    p.box(0.1, 2.45, 0.1, s * 1.42, 0, 0, PAL.charcoal, 0.015);
    p.box(0.22, 0.1, 0.22, s * 1.42, 0, 0, PAL.granite, 0.03);
    p.ball(0.04, s * 1.42, 2.48, 0, PAL.charcoal, [1, 1, 1], 8);
  }
  const pts: [number, number, number][] = [];
  for (let i = 0; i <= 12; i++) {
    const t = i / 12;
    pts.push([-1.42 + t * 2.84, 2.36 - Math.sin(t * Math.PI) * 0.42, 0]);
  }
  p.tube(pts, 0.006, PAL.ink, false, 30);
  for (let i = 1; i < 12; i++) {
    p.cyl(0.008, 0.008, 0.04, pts[i]![0], pts[i]![1] - 0.045, 0, PAL.ink, 6);
    p.ball(0.035, pts[i]![0], pts[i]![1] - 0.08, 0, glow('#FFD98A'), [1, 1.25, 1], 10);
  }
  return p;
};

function adirondack(p: Piece, x: number, c: string): void {
  const ch = new Piece();
  for (const s of [-1, 1]) {
    ch.box(0.05, 0.08, 0.78, s * 0.3, 0.26, 0.0, c, 0.01, { rx: 0.18 });
    ch.box(0.05, 0.54, 0.05, s * 0.3, 0, 0.3, c, 0.01);
    ch.box(0.1, 0.03, 0.62, s * 0.34, 0.56, 0.06, c, 0.008);
    ch.box(0.05, 0.4, 0.05, s * 0.3, 0, -0.25, c, 0.01);
  }
  for (let k = 0; k < 6; k++)
    ch.box(0.62, 0.025, 0.08, 0, 0.33 - k * 0.012, 0.25 - k * 0.1, c, 0.006);
  for (let k = 0; k < 5; k++) {
    const a = (k - 2) * 0.1;
    ch.box(0.08, 0.72, 0.025, (k - 2) * 0.12, 0.32, -0.3, c, 0.008, { rx: -0.32, rz: -a });
  }
  ch.box(0.62, 0.05, 0.04, 0, 0.75, -0.42, c, 0.01, { rx: -0.32 });
  p.addGroup(ch.group, x, 0, 0);
}

const adirondackPair: ModelBuilder = (ctx) => {
  const p = new Piece();
  const c = ctx.swatch(PAL.white);
  adirondack(p, -0.48, c);
  adirondack(p, 0.48, c);
  // a little round table between them? a drinks crate on the grass in front instead
  p.box(0.22, 0.16, 0.16, 0, 0, 0.36, PAL.oak, 0.01);
  for (const s of [-1, 1]) p.cyl(0.025, 0.022, 0.09, s * 0.05, 0.16, 0.36, glow('#FFC46B'), 8);
  return p;
};

const birdbath: ModelBuilder = () => {
  const p = new Piece();
  p.lathe(
    [
      [0.16, 0],
      [0.17, 0.04],
      [0.1, 0.1],
      [0.07, 0.4],
      [0.06, 0.62],
      [0.1, 0.7],
      [0.24, 0.76],
      [0.25, 0.82],
      [0.21, 0.82],
      [0.001, 0.77],
    ],
    0,
    0,
    0,
    PAL.stone,
    26,
  );
  p.cyl(0.2, 0.2, 0.01, 0, 0.79, 0, PAL.water, 22);
  // a little bird on the rim
  p.ball(0.035, 0.18, 0.86, 0.08, PAL.sky, [1.3, 1, 1], 8);
  p.ball(0.022, 0.21, 0.9, 0.09, PAL.sky, [1, 1, 1], 8);
  p.cone(0.008, 0.02, 0.23, 0.9, 0.095, PAL.orange, 5, { rz: -Math.PI / 2 });
  return p;
};

const kettleGrill: ModelBuilder = () => {
  const p = new Piece();
  const g = OUTDOOR_POINTS.grill;
  // three legs with two wheels, the ash catcher, the bowl, the domed lid hinged open behind
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI * 2 + 0.3;
    p.tube(
      [
        [g.x + Math.sin(a) * 0.27, 0.05, g.z + Math.cos(a) * 0.27],
        [g.x + Math.sin(a) * 0.16, 0.62, g.z + Math.cos(a) * 0.16],
      ],
      0.016,
      PAL.chrome,
      false,
      4,
    );
  }
  p.wheel(0.06, 0.04, g.x - 0.26, 0.06, g.z - 0.1, PAL.charcoal);
  p.cyl(0.13, 0.11, 0.04, g.x, 0.28, g.z, PAL.chrome, 16);
  p.shell(0.3, g.x, 0.84, g.z, PAL.ink, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2, [1, 0.85, 1]);
  p.ring(0.3, 0.012, g.x, 0.84, g.z, PAL.chrome, { rx: Math.PI / 2 });
  p.cyl(0.28, 0.28, 0.01, g.x, g.y, g.z, PAL.steel, 24);
  for (let k = -5; k <= 5; k++)
    p.box(
      0.54 * Math.cos(Math.asin(Math.min(0.99, Math.abs(k) / 5.5))),
      0.008,
      0.008,
      g.x,
      g.y + 0.012,
      g.z + k * 0.05,
      PAL.charcoal,
    );
  // the lid, swung up and back
  const lid = new Piece();
  lid.shell(0.3, 0, 0, 0, PAL.ink, 0, Math.PI * 2, 0, Math.PI / 2, [1, 0.8, 1]);
  lid.cyl(0.05, 0.05, 0.03, 0, 0.24, 0, PAL.chrome, 12);
  lid.group.position.set(g.x, 0.9, g.z - 0.32);
  lid.group.rotation.x = -1.25;
  p.group.add(lid.group);
  // the side shelf with tongs and a plate
  p.box(0.32, 0.03, 0.34, 0.33, 0.78, g.z, PAL.oak, 0.008);
  p.tube(
    [
      [0.18, 0.62, g.z],
      [0.45, 0.78, g.z],
    ],
    0.012,
    PAL.chrome,
    false,
    4,
  );
  p.cyl(0.1, 0.09, 0.015, 0.33, 0.81, g.z + 0.05, PAL.white, 18);
  p.box(0.22, 0.012, 0.03, 0.36, 0.82, g.z - 0.1, PAL.chrome, 0.004, { ry: 0.2 });
  return p;
};

export const firePit: ModelBuilder = () => {
  const p = new Piece();
  p.cyl(0.4, 0.46, 0.05, 0, 0, 0, PAL.slate, 20);
  const stones = 13;
  for (let i = 0; i < stones; i++) {
    const a = (i / stones) * Math.PI * 2;
    const r = 0.105 + ((i * 5) % 4) * 0.008;
    const h = 0.75 + ((i * 3) % 4) * 0.07;
    p.ball(
      r,
      Math.cos(a) * 0.44,
      r * h * 0.85,
      Math.sin(a) * 0.38,
      i % 3 === 1 ? PAL.stone : PAL.granite,
      [1, h, 1],
      7,
    );
  }
  // three courses, the top one shorter: bark, and the pale cut wood at the ends
  for (const [k, len] of [0.56, 0.5, 0.38].entries())
    for (const s of [-1, 1]) {
      const y = 0.1 + k * 0.095;
      const lay = (r: number, l: number, paint: string): void =>
        void (k % 2
          ? p.rodZ(r, l, s * 0.13, y, 0, paint, 9)
          : p.rod(r, l, 0, y, s * 0.13, paint, 9));
      lay(0.052, len, PAL.darkWood);
      lay(0.04, len + 0.012, PAL.oak);
    }
  return p;
};

export const OUTDOOR_MODELS: Record<string, ModelBuilder> = {
  hammock,
  pergola,
  fountain,
  gnomeSet,
  hotTub,
  festoonPosts,
  adirondackPair,
  birdbath,
  kettleGrill,
};
