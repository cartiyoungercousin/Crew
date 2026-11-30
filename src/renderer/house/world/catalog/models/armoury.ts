import { PAL, Piece, WALL_FACE, shade } from '../kit';
import type { ModelBuilder } from '../registry';
import { candle, lift } from './manor';

const suitOfArmour: ModelBuilder = () => {
  const p = new Piece();
  const st = PAL.steel;
  const hi = PAL.chrome;
  const dk = PAL.slate;
  p.box(0.6, 0.1, 0.6, 0, 0, 0, PAL.darkWood, 0.02);
  p.box(0.52, 0.04, 0.52, 0, 0.1, 0, PAL.walnut, 0.012);
  for (const s of [-1, 1]) {
    // sabaton, greave, knee, cuisse
    p.box(0.11, 0.07, 0.26, s * 0.12, 0.14, 0.05, st, 0.03);
    p.cyl(0.07, 0.052, 0.34, s * 0.12, 0.2, 0, hi, 12);
    p.ball(0.072, s * 0.12, 0.57, 0.02, dk, [1, 0.9, 1.1], 12);
    p.cyl(0.088, 0.072, 0.3, s * 0.12, 0.6, 0, st, 12);
    // pauldron, upper arm, elbow, forearm, gauntlet
    p.ball(0.12, s * 0.27, 1.38, 0, hi, [1, 0.85, 1.05], 14);
    p.cyl(0.056, 0.05, 0.24, s * 0.31, 1.12, 0, st, 10);
    p.ball(0.058, s * 0.315, 1.1, 0, dk, [1, 1, 1], 10);
    p.strut([s * 0.315, 1.08, 0.01], [s * 0.07, 0.95, 0.22], 0.085, 0.085, hi, 0.03);
    p.ball(0.052, s * 0.045, 0.94, 0.24, dk, [1, 1, 1], 10);
  }
  // tassets, waist, breastplate with its ridge, gorget and helm with a visor and a plume
  p.cyl(0.17, 0.235, 0.2, 0, 0.84, 0, st, 16);
  p.cyl(0.19, 0.165, 0.1, 0, 1.0, 0, dk, 16);
  p.ball(0.23, 0, 1.25, 0, hi, [1, 1, 0.76], 18);
  p.box(0.018, 0.3, 0.02, 0, 1.1, 0.165, st, 0.006, { rx: -0.04 });
  p.cyl(0.085, 0.12, 0.08, 0, 1.45, 0, dk, 14);
  p.ball(0.115, 0, 1.63, 0, hi, [0.92, 1.2, 1.05], 16);
  p.box(0.16, 0.022, 0.03, 0, 1.645, 0.105, PAL.ink, 0.006);
  p.cone(0.075, 0.12, 0, 1.58, 0.07, st, 10, { rx: Math.PI / 2 - 0.2 });
  p.tube(
    [
      [0, 1.75, 0.02],
      [0, 1.84, -0.04],
      [0, 1.82, -0.13],
      [0, 1.68, -0.18],
    ],
    0.032,
    PAL.oxblood,
    false,
    12,
  );
  // both hands on the grip of a great sword, point down
  p.box(0.045, 0.68, 0.014, 0, 0.14, 0.25, hi, 0.004);
  p.box(0.26, 0.03, 0.035, 0, 0.81, 0.25, PAL.brass, 0.008);
  p.cyl(0.018, 0.018, 0.18, 0, 0.84, 0.25, PAL.oxblood, 8);
  p.ball(0.028, 0, 1.04, 0.25, PAL.brass, [1, 1, 1], 8);
  return p;
};

