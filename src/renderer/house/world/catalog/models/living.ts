import { PAL, Piece, glow, inside, seeded, shade } from '../kit';
import type { ModelBuilder } from '../registry';

export const LIVING_POINTS = {
  aquarium: { x0: -0.68, x1: 0.68, y0: 0.86, y1: 1.32, z0: -0.17, z1: 0.17 },
  fire: { x: 0, y: 0.17, z: 0.05, w: 0.7 },
  pendulum: { x: 0, y: 1.42, z: 0.19 },
  /** The piano's keyboard middle */
  keys: { x: 0, y: 0.8, z: 0.68 },
} as const;

const BOOKS = [
  PAL.oxblood,
  PAL.navy,
  PAL.emerald,
  PAL.mustard,
  PAL.cream,
  PAL.teal,
  PAL.plum,
  PAL.sand,
  PAL.rose,
  PAL.denim,
];

export function bookRow(
  p: Piece,
  x0: number,
  x1: number,
  y: number,
  zBack: number,
  depth: number,
  maxH: number,
  rand: () => number,
): void {
  let x = x0 + 0.01;
  while (x < x1 - 0.04) {
    if (rand() < 0.08) {
      x += 0.06 + rand() * 0.08;
      continue;
    }
    const t = 0.025 + rand() * 0.035;
    if (x + t > x1 - 0.01) break;
    const h = maxH * (0.72 + rand() * 0.28);
    const color = BOOKS[Math.floor(rand() * BOOKS.length)] as string;
    const lean = rand() < 0.07 && x + t + 0.1 < x1 ? 0.22 : 0;
    p.box(
      t,
      h,
      depth * (0.8 + rand() * 0.2),
      x + t / 2 + (lean ? 0.06 : 0),
      y,
      zBack + depth / 2,
      color,
      0,
      lean ? { rz: -lean } : undefined,
    );
    x += t + 0.003 + (lean ? 0.12 : 0);
  }
}

const chesterfieldSofa: ModelBuilder = (ctx) => {
  const p = new Piece();
  const c = ctx.swatch(PAL.oxblood);
  const dark = shade(c, 0.7);
  // turned feet and a wooden plinth
  for (const x of [-1.0, 1.0])
    for (const z of [-0.38, 0.38]) p.cyl(0.035, 0.028, 0.08, x, 0, z, PAL.darkWood, 10);
  p.box(2.16, 0.05, 0.9, 0, 0.07, 0, PAL.darkWood, 0.015);
  // the body: seat deck, three cushions, a tufted back and two rolled arms
  p.box(1.84, 0.2, 0.84, 0, 0.11, 0.02, c, 0.04);
  for (const x of [-0.61, 0, 0.61]) p.box(0.6, 0.13, 0.66, x, 0.3, 0.1, c, 0.05);
  p.box(1.84, 0.44, 0.22, 0, 0.3, -0.31, c, 0.06);
  p.rod(0.1, 1.86, 0, 0.74, -0.33, c, 16);
  for (let row = 0; row < 3; row++)
    for (let i = 0; i < 9; i++)
      p.ball(
        0.014,
        -0.8 + i * 0.2 + (row % 2) * 0.1,
        0.42 + row * 0.1,
        -0.198,
        dark,
        [1, 1, 0.6],
        6,
      );
  for (const s of [-1, 1]) {
    p.box(0.2, 0.46, 0.88, s * 0.98, 0.11, 0, c, 0.05);
    p.rodZ(0.125, 0.9, s * 0.99, 0.6, 0, c, 16);
    p.cyl(0.11, 0.11, 0.02, s * 0.99, 0.6, 0.45, dark, 16, { rx: Math.PI / 2 });
    // brass nailhead trim along the arm front
    for (let k = 0; k < 6; k++)
      p.ball(0.009, s * 0.99 + s * 0.06, 0.18 + k * 0.07, 0.445, PAL.brass, [1, 1, 1], 5);
  }
  return p;
};

const eggChair: ModelBuilder = (ctx) => {
  const p = new Piece();
  const c = ctx.swatch(PAL.cream);
  const cushion = c === PAL.cream ? PAL.mustard : PAL.cream;
  // the swivel foot
  p.cyl(0.34, 0.36, 0.03, 0, 0, 0, PAL.chrome, 24);
  p.cyl(0.04, 0.05, 0.3, 0, 0.03, 0, PAL.chrome, 12);
  // the shell: open toward the front, an inner lining seen through the opening
  const gap = Math.PI * 2 * 0.3;
  const phi0 = Math.PI / 2 + gap / 2;
  p.shell(0.5, 0, 0.78, -0.04, c, phi0, Math.PI * 2 - gap, 0.12, 2.45, [1, 1.08, 0.96]);
  p.shell(
    0.485,
    0,
    0.78,
    -0.04,
    inside(shade(c, 0.88)),
    phi0,
    Math.PI * 2 - gap,
    0.12,
    2.45,
    [1, 1.08, 0.96],
  );
  // the seat and back cushions
  p.box(0.62, 0.12, 0.5, 0, 0.36, 0.08, cushion, 0.05);
  p.ball(0.26, 0, 0.75, -0.2, cushion, [1.05, 1.2, 0.45], 16);
  p.box(0.4, 0.09, 0.08, 0, 0.47, 0.36, c, 0.03);
  return p;
};

const canopyBed: ModelBuilder = (ctx) => {
  const p = new Piece();
  const drape = ctx.swatch(PAL.cream);
  const wood = PAL.walnut;
  // four posts with turned finials and the top rails
  for (const x of [-0.95, 0.95])
    for (const z of [-1.2, 1.2]) {
      p.box(0.08, 2.2, 0.08, x, 0, z, wood, 0.015);
      p.ball(0.05, x, 2.28, z, wood, [1, 1, 1], 10);
    }
  for (const z of [-1.2, 1.2]) p.box(1.98, 0.07, 0.07, 0, 2.12, z, wood, 0.01);
  for (const x of [-0.95, 0.95]) p.box(0.07, 0.07, 2.48, x, 2.12, 0, wood, 0.01);
  // the canopy cloth and its valance
  p.box(1.86, 0.03, 2.36, 0, 2.17, 0, drape, 0.01);
  for (const z of [-1.17, 1.17]) p.box(1.86, 0.2, 0.025, 0, 1.97, z, drape, 0.01);
  for (const x of [-0.92, 0.92]) p.box(0.025, 0.2, 2.36, x, 1.97, 0, drape, 0.01);
  // drapes gathered at each post, tied back with a cord
  for (const x of [-0.86, 0.86])
    for (const z of [-1.12, 1.12]) {
      p.box(0.2, 1.58, 0.07, x, 0.4, z, drape, 0.03);
      p.cyl(0.075, 0.075, 0.03, x, 1.05, z, PAL.brass, 10);
    }
  // frame, mattress, duvet, pillows, headboard
  p.box(1.86, 0.28, 2.34, 0, 0.08, 0, wood, 0.03);
  p.box(1.76, 0.22, 2.18, 0, 0.36, 0, PAL.white, 0.06);
  p.box(1.8, 0.07, 1.5, 0, 0.55, 0.36, PAL.linen, 0.03);
  p.box(1.8, 0.09, 0.3, 0, 0.55, -0.2, shade(PAL.linen, 1.25), 0.04);
  for (const x of [-0.42, 0.42]) p.ball(0.3, x, 0.66, -0.82, PAL.white, [1, 0.32, 0.55], 14);
  p.box(1.82, 1.0, 0.08, 0, 0.3, -1.15, wood, 0.03);
  p.box(1.6, 0.66, 0.05, 0, 0.5, -1.1, shade(drape, 0.92), 0.04);
  p.box(0.42, 0.06, 0.05, 0, 0.55, 1.18, PAL.brass, 0.01);
  return p;
};