const weaponRack: ModelBuilder = () => {
  const p = new Piece();
  const wood = PAL.walnut;
  const dark = shade(wood, 0.78);
  for (const s of [-1, 1]) {
    p.box(0.07, 1.5, 0.08, s * 0.82, 0, -0.1, wood, 0.012);
    p.box(0.08, 0.07, 0.44, s * 0.82, 0, 0, dark, 0.014);
  }
  p.box(1.7, 0.09, 0.06, 0, 1.28, -0.1, dark, 0.012);
  p.box(1.7, 0.09, 0.06, 0, 0.72, -0.1, dark, 0.012);
  p.box(1.66, 0.06, 0.32, 0, 0.12, 0, dark, 0.014);
  // halberds and a spear
  const pole = (x: number, h: number, axe: boolean): void => {
    p.cyl(0.016, 0.018, h - 0.18, x, 0.18, -0.03, PAL.oak, 8);
    p.cone(0.03, 0.18, x, h, -0.03, PAL.chrome, 6);
    if (!axe) return;
    p.box(0.15, 0.17, 0.014, x + 0.085, h - 0.2, -0.03, PAL.steel, 0.004);
    p.cone(0.04, 0.13, x - 0.01, h - 0.12, -0.03, PAL.steel, 5, { rz: Math.PI / 2 });
  };
  pole(-0.64, 1.72, true);
  pole(-0.42, 1.64, false);
  pole(-0.22, 1.72, true);
  // swords, point down in the tray
  for (const [i, x] of [0.06, 0.22, 0.38].entries()) {
    p.box(0.045, 0.84, 0.012, x, 0.2, -0.02, PAL.chrome, 0.003);
    p.box(0.18, 0.028, 0.03, x, 1.04, -0.02, PAL.brass, 0.006);
    p.cyl(0.015, 0.015, 0.15, x, 1.06, -0.02, i % 2 ? PAL.navy : PAL.oxblood, 8);
    p.ball(0.024, x, 1.23, -0.02, PAL.brass, [1, 1, 1], 8);
  }
  // two round shields leaning on the rack
  const shield = (x: number, y: number, a: string, b: string): void => {
    const q = new Piece();
    const turn = { rx: Math.PI / 2 };
    q.cyl(0.25, 0.25, 0.03, 0, 0, 0, PAL.steel, 24, turn);
    q.cyl(0.215, 0.215, 0.036, 0, 0, 0, a, 24, turn);
    q.box(0.07, 0.4, 0.01, 0, -0.2, 0.036, b, 0.003);
    q.ball(0.05, 0, 0, 0.045, PAL.brass, [1, 1, 0.6], 10);
    q.group.position.set(x, y, 0.09);
    q.group.rotation.x = -0.18;
    p.group.add(q.group);
  };
  shield(0.56, 0.44, PAL.oxblood, PAL.cream);
  shield(-0.45, 0.42, PAL.navy, PAL.butter);
  return p;
};

const candelabra: ModelBuilder = () => {
  const p = new Piece();
  const iron = PAL.charcoal;
  // three scrolled feet, a stem with brass collars, five candles on two crossed arms
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI * 2;
    const x = Math.sin(a);
    const z = Math.cos(a);
    p.tube(
      [
        [0, 0.2, 0],
        [x * 0.12, 0.16, z * 0.12],
        [x * 0.2, 0.05, z * 0.2],
        [x * 0.215, 0.025, z * 0.215],
      ],
      0.016,
      iron,
      false,
      10,
    );
    p.ball(0.024, x * 0.215, 0.024, z * 0.215, iron, [1, 1, 1], 8);
  }
  p.cyl(0.018, 0.02, 1.16, 0, 0.16, 0, iron, 10);
  for (const y of [0.42, 0.8, 1.18]) p.ball(0.036, 0, y, 0, PAL.brass, [1, 0.6, 1], 10);
  const cup = (x: number, y: number, z: number): void => {
    p.cyl(0.045, 0.02, 0.03, x, y, z, PAL.brass, 10);
    candle(p, x, y + 0.03, z, 0.14);
  };
  for (const [ax, az] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ] as const) {
    p.tube(
      [
        [0, 1.24, 0],
        [ax * 0.1, 1.2, az * 0.1],
        [ax * 0.2, 1.26, az * 0.2],
        [ax * 0.2, 1.36, az * 0.2],
      ],
      0.012,
      iron,
      false,
      10,
    );
    cup(ax * 0.2, 1.35, az * 0.2);
  }
  p.cyl(0.013, 0.013, 0.14, 0, 1.31, 0, iron, 8);
  cup(0, 1.44, 0);
  return p;
};