const grandPiano: ModelBuilder = (ctx) => {
  const p = new Piece();
  const body = ctx.swatch(PAL.ink);
  const trim = body === PAL.ink ? PAL.charcoal : PAL.cream;
  // the classic grand outline: straight spine on the left, the bentside curving to the tail
  const outline: [number, number][] = [
    [-0.74, 0.5],
    [0.74, 0.5],
    [0.74, 0.12],
    [0.62, -0.32],
    [0.34, -0.66],
    [0.12, -0.98],
    [-0.12, -1.14],
    [-0.44, -1.16],
    [-0.66, -1.02],
    [-0.74, -0.7],
  ];
  p.slab(outline, 0.3, 0.62, body, true, 0.015);
  p.slab(
    outline.map(([x, z]) => [x * 0.95, z * 0.95 + 0.02] as [number, number]),
    0.02,
    0.92,
    PAL.walnut,
    true,
    0,
  );
  // legs with brass castors, and the lyre with its pedals
  for (const [x, z] of [
    [-0.64, 0.38],
    [0.64, 0.38],
    [-0.28, -0.98],
  ] as const) {
    p.cyl(0.055, 0.04, 0.62, x, 0, z, body, 12);
    p.ball(0.035, x, 0.03, z, PAL.brass, [1, 1, 1], 8);
  }
  p.box(0.12, 0.5, 0.05, 0, 0.1, 0.38, body, 0.01);
  for (const x of [-0.04, 0, 0.04]) p.box(0.022, 0.012, 0.09, x, 0.08, 0.44, PAL.brass, 0.004);
  // keybed, keys, cheek blocks and the fallboard
  p.box(1.5, 0.1, 0.3, 0, 0.66, 0.62, body, 0.015);
  p.box(1.32, 0.03, 0.16, 0, 0.76, 0.68, PAL.white, 0.004);
  const black = [1, 2, 4, 5, 6];
  for (let o = 0; o < 5; o++)
    for (const k of black)
      p.box(0.012, 0.02, 0.09, -0.62 + o * 0.26 + k * 0.037, 0.785, 0.64, PAL.ink, 0);
  for (const s of [-1, 1]) p.box(0.08, 0.14, 0.32, s * 0.71, 0.7, 0.62, body, 0.015);
  p.box(1.34, 0.12, 0.03, 0, 0.8, 0.55, body, 0.01);
  p.box(0.5, 0.02, 0.012, 0, 0.84, 0.565, PAL.brass, 0);
  // the music desk
  p.box(0.62, 0.22, 0.02, 0, 0.94, 0.42, trim, 0.008, { rx: -0.25 });
  // the lid, propped open on its stick (hinged along the spine)
  const lid = new Piece();
  lid.slab(
    outline.map(([x, z]) => [x + 0.74, z] as [number, number]),
    0.025,
    0,
    body,
    true,
    0.006,
  );
  lid.group.position.set(-0.74, 0.93, 0);
  lid.group.rotation.z = 0.42;
  p.group.add(lid.group);
  p.cyl(0.012, 0.012, 0.62, 0.55, 0.92, -0.35, PAL.walnut, 6, { rz: 0.32 });
  // the bench
  p.box(0.82, 0.07, 0.36, 0, 0.44, 1.02, body, 0.02);
  p.box(0.78, 0.05, 0.32, 0, 0.51, 1.02, PAL.oxblood, 0.02);
  for (const x of [-0.36, 0.36])
    for (const z of [0.88, 1.16]) p.box(0.045, 0.44, 0.045, x, 0, z, body, 0.01);
  return p;
};

const libraryWall: ModelBuilder = () => {
  const p = new Piece();
  const wood = PAL.walnut;
  const rand = seeded(7);
  const zBack = -0.24;
  const depth = 0.34;
  // carcass: back, four uprights, cornice and plinth
  p.box(3.0, 2.3, 0.03, 0, 0.05, zBack + 0.015, shade(wood, 0.82));
  for (const x of [-1.48, -0.495, 0.495, 1.48])
    p.box(0.04, 2.3, depth, x, 0.05, zBack + depth / 2, wood, 0.008);
  p.box(3.04, 0.1, depth + 0.04, 0, 0, zBack + depth / 2, shade(wood, 0.85), 0.01);
  p.box(3.06, 0.08, depth + 0.06, 0, 2.32, zBack + depth / 2, wood, 0.015);
  const shelves = [0.1, 0.5, 0.88, 1.26, 1.64, 2.0, 2.32];
  for (const y of shelves) p.box(2.96, 0.03, depth, 0, y, zBack + depth / 2, wood, 0.005);
  // books, bay by bay, with a few objects among them
  const bays: [number, number][] = [
    [-1.46, -0.515],
    [-0.475, 0.475],
    [0.515, 1.46],
  ];
  for (let s = 0; s < shelves.length - 1; s++) {
    const y = (shelves[s] as number) + 0.03;
    const room = (shelves[s + 1] as number) - y - 0.03;
    bays.forEach(([a, b], bi) => {
      if ((s + bi) % 5 === 3) {
        // an object shelf: a vase, a little stack, a globe
        bookRow(p, a, a + 0.32, y, zBack + 0.02, depth - 0.06, room, rand);
        p.lathe(
          [
            [0.05, 0],
            [0.08, 0.06],
            [0.06, 0.16],
            [0.03, 0.22],
            [0.04, 0.25],
          ],
          (a + b) / 2 + 0.1,
          y,
          zBack + 0.18,
          PAL.terracotta,
          14,
        );
        for (let k = 0; k < 3; k++)
          p.box(
            0.22,
            0.035,
            0.16,
            b - 0.16,
            y + k * 0.035,
            zBack + 0.17,
            BOOKS[(s + k) % BOOKS.length] as string,
            0.005,
          );
      } else bookRow(p, a, b, y, zBack + 0.02, depth - 0.06, room, rand);
    });
  }
  // the rolling ladder on its brass rail
  p.rod(0.012, 2.9, 0, 2.18, 0.12, PAL.brass, 8);
  for (const x of [0.62, 0.98]) p.box(0.04, 2.25, 0.04, x, 0, 0.2, PAL.oak, 0.008, { rx: -0.05 });
  for (let k = 0; k < 7; k++) {
    const y = 0.25 + k * 0.28;
    p.rod(0.014, 0.36, 0.8, y, 0.2 - y * 0.05, PAL.oak, 8);
  }
  return p;
};

const aquarium: ModelBuilder = () => {
  const p = new Piece();
  const t = LIVING_POINTS.aquarium;
  // cabinet with two doors and brass pulls
  p.box(1.5, 0.78, 0.5, 0, 0, 0, PAL.walnut, 0.02);
  for (const x of [-0.37, 0.37]) {
    p.box(0.7, 0.62, 0.02, x, 0.08, 0.25, shade(PAL.walnut, 1.1), 0.01);
    p.box(0.02, 0.12, 0.02, x + (x < 0 ? 0.3 : -0.3), 0.36, 0.265, PAL.brass, 0.005);
  }
  // the tank: frame, the lit water behind (the fish swim in front of it), sand, rocks, coral and
  // weed
  p.box(1.46, 0.04, 0.42, 0, 0.78, 0, PAL.ink, 0.008);
  p.box(1.46, 0.06, 0.42, 0, t.y1 + 0.02, 0, PAL.ink, 0.008);
  for (const x of [-0.71, 0.71])
    for (const z of [-0.19, 0.19]) p.box(0.025, t.y1 - 0.8, 0.025, x, 0.82, z, PAL.ink);
  p.box(1.4, t.y1 - 0.82, 0.02, 0, 0.82, -0.19, glow('#5FB7D8', 'screen'));
  for (const x of [-0.7, 0.7])
    p.box(0.01, t.y1 - 0.82, 0.38, x, 0.82, 0, glow('#7CC8E0', 'screen'));
  p.box(1.4, 0.05, 0.38, 0, 0.82, 0, PAL.sand, 0.02);
  p.box(1.3, 0.04, 0.03, 0, t.y1 + 0.03, 0.12, glow('#EAF7FF'));
  const rand = seeded(31);
  for (let i = 0; i < 6; i++)
    p.ball(
      0.05 + rand() * 0.05,
      -0.6 + rand() * 1.2,
      0.86,
      -0.1 + rand() * 0.2,
      PAL.granite,
      [1.3, 0.7, 1],
      8,
    );
  for (const [x, c] of [
    [-0.45, PAL.coral],
    [0.15, PAL.pink],
    [0.5, PAL.orange],
  ] as const) {
    for (let k = 0; k < 4; k++)
      p.cyl(
        0.012,
        0.02,
        0.1 + rand() * 0.12,
        x + (rand() - 0.5) * 0.1,
        0.86,
        -0.08 + (rand() - 0.5) * 0.08,
        c,
        6,
        { rz: (rand() - 0.5) * 0.8, rx: (rand() - 0.5) * 0.6 },
      );
    p.ball(0.04, x, 0.89, -0.08, c, [1.4, 0.8, 1], 8);
  }
  for (let i = 0; i < 8; i++) {
    const x = -0.65 + i * 0.18 + rand() * 0.05;
    p.box(0.02, 0.18 + rand() * 0.2, 0.01, x, 0.86, -0.15, i % 2 ? PAL.leaf : PAL.moss, 0.004, {
      rz: (rand() - 0.5) * 0.3,
    });
  }
  return p;
};