const armillary: ModelBuilder = () => {
  const p = new Piece();
  const b = PAL.brass;
  // a turned stand on three feet, the horizon ring on four arms and the nested circles round a
  // small earth
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI * 2 + Math.PI / 6;
    p.strut(
      [0, 0.14, 0],
      [Math.sin(a) * 0.27, 0.03, Math.cos(a) * 0.27],
      0.05,
      0.05,
      PAL.walnut,
      0.012,
    );
  }
  p.lathe(
    [
      [0.06, 0],
      [0.04, 0.06],
      [0.055, 0.2],
      [0.03, 0.36],
      [0.05, 0.42],
    ],
    0,
    0.12,
    0,
    PAL.walnut,
    14,
  );
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2;
    const x = Math.sin(a);
    const z = Math.cos(a);
    p.tube(
      [
        [x * 0.03, 0.54, z * 0.03],
        [x * 0.24, 0.6, z * 0.24],
        [x * 0.335, 0.88, z * 0.335],
      ],
      0.013,
      PAL.walnut,
      false,
      10,
    );
  }
  const y = 0.92;
  p.ring(0.34, 0.022, 0, y, 0, PAL.walnut, { rx: Math.PI / 2 });
  p.ring(0.31, 0.011, 0, y, 0, b);
  p.ring(0.31, 0.011, 0, y, 0, b, { ry: Math.PI / 2 });
  p.ring(0.3, 0.014, 0, y, 0, b, { rx: Math.PI / 2 - 0.41 });
  p.ring(0.265, 0.009, 0, y, 0, b, { rx: Math.PI / 2 + 0.41, ry: 0.3 });
  p.ring(0.22, 0.008, 0, y, 0, PAL.copper, { ry: 0.8 });
  p.ball(0.075, 0, y, 0, PAL.denim, [1, 1, 1], 16);
  p.ball(0.03, 0.17, y + 0.09, 0.05, PAL.butter, [1, 1, 1], 10);
  p.cyl(0.006, 0.006, 0.68, 0.135, y - 0.312, 0, b, 6, { rz: 0.41 });
  return p;
};

const oakBarrel: ModelBuilder = () => {
  const p = new Piece();
  const wood = PAL.oak;
  p.lathe(
    [
      [0.27, 0],
      [0.285, 0.03],
      [0.33, 0.24],
      [0.345, 0.45],
      [0.33, 0.66],
      [0.285, 0.87],
      [0.27, 0.9],
    ],
    0,
    0,
    0,
    wood,
    22,
  );
  p.cyl(0.262, 0.262, 0.012, 0, 0.885, 0, shade(wood, 0.86), 22);
  for (let i = 0; i < 5; i++)
    p.box(0.006, 0.003, 0.44, -0.16 + i * 0.08, 0.896, 0, shade(wood, 0.62));
  for (const [y, r] of [
    [0.07, 0.303],
    [0.24, 0.336],
    [0.62, 0.34],
    [0.79, 0.307],
  ] as const)
    p.cyl(r, r, 0.05, 0, y, 0, PAL.charcoal, 22);
  // staves
  for (let k = 0; k < 14; k++) {
    const a = (k / 14) * Math.PI * 2;
    const [x, z] = [Math.sin(a) * 0.342, Math.cos(a) * 0.342];
    p.box(0.008, 0.32, 0.008, x, 0.29, z, shade(wood, 0.7), 0, { ry: a });
  }
  return p;
};

const shieldTrophy: ModelBuilder = (ctx) => {
  const p = new Piece();
  const c = ctx.swatch(PAL.oxblood);
  const z = WALL_FACE;
  // two swords crossed behind a heater shield
  for (const s of [-1, 1]) {
    const q = new Piece();
    q.box(0.05, 0.78, 0.012, 0, 0.12, 0, PAL.chrome, 0.003);
    q.cone(0.035, 0.08, 0, 0.9, 0, PAL.chrome, 4);
    q.box(0.2, 0.03, 0.03, 0, 0.1, 0, PAL.brass, 0.008);
    q.cyl(0.017, 0.017, 0.15, 0, -0.04, 0, PAL.darkWood, 8);
    q.ball(0.026, 0, -0.06, 0, PAL.brass, [1, 1, 0.6], 8);
    q.group.position.set(s * 0.31, 0.17, z + 0.03 + (s > 0 ? 0.014 : 0));
    q.group.rotation.z = s * 0.72;
    p.group.add(q.group);
  }
  const heater = (k: number): [number, number][] => [
    [-0.27 * k, -0.3 * k],
    [0.27 * k, -0.3 * k],
    [0.27 * k, 0.02 * k],
    [0.2 * k, 0.2 * k],
    [0, 0.36 * k],
    [-0.2 * k, 0.2 * k],
    [-0.27 * k, 0.02 * k],
  ];
  // (a slab stood up: the outline's -z points up and its thickness toward the room)
  const plate = (k: number, depth: number, color: string, dz: number): void => {
    const m = p.slab(heater(k), depth, 0, color, false, 0.004);
    m.rotation.x = Math.PI / 2;
    m.position.set(0, 0.55, z + dz);
  };
  plate(1, 0.03, PAL.brass, 0.045);
  plate(0.9, 0.034, c, 0.047);
  p.box(0.46, 0.09, 0.012, 0, 0.58, z + 0.082, PAL.cream, 0.004);
  p.box(0.09, 0.5, 0.012, 0, 0.3, z + 0.084, PAL.cream, 0.004);
  p.ball(0.045, 0, 0.625, z + 0.09, PAL.brass, [1, 1, 0.5], 10);
  return p;
};

const wallTapestry: ModelBuilder = (ctx) => {
  const p = new Piece();
  const c = ctx.swatch(PAL.navy);
  const z = WALL_FACE;
  const gold = PAL.mustard;
  const flat = { rx: Math.PI / 2 };
  // a woven hanging on an iron rod: a border, a fruit tree with a stag and a hare under it, tassels
  // along the hem
  p.rod(0.018, 1.42, 0, 1.55, z + 0.06, PAL.charcoal, 8);
  for (const s of [-1, 1]) {
    p.ball(0.034, s * 0.705, 1.55, z + 0.06, PAL.brass, [1, 1, 1], 8);
    p.box(0.03, 0.05, 0.07, s * 0.55, 1.53, z + 0.035, PAL.charcoal, 0.006);
  }
  p.box(1.3, 1.46, 0.02, 0, 0.09, z + 0.045, c, 0.005);
  p.box(1.2, 1.36, 0.02, 0, 0.14, z + 0.047, gold);
  p.box(1.15, 1.31, 0.02, 0, 0.165, z + 0.049, shade(c, 0.78));
  p.box(1.15, 0.24, 0.02, 0, 0.165, z + 0.051, shade(PAL.moss, 0.8));
  p.box(0.07, 0.62, 0.02, 0, 0.36, z + 0.053, PAL.walnut);
  for (const [x, y, r] of [
    [0, 1.12, 0.24],
    [-0.24, 0.98, 0.17],
    [0.24, 0.98, 0.17],
    [-0.13, 1.24, 0.14],
    [0.14, 1.25, 0.14],
  ] as const)
    p.cyl(r, r, 0.012, x, y, z + 0.054, PAL.moss, 14, flat);
  for (const [x, y] of [
    [-0.25, 1.0],
    [0.05, 1.18],
    [0.27, 0.95],
    [-0.08, 1.02],
    [0.16, 1.28],
    [-0.12, 1.28],
  ] as const)
    p.cyl(0.03, 0.03, 0.014, x, y, z + 0.055, gold, 8, flat);
  // the stag
  const fig = z + 0.056;
  p.box(0.24, 0.11, 0.02, -0.32, 0.5, fig, PAL.copper, 0.003);
  for (const x of [-0.42, -0.37, -0.27, -0.22]) p.box(0.02, 0.17, 0.02, x, 0.34, fig, PAL.copper);
  p.box(0.045, 0.16, 0.02, -0.2, 0.56, fig, PAL.copper, 0.003, { rz: -0.4 });
  p.box(0.1, 0.05, 0.02, -0.13, 0.7, fig, PAL.copper, 0.003);
  for (const s of [-1, 1])
    p.box(0.012, 0.13, 0.02, -0.16 + s * 0.03, 0.74, fig, PAL.cream, 0, { rz: -s * 0.35 });
  // the hare
  p.cyl(0.07, 0.07, 0.014, 0.32, 0.38, z + 0.055, PAL.cream, 12, flat);
  p.cyl(0.042, 0.042, 0.015, 0.4, 0.46, z + 0.055, PAL.cream, 10, flat);
  for (const s of [-1, 1])
    p.box(0.016, 0.09, 0.02, 0.39 + s * 0.014, 0.49, fig, PAL.cream, 0, { rz: s * 0.16 });
  for (let k = 0; k < 9; k++) p.cyl(0.012, 0.02, 0.075, -0.6 + k * 0.15, 0.015, z + 0.045, gold, 6);
  // (the cloth hangs from the rod with its back on the wall)
  p.box(1.3, 0.03, 0.035, 0, 1.52, z + 0.0175, shade(c, 0.7));
  return p;
};