const fireplace: ModelBuilder = () => {
  const p = new Piece();
  const rand = seeded(13);
  const stones = [
    PAL.stone,
    PAL.granite,
    shade(PAL.stone, 1.12),
    shade(PAL.granite, 1.15),
    PAL.sand,
  ];
  const hole = { x0: -0.42, x1: 0.42, y1: 0.78 };
  // fieldstone courses, the firebox left open
  let y = 0.06;
  for (let row = 0; y < 1.08; row++) {
    const h = 0.12 + rand() * 0.05;
    let x = -0.86 + (row % 2) * 0.08;
    while (x < 0.86) {
      const w = Math.min(0.16 + rand() * 0.16, 0.86 - x);
      const cx = x + w / 2;
      const inHole = cx > hole.x0 - 0.02 && cx < hole.x1 + 0.02 && y < hole.y1;
      if (!inHole && w > 0.04)
        p.box(
          w - 0.012,
          h - 0.012,
          0.5 + rand() * 0.04,
          cx,
          y,
          -0.08 + rand() * 0.02,
          stones[Math.floor(rand() * stones.length)] as string,
          0.025,
        );
      x += w;
    }
    y += h;
  }
  // the arch over the opening and the dark firebox
  p.box(0.92, 0.1, 0.52, 0, hole.y1, -0.06, PAL.granite, 0.03);
  // the firebox is a recess: a sooty back, sides and a lintel (the gadget's flames burn inside it)
  p.box(0.84, 0.72, 0.04, 0, 0.06, -0.3, PAL.ink);
  for (const s of [-1, 1]) p.box(0.04, 0.72, 0.42, s * 0.42, 0.06, -0.1, PAL.charcoal);
  p.box(0.84, 0.04, 0.42, 0, 0.74, -0.1, PAL.ink);
  p.box(0.86, 0.05, 0.5, 0, 0.06, -0.06, PAL.charcoal, 0.01);
  // hearth slab, mantel beam, chimney breast
  p.box(1.75, 0.08, 0.72, 0, 0, 0.0, PAL.granite, 0.02);
  p.box(1.72, 0.1, 0.62, 0, 1.1, -0.04, PAL.walnut, 0.02);
  p.box(1.34, 0.42, 0.42, 0, 1.2, -0.14, PAL.stone, 0.03);
  for (let k = 0; k < 4; k++) p.box(1.34, 0.008, 0.43, 0, 1.28 + k * 0.09, -0.14, PAL.granite);
  // the logs and the andirons
  p.rod(0.06, 0.62, 0, 0.2, 0.0, PAL.walnut, 10);
  p.rod(0.05, 0.55, 0, 0.27, -0.08, shade(PAL.walnut, 0.8), 10);
  for (const x of [-0.25, 0.25]) p.box(0.03, 0.12, 0.3, x, 0.11, -0.02, PAL.ink, 0.01);
  // a pair of candlesticks and a little frame on the mantel
  for (const x of [-0.7, 0.7]) {
    p.cyl(0.03, 0.04, 0.14, x, 1.2, 0.08, PAL.brass, 10);
    p.cyl(0.015, 0.015, 0.1, x, 1.34, 0.08, PAL.cream, 8);
  }
  p.box(0.22, 0.17, 0.03, 0.42, 1.2, -0.02, PAL.brass, 0.005, { rx: -0.12 });
  return p;
};

const arcLamp: ModelBuilder = () => {
  const p = new Piece();
  p.box(0.3, 0.06, 0.3, -0.45, 0, 0, PAL.marble, 0.015);
  p.tube(
    [
      [-0.45, 0.05, 0],
      [-0.42, 1.1, 0],
      [-0.25, 1.75, 0],
      [0.1, 2.0, 0],
      [0.38, 1.9, 0],
      [0.45, 1.72, 0],
    ],
    0.014,
    PAL.brass,
  );
  p.shell(0.2, 0.45, 1.54, 0, PAL.brass, 0, Math.PI * 2, 0, Math.PI / 2);
  p.shell(0.195, 0.45, 1.54, 0, inside(PAL.cream), 0, Math.PI * 2, 0, Math.PI / 2);
  p.ball(0.05, 0.45, 1.56, 0, glow('#FFE7B5'), [1, 1, 1], 10);
  return p;
};

const velvetPouf: ModelBuilder = (ctx) => {
  const p = new Piece();
  const c = ctx.swatch(PAL.rose);
  p.lathe(
    [
      [0.0, 0.02],
      [0.22, 0.02],
      [0.245, 0.08],
      [0.25, 0.3],
      [0.235, 0.38],
      [0.2, 0.41],
      [0.0, 0.42],
    ],
    0,
    0,
    0,
    c,
    24,
  );
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * Math.PI * 2;
    p.box(0.012, 0.3, 0.02, Math.sin(a) * 0.246, 0.07, Math.cos(a) * 0.246, shade(c, 0.85), 0.005, {
      ry: a,
    });
  }
  p.cyl(0.03, 0.03, 0.015, 0, 0.415, 0, shade(c, 0.75), 10);
  return p;
};