const harp: ModelBuilder = () => {
  const p = new Piece();
  const gilt = PAL.brass;
  const body = PAL.walnut;
  // the pillar, the curved neck and the slanting soundbox, with the strings between
  p.box(0.62, 0.09, 0.36, 0, 0, 0, body, 0.03);
  p.cyl(0.032, 0.04, 1.42, 0.27, 0.08, 0, gilt, 14);
  p.ball(0.06, 0.27, 1.53, 0, gilt, [1, 1.2, 1], 12);
  for (const y of [0.16, 0.5, 1.4]) p.cyl(0.05, 0.05, 0.035, 0.27, y, 0, body, 14);
  p.strut([-0.2, 0.08, 0], [-0.3, 1.3, 0], 0.15, 0.24, body, 0.04);
  p.tube(
    [
      [0.27, 1.49, 0],
      [0.12, 1.57, 0],
      [-0.06, 1.42, 0],
      [-0.2, 1.3, 0],
      [-0.31, 1.34, 0],
    ],
    0.036,
    gilt,
    false,
    20,
  );
  for (let i = 0; i < 14; i++) {
    const t = i / 13;
    const x = 0.21 - t * 0.38;
    const top = 1.52 - Math.sin(t * Math.PI * 0.55) * 0.22;
    const foot = 0.09;
    p.cyl(0.0035, 0.0035, top - foot, x, foot, 0, i % 7 === 0 ? PAL.red : PAL.cream, 4);
  }
  return p;
};

const lectern: ModelBuilder = () => {
  const p = new Piece();
  const wood = PAL.walnut;
  p.box(0.44, 0.07, 0.44, 0, 0, 0, shade(wood, 0.78), 0.02);
  p.box(0.34, 0.06, 0.34, 0, 0.07, 0, wood, 0.015);
  p.lathe(
    [
      [0.1, 0],
      [0.05, 0.08],
      [0.075, 0.3],
      [0.045, 0.62],
      [0.09, 0.8],
    ],
    0,
    0.13,
    0,
    wood,
    14,
  );
  // the slope with an open book on it: the reader stands at +z
  const q = new Piece();
  q.box(0.48, 0.035, 0.4, 0, 0, 0, wood, 0.01);
  q.box(0.48, 0.05, 0.03, 0, 0.02, 0.19, lift(wood, 1.15), 0.008);
  q.box(0.4, 0.02, 0.29, 0, 0.035, 0, PAL.oxblood, 0.005);
  for (const s of [-1, 1]) {
    const leaf = { rz: s * 0.07 };
    q.box(0.18, 0.026, 0.26, s * 0.094, 0.05, 0, PAL.cream, 0.008, leaf);
    for (let i = 0; i < 6; i++)
      q.box(0.12, 0.002, 0.008, s * 0.094, 0.0765, -0.09 + i * 0.034, PAL.slate, 0, leaf);
  }
  q.box(0.018, 0.004, 0.32, 0.03, 0.078, 0.02, PAL.red);
  q.group.position.set(0, 0.96, 0);
  q.group.rotation.x = 0.42;
  p.group.add(q.group);
  return p;
};

export const ARMOURY_MODELS: Record<string, ModelBuilder> = {
  suitOfArmour,
  weaponRack,
  candelabra,
  armillary,
  oakBarrel,
  shieldTrophy,
  wallTapestry,
  harp,
  lectern,
};