const globeBar: ModelBuilder = () => {
  const p = new Piece();
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI * 2;
    p.tube(
      [
        [Math.sin(a) * 0.3, 0, Math.cos(a) * 0.3],
        [Math.sin(a) * 0.24, 0.2, Math.cos(a) * 0.24],
        [Math.sin(a) * 0.3, 0.42, Math.cos(a) * 0.3],
      ],
      0.025,
      PAL.walnut,
      false,
      10,
    );
  }
  p.ring(0.26, 0.018, 0, 0.12, 0, PAL.walnut, { rx: Math.PI / 2 });
  p.ring(0.33, 0.02, 0, 0.44, 0, PAL.walnut, { rx: Math.PI / 2 });
  p.ball(0.3, 0, 0.66, 0, PAL.sand, [1, 1, 1], 24);
  const rand = seeded(5);
  for (let i = 0; i < 7; i++) {
    const th = 0.5 + rand() * 2.0;
    const ph = rand() * Math.PI * 2;
    p.ball(
      0.08 + rand() * 0.06,
      Math.sin(th) * Math.cos(ph) * 0.285,
      0.66 + Math.cos(th) * 0.285,
      Math.sin(th) * Math.sin(ph) * 0.285,
      PAL.terracotta,
      [1, 0.5, 1],
      8,
    );
  }
  p.ring(0.32, 0.012, 0, 0.66, 0, PAL.brass, { ry: 0.4 });
  p.ring(0.33, 0.012, 0, 0.66, 0, PAL.brass, { rx: Math.PI / 2 });
  p.cyl(0.015, 0.015, 0.06, 0, 0.96, 0, PAL.brass, 8);
  return p;
};

const grandfatherClock: ModelBuilder = () => {
  const p = new Piece();
  const w = PAL.walnut;
  p.box(0.5, 0.12, 0.4, 0, 0, 0, shade(w, 0.85), 0.02);
  p.box(0.42, 1.36, 0.32, 0, 0.12, -0.02, w, 0.02);
  // the waist door: dark glass with a brass frame (the pendulum swings behind it)
  p.box(0.26, 0.86, 0.02, 0, 0.42, 0.14, glow('#30343E', 'screen'));
  p.box(0.3, 0.9, 0.012, 0, 0.4, 0.135, PAL.brass, 0.004);
  // the hood: face, arched crown and finials
  p.box(0.48, 0.5, 0.36, 0, 1.48, -0.02, w, 0.02);
  p.cyl(0.17, 0.17, 0.02, 0, 1.73, 0.16, PAL.cream, 28, { rx: Math.PI / 2 });
  p.ring(0.175, 0.012, 0, 1.73, 0.17, PAL.brass);
  for (let h = 0; h < 12; h++) {
    const a = (h / 12) * Math.PI * 2;
    p.box(0.012, 0.03, 0.006, Math.sin(a) * 0.14, 1.715 + Math.cos(a) * 0.14, 0.175, PAL.ink, 0, {
      rz: -a,
    });
  }
  p.box(0.012, 0.1, 0.006, 0.03, 1.73, 0.18, PAL.ink, 0, { rz: -0.9 });
  p.box(0.01, 0.13, 0.006, -0.02, 1.73, 0.182, PAL.ink, 0, { rz: 2.6 });
  p.box(0.54, 0.06, 0.4, 0, 1.98, -0.02, shade(w, 0.85), 0.015);
  p.shell(0.22, 0, 2.02, -0.02, w, 0, Math.PI, 0, Math.PI / 2, [1, 0.4, 0.8]);
  for (const x of [-0.22, 0, 0.22])
    p.ball(0.03, x, x === 0 ? 2.12 : 2.06, 0.1, PAL.brass, [1, 1, 1], 8);
  return p;
};

export const LIVING_MODELS: Record<string, ModelBuilder> = {
  chesterfieldSofa,
  eggChair,
  canopyBed,
  grandPiano,
  libraryWall,
  aquarium,
  fireplace,
  arcLamp,
  velvetPouf,
  globeBar,
  grandfatherClock,
};
