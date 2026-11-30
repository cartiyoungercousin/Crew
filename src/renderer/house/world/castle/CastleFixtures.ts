import type { Fixture } from '@shared/home/blueprint';
import { frame, type PartList } from './geo';

export const C = {
  stone: '#bdb2a0',
  stoneL: '#cfc5b3',
  stoneD: '#968b79',
  soot: '#35302b',
  oak: '#8a5a3b',
  oakD: '#6b432b',
  iron: '#3a3a42',
  copper: '#c47a45',
  copperL: '#dc9a62',
  straw: '#d9b866',
  red: '#8e2f33',
  gold: '#d9a93a',
  white: '#efe6d4',
  cloth: '#7d2a2e',
  water: '#2c4a52',
  slate: '#5e6478',
  slateD: '#4a4f61',
  candle: '#f3ead2',
  rope: '#b49a6a',
  brick: '#a5593f',
  brickD: '#84432f',
  ember: '#ff8a2e',
  emberD: '#d8471c',
  steel: '#8d949e',
  steelL: '#c3c9d1',
  leather: '#7a4a2e',
  bath: '#6fb7c4',
  bathL: '#a5dbe0',
  glassG: '#8fc7a0',
  glassV: '#9a7fc0',
};

export interface Flame {
  x: number;
  y: number;
  z: number;
  /** Size (1 = a torch's flame) */
  s: number;
}

export function buildFixture(p: PartList, f: Fixture, y0: number): Flame[] {
  const r = f.rect;
  const cx = (r.minX + r.maxX) / 2;
  const cz = (r.minZ + r.maxZ) / 2;
  const { fx, fz, rx, rz, ry } = frame(f.yaw);
  const across = f.yaw === 0 || f.yaw === 180 ? r.maxX - r.minX : r.maxZ - r.minZ;
  const deep = f.yaw === 0 || f.yaw === 180 ? r.maxZ - r.minZ : r.maxX - r.minX;
  // a point in the fixture frame: u across (right +), v from the back (0) to the front (deep), y up
  // from the floor
  const at = (u: number, v: number): [number, number] => [
    cx + rx * u + fx * (v - deep / 2),
    cz + rz * u + fz * (v - deep / 2),
  ];
  const box = (
    u: number,
    v: number,
    y: number,
    su: number,
    sv: number,
    sy: number,
    color: string,
    tilt = 0,
  ): void => {
    const [x, z] = at(u, v);
    p.box(x, y0 + y, z, su, sy, sv, color, ry, tilt);
  };
  const flames: Flame[] = [];
  const flame = (u: number, v: number, y: number, s: number): void => {
    const [x, z] = at(u, v);
    flames.push({ x, y: y0 + y, z, s });
  };

  switch (f.kind) {
    case 'fireplace':
    case 'hearth': {
      const big = f.kind === 'hearth';
      const W = across;
      const D = deep;
      const open = big ? 1.65 : 1.35;
      // hearth slab, the soot-dark firebox, jambs, the mantel beam and the hood up to the ceiling
      box(0, D / 2 + 0.05, 0.04, W, D + 0.1, 0.08, C.stoneD);
      box(0, 0.12, open / 2 + 0.08, W - 0.7, 0.2, open, C.soot);
      for (const s of [-1, 1]) {
        box(s * (W / 2 - 0.18), D / 2, 0.08 + open / 2, 0.36, D, open, C.stone);
        box(s * (W / 2 - 0.18), D - 0.02, 0.2, 0.42, 0.06, 0.2, C.stoneD);
      }
      box(0, D / 2 + 0.03, open + 0.24, W + 0.06, D + 0.06, 0.32, C.stoneL);
      box(0, D / 2 + 0.02, open + 0.45, W + 0.12, D + 0.14, 0.1, C.stoneD);
      // the hood narrows toward the ceiling
      const hood0 = open + 0.5;
      const hoodH = 3.0 - hood0;
      if (hoodH > 0.1) {
        const steps = 3;
        for (let i = 0; i < steps; i++) {
          const k = i / steps;
          const w = W - 0.3 - k * 0.9;
          const d = D * (1 - k * 0.45);
          box(
            0,
            d / 2,
            hood0 + (hoodH / steps) * (i + 0.5),
            w,
            d,
            hoodH / steps + 0.002,
            i % 2 ? C.stone : C.stoneL,
          );
        }
      }
      // logs and the fire
      for (const [u, v, a] of [
        [-0.25, 0.32, 0.3],
        [0.22, 0.36, -0.25],
        [0, 0.5, 0.05],
      ] as const) {
        const [x, z] = at(u, v);
        p.cyl(x, y0 + 0.16, z, 0.07, 0.07, 0.75, C.oakD, 6, Math.PI / 2, ry + a, 0);
      }
      flame(-0.15, 0.4, 0.3, 1.6);
      flame(0.15, 0.42, 0.28, 1.4);
      flame(0, 0.36, 0.36, 1.9);
      if (big) {
        // a cauldron on a hook and copper pots on a rail across the mantel
        const [kx, kz] = at(0.55, 0.5);
        p.cyl(kx, y0 + 0.62, kz, 0.24, 0.3, 0.42, C.iron, 10);
        p.cyl(kx, y0 + 1.15, kz, 0.012, 0.012, 0.7, C.iron, 4);
        box(0, D + 0.06, open + 0.1, W - 0.6, 0.04, 0.04, C.iron);
        for (let i = 0; i < 5; i++) {
          const u = -W / 2 + 0.6 + (i * (W - 1.2)) / 4;
          const [x, z] = at(u, D + 0.16);
          const rr = 0.09 + (i % 3) * 0.025;
          p.cyl(
            x,
            y0 + open - 0.12 - rr,
            z,
            rr,
            rr * 1.15,
            rr * 1.3,
            i % 2 ? C.copper : C.copperL,
            10,
          );
          p.cyl(x, y0 + open - 0.02, z, 0.008, 0.008, 0.18, C.iron, 4);
        }
      }
      break;
    }
    case 'throne': {
      const W = across;
      const D = deep;
      // a two-step dais with a red runner, the oak throne with a tall pointed back, gold finials, a
      // red cushion
      box(0, D / 2, 0.09, W, D, 0.18, C.stone);
      box(0, D / 2 + 0.15, 0.27, W - 0.6, D - 0.5, 0.18, C.stoneL);
      box(0, D - 0.12, 0.185, 1.0, 0.25, 0.01, C.red);
      // (forward on the dais, so the banner on the wall hangs free behind it)
      const v = D / 2 + 0.3;
      box(0, v, 0.62, 0.86, 0.7, 0.16, C.oak);
      box(0, v + 0.02, 0.73, 0.74, 0.6, 0.07, C.red);
      box(0, v - 0.36, 1.3, 0.86, 0.12, 1.9, C.oakD);
      box(0, v - 0.3, 1.25, 0.6, 0.02, 1.2, C.red);
      for (const s of [-1, 1]) {
        box(s * 0.43, v, 0.95, 0.1, 0.7, 0.5, C.oakD);
        const [x, z] = at(s * 0.43, v - 0.36);
        p.cyl(x, y0 + 2.3, z, 0.05, 0.0, 0.22, C.gold, 6);
      }
      const [tx, tz] = at(0, v - 0.36);
      p.cyl(tx, y0 + 2.36, tz, 0.3, 0.0, 0.32, C.oakD, 4, 0, ry + Math.PI / 4);
      p.cyl(tx, y0 + 2.6, tz, 0.06, 0.06, 0.12, C.gold, 8);
      break;
    }
    case 'well': {
      const R = Math.min(across, deep) / 2 - 0.08;
      p.cyl(cx, y0 + 0.4, cz, R, R, 0.8, C.stone, 14, 0, 0, 0, true);
      p.cyl(cx, y0 + 0.4, cz, R - 0.2, R - 0.2, 0.8, C.stoneD, 14, 0, 0, 0, true);
      p.torus(cx, y0 + 0.8, cz, R - 0.1, 0.11, C.stoneL, Math.PI / 2, 0, 14);
      p.cyl(cx, y0 + 0.5, cz, R - 0.2, R - 0.2, 0.02, C.water, 14);
      // posts, the windlass and a little shingled roof
      for (const s of [-1, 1]) {
        const [x, z] = at(s * (R - 0.05), deep / 2);
        p.box(x, y0 + 1.25, z, 0.12, 1.7, 0.12, C.oak, ry);
      }
      {
        const [x, z] = at(0, deep / 2);
        p.cyl(x, y0 + 1.45, z, 0.07, 0.07, 2 * R - 0.1, C.oakD, 8, 0, ry, Math.PI / 2);
        p.cyl(x, y0 + 1.1, z, 0.01, 0.01, 0.65, C.rope, 4);
        p.cyl(x, y0 + 0.7, z, 0.12, 0.14, 0.2, C.oak, 8);
        for (const s of [-1, 1]) {
          const [qx, qz] = at(0, deep / 2 + s * 0.42);
          p.box(qx, y0 + 2.15, qz, 2 * R + 0.5, 0.05, 1.0, C.slate, ry, s * 0.62);
        }
        p.box(x, y0 + 2.42, z, 2 * R + 0.55, 0.08, 0.1, C.oakD, ry);
      }
      break;
    }
    case 'butts': {
      // three straw targets on A-frames, facing the way the fixture faces
      const n = Math.max(1, Math.round(across / 1.0));
      for (let i = 0; i < n; i++) {
        const u = -across / 2 + (i + 0.5) * (across / n);
        const v = deep / 2;
        const [x, z] = at(u, v);
        for (const s of [-1, 1]) {
          const [lx, lz] = at(u + s * 0.25, v - 0.2);
          p.box(lx, y0 + 0.6, lz, 0.06, 1.25, 0.06, C.oakD, ry, 0.25);
        }
        const rings = [
          [0.46, C.straw],
          [0.36, C.white],
          [0.27, C.red],
          [0.17, C.slate],
          [0.08, C.gold],
        ] as const;
        rings.forEach(([rr, col], k) => {
          const [qx, qz] = at(u, v + 0.06 + k * 0.012);
          p.cyl(qx, y0 + 1.0, qz, rr, rr, 0.12 - k * 0.02, col, 16, Math.PI / 2, ry, 0);
        });
        void x;
        void z;
      }
      break;
    }
    case 'dummy': {
      p.cyl(cx, y0 + 0.9, cz, 0.07, 0.07, 1.8, C.oakD, 8);
      p.cyl(cx, y0 + 1.15, cz, 0.22, 0.2, 0.7, C.straw, 10);
      p.box(cx, y0 + 1.45, cz, 1.2, 0.08, 0.08, C.oak, ry);
      const [sx, sz] = at(0, deep / 2 + 0.25);
      p.cyl(sx, y0 + 1.15, sz, 0.28, 0.28, 0.04, C.red, 14, Math.PI / 2, ry, 0);
      const [gx, gz] = at(0, deep / 2 + 0.28);
      p.box(gx, y0 + 1.15, gz, 0.06, 0.4, 0.02, C.gold, ry);
      p.cyl(cx, y0 + 1.68, cz, 0.13, 0.13, 0.2, C.straw, 8);
      break;
    }
    case 'barrels': {
      // a rack of barrels lying on their sides, two tiers
      box(0, deep / 2, 0.05, across, deep, 0.1, C.oakD);
      const n = Math.max(1, Math.floor(across / 0.72));
      for (let tier = 0; tier < 2; tier++)
        for (let i = 0; i < n - tier; i++) {
          const u = -across / 2 + 0.36 + i * 0.72 + tier * 0.36;
          const [x, z] = at(u, deep / 2);
          const y = 0.42 + tier * 0.62;
          p.cyl(x, y0 + y, z, 0.31, 0.31, deep - 0.1, C.oak, 12, Math.PI / 2, ry, 0);
          for (const s of [-0.3, 0.3]) {
            const [bx, bz] = at(u, deep / 2 + s * (deep - 0.1));
            p.cyl(bx, y0 + y, bz, 0.325, 0.325, 0.05, C.iron, 12, Math.PI / 2, ry, 0);
          }
        }
      break;
    }
    case 'altar': {
      box(0, deep / 2, 0.45, across - 0.2, deep - 0.2, 0.9, C.stone);
      box(0, deep / 2, 0.95, across, deep, 0.1, C.stoneL);
      box(0, deep / 2, 1.0, 0.5, deep + 0.02, 0.012, C.red);
      box(0, deep / 2 + 0.25, 0.75, 0.52, 0.02, 0.4, C.gold);
      for (const s of [-1, 1]) {
        const [x, z] = at(s * (across / 2 - 0.3), deep / 2);
        p.cyl(x, y0 + 1.15, z, 0.05, 0.04, 0.3, C.gold, 6);
        p.cyl(x, y0 + 1.42, z, 0.025, 0.025, 0.24, C.candle, 6);
        flames.push({ x, y: y0 + 1.58, z, s: 0.45 });
      }
      box(0, deep / 2 - 0.1, 1.04, 0.36, 0.26, 0.05, C.oakD);
      break;
    }
    case 'forge': {
      const W = across;
      const D = deep;
      // the raised hearth: a brick block with an arched wood store, a stone kerb round a bed of
      // glowing coals
      const hw = W - 0.9; // (the bellows stand at the left)
      const hu = 0.45;
      box(hu, D / 2, 0.4, hw, D, 0.8, C.brick);
      for (let i = 0; i < 3; i++)
        box(hu, D / 2, 0.2 + i * 0.22, hw + 0.012, D + 0.012, 0.02, C.brickD);
      box(hu, D - 0.03, 0.27, hw * 0.46, 0.08, 0.5, C.soot);
      for (let i = 0; i < 5; i++) {
        const [x, z] = at(hu - hw * 0.17 + i * (hw * 0.085), D - 0.12);
        p.cyl(
          x,
          y0 + 0.12 + (i % 2) * 0.12,
          z,
          0.06,
          0.06,
          0.3,
          i % 2 ? C.oak : C.oakD,
          7,
          Math.PI / 2,
          ry,
          0,
        );
      }
      box(hu, D / 2, 0.84, hw + 0.1, D + 0.06, 0.1, C.stoneD);
      box(hu, D / 2 + 0.05, 0.9, hw - 0.34, D - 0.4, 0.06, C.soot);
      box(hu, D / 2 + 0.05, 0.925, hw - 0.6, D - 0.62, 0.05, C.emberD);
      for (let i = 0; i < 16; i++) {
        const u = hu + (((i * 37) % 16) / 15 - 0.5) * (hw - 0.75);
        const v = D / 2 + 0.05 + (((i * 23) % 13) / 12 - 0.5) * (D - 0.75);
        const c = [C.ember, C.soot, C.emberD, C.ember][i % 4] as string;
        const [x, z] = at(u, v);
        p.box(x, y0 + 0.965, z, 0.13, 0.08, 0.11, c, ry + i);
      }
      // the back wall and the hood: a copper mouth on two stone corbels, narrowing up to the
      // ceiling
      box(hu, 0.09, 1.45, hw, 0.18, 1.1, C.brickD);
      for (const s of [-1, 1]) box(hu + s * (hw / 2 - 0.12), 0.35, 1.6, 0.2, 0.66, 0.26, C.stone);
      box(hu, D / 2 - 0.04, 1.8, hw + 0.06, D - 0.08, 0.16, C.copper);
      box(hu, D / 2 - 0.04, 1.89, hw + 0.12, D - 0.02, 0.04, C.iron);
      for (let i = 0; i < 8; i++) {
        const k = i / 8;
        box(
          hu,
          (D - 0.14) * (1 - k * 0.55) * 0.5,
          1.97 + i * 0.125,
          (hw - 0.1) * (1 - k * 0.55),
          (D - 0.14) * (1 - k * 0.55),
          0.135,
          i % 2 ? C.stone : C.stoneL,
        );
      }
      flame(hu - 0.32, D / 2, 1.08, 1.5);
      flame(hu + 0.02, D / 2 + 0.06, 1.12, 2.1);
      flame(hu + 0.34, D / 2 - 0.02, 1.08, 1.6);
      flame(hu + 0.16, D / 2 + 0.16, 1.02, 1.0);
      // tongs and a poker hang from the rail along the kerb, a work piece heats in the coals
      box(hu, D + 0.06, 0.76, hw - 0.2, 0.03, 0.03, C.iron);
      for (let i = 0; i < 4; i++) {
        box(hu - hw / 2 + 0.3 + i * 0.17, D + 0.08, 0.5, 0.022, 0.022, 0.52, C.iron);
        box(hu - hw / 2 + 0.3 + i * 0.17, D + 0.08, 0.24, 0.06, 0.03, 0.07, C.steel);
      }
      box(hu + 0.42, D / 2 + 0.32, 1.0, 0.05, 0.7, 0.025, C.steel);
      box(hu + 0.42, D / 2 + 0.05, 1.0, 0.055, 0.2, 0.03, C.ember);
      // the great bellows on their frame, the nozzle in the bricks, the pull chain
      const bu = -W / 2 + 0.36;
      for (const s of [-1, 1]) box(bu + s * 0.26, D / 2, 0.5, 0.07, 0.07, 1.0, C.oakD);
      box(bu, D / 2, 0.98, 0.62, 0.09, 0.08, C.oakD);
      box(bu, D / 2 + 0.02, 0.62, 0.42, 0.9, 0.06, C.oak);
      for (let i = 0; i < 4; i++)
        box(
          bu,
          D / 2 + 0.02,
          0.68 + i * 0.05,
          0.36 + (i % 2) * 0.06,
          0.84,
          0.05,
          i % 2 ? C.leather : C.oakD,
        );
      box(bu, D / 2 + 0.02, 0.89, 0.42, 0.9, 0.05, C.oak);
      box(bu + 0.32, D / 2 + 0.02, 0.75, 0.3, 0.09, 0.09, C.iron);
      box(bu, D - 0.05, 1.5, 0.05, 0.05, 1.0, C.iron);
      break;
    }
    case 'anvil': {
      // an elm stump bound with iron, the anvil with its horn, the hammer resting on the face
      const [sx, sz] = at(-0.05, deep / 2);
      p.cyl(sx, y0 + 0.26, sz, 0.3, 0.27, 0.52, C.oakD, 12);
      p.cyl(sx, y0 + 0.527, sz, 0.25, 0.25, 0.01, C.oak, 12);
      p.cyl(sx, y0 + 0.42, sz, 0.292, 0.288, 0.05, C.iron, 12);
      box(-0.05, deep / 2, 0.57, 0.36, 0.26, 0.08, C.iron);
      box(-0.05, deep / 2, 0.66, 0.2, 0.16, 0.12, C.iron);
      box(-0.08, deep / 2, 0.77, 0.5, 0.2, 0.11, C.steel);
      box(-0.08, deep / 2, 0.829, 0.5, 0.18, 0.012, C.steelL);
      const [hx, hz] = at(0.3, deep / 2);
      p.cyl(hx, y0 + 0.775, hz, 0.085, 0.015, 0.3, C.steel, 9, 0, ry, -Math.PI / 2);
      box(-0.16, deep / 2 + 0.03, 0.865, 0.07, 0.15, 0.06, C.iron);
      box(0.02, deep / 2 + 0.05, 0.86, 0.3, 0.03, 0.03, C.oak);
      break;
    }
    case 'trough': {
      // the quench: an iron-bound oak trough full of water, a bucket beside it and a blade left in
      // to cool
      const W = across - 0.36;
      const u = -0.18;
      box(u, deep / 2, 0.27, W, deep - 0.1, 0.54, C.oak);
      box(u, deep / 2, 0.52, W - 0.12, deep - 0.22, 0.06, C.water);
      for (const s of [-1, 1]) {
        box(u, deep / 2 + s * (deep / 2 - 0.08), 0.56, W, 0.06, 0.05, C.oakD);
        box(u + s * (W / 2 - 0.03), deep / 2, 0.56, 0.06, deep - 0.1, 0.05, C.oakD);
        box(u + s * W * 0.3, deep / 2, 0.29, 0.05, deep - 0.07, 0.56, C.iron);
      }
      box(u + 0.16, deep / 2 + 0.08, 0.72, 0.04, 0.02, 0.5, C.steelL, 0.5);
      const [bx, bz] = at(across / 2 - 0.17, deep / 2 + 0.1);
      p.cyl(bx, y0 + 0.17, bz, 0.12, 0.16, 0.34, C.oak, 10);
      p.cyl(bx, y0 + 0.1, bz, 0.137, 0.142, 0.04, C.iron, 10);
      p.cyl(bx, y0 + 0.28, bz, 0.158, 0.162, 0.04, C.iron, 10);
      p.cyl(bx, y0 + 0.335, bz, 0.13, 0.13, 0.015, C.water, 10);
      break;
    }
    case 'grindstone': {
      // the wheel in its frame over a drip tray, with a crank
      const [x, z] = at(0, deep / 2);
      p.cyl(x, y0 + 0.66, z, 0.36, 0.36, 0.14, C.stoneD, 20, 0, ry, Math.PI / 2);
      p.cyl(x, y0 + 0.66, z, 0.3, 0.3, 0.15, C.stone, 20, 0, ry, Math.PI / 2);
      p.cyl(x, y0 + 0.66, z, 0.025, 0.025, 0.72, C.iron, 8, 0, ry, Math.PI / 2);
      for (const s of [-1, 1]) {
        box(s * 0.2, deep / 2 - 0.2, 0.34, 0.07, 0.07, 0.72, C.oak, 0.28);
        box(s * 0.2, deep / 2 + 0.2, 0.34, 0.07, 0.07, 0.72, C.oak, -0.28);
        box(s * 0.2, deep / 2, 0.64, 0.08, 0.28, 0.08, C.oakD);
      }
      box(0, deep / 2, 0.2, 0.42, 0.56, 0.1, C.oakD);
      box(0, deep / 2, 0.255, 0.34, 0.46, 0.01, C.water);
      box(0.36, deep / 2, 0.58, 0.03, 0.03, 0.2, C.iron);
      box(0.41, deep / 2, 0.49, 0.12, 0.035, 0.035, C.oak);
      break;
    }
    case 'toolrack': {
      const W = across;
      box(0, 0.05, 1.45, W, 0.06, 1.0, C.oakD);
      for (const y of [1.9, 1.42, 1.0]) box(0, 0.09, y, W, 0.05, 0.05, C.oak);
      const n = Math.max(4, Math.floor(W / 0.2));
      for (let i = 0; i < n; i++) {
        const u = -W / 2 + (i + 0.5) * (W / n);
        if (i % 3 === 0) {
          box(u, 0.13, 1.72, 0.03, 0.03, 0.3, C.oak);
          box(u, 0.13, 1.88, 0.15, 0.06, 0.07, C.iron);
        } else if (i % 3 === 1) {
          for (const s of [-1, 1]) box(u + s * 0.028, 0.13, 1.7, 0.018, 0.02, 0.4, C.steel);
          box(u, 0.13, 1.5, 0.08, 0.03, 0.05, C.steel);
        } else {
          box(u, 0.13, 1.74, 0.035, 0.02, 0.26, C.steelL);
          box(u, 0.13, 1.89, 0.03, 0.03, 0.1, C.leather);
        }
        const [x, z] = at(u, 0.13);
        if (i % 2) p.torus(x, y0 + 1.22, z, 0.07, 0.016, C.iron, 0, ry, 12);
      }
      box(0, 0.2, 0.86, W, 0.36, 0.05, C.oak);
      for (let i = 0; i < 5; i++)
        box(-W / 2 + 0.25 + i * 0.24, 0.2, 0.92, 0.18, 0.1, 0.07, i % 2 ? C.copper : C.steel);
      box(0, 0.2, 0.25, W, 0.36, 0.5, C.oakD);
      box(0, 0.385, 0.25, W - 0.1, 0.02, 0.4, C.oak);
      for (let i = 0; i < 7; i++) {
        const [x, z] = at(-W / 2 + 0.2 + i * ((W - 0.4) / 6), 0.18 + (i % 3) * 0.05);
        p.cyl(
          x,
          y0 + 0.62,
          z,
          0.016,
          0.016,
          0.4 + (i % 3) * 0.08,
          C.steel,
          6,
          0.1 - (i % 3) * 0.08,
          ry,
          0.06 * ((i % 3) - 1),
        );
      }
      break;
    }
    case 'bath': {
      const W = across;
      const D = deep;
      // a raised plunge bath: a stone kerb round clear water, two steps up at the front, a bronze
      // spout at the back
      box(0, D / 2 - 0.18, 0.2, W, D - 0.36, 0.4, C.stoneD);
      box(0, D / 2 - 0.18, 0.44, W - 0.7, D - 1.06, 0.1, C.bath);
      for (let i = 0; i < 5; i++)
        box(
          -W / 2 + 0.7 + i * ((W - 1.4) / 4),
          D / 2 - 0.18 + ((i % 3) - 1) * (D * 0.16),
          0.492,
          0.42,
          0.03,
          0.008,
          C.bathL,
        );
      for (const s of [-1, 1]) {
        box(0, D / 2 - 0.18 + s * (D / 2 - 0.36), 0.47, W, 0.36, 0.18, C.stoneL);
        box(s * (W / 2 - 0.18), D / 2 - 0.18, 0.47, 0.36, D - 0.36, 0.18, C.stoneL);
        // a jar at each back corner, folded towels at the front
        const [x, z] = at(s * (W / 2 - 0.2), 0.2);
        p.cyl(x, y0 + 0.68, z, 0.07, 0.13, 0.24, C.copper, 12);
        p.cyl(x, y0 + 0.87, z, 0.13, 0.06, 0.14, C.copperL, 12);
        for (let i = 0; i < 3; i++)
          box(
            s * (W / 2 - 0.2),
            D - 0.72,
            0.59 + i * 0.06,
            0.26 - i * 0.02,
            0.2,
            0.055,
            i === 1 ? C.red : C.white,
          );
      }
      box(0, D - 0.18, 0.11, 1.5, 0.36, 0.22, C.stoneL);
      box(0, D - 0.42, 0.2, 1.3, 0.3, 0.4, C.stone);
      box(0, 0.14, 0.8, 0.5, 0.24, 0.5, C.stone);
      box(0, 0.14, 1.07, 0.6, 0.3, 0.07, C.stoneD);
      const [sx, sz] = at(0, 0.34);
      p.cyl(sx, y0 + 0.88, sz, 0.045, 0.045, 0.24, C.gold, 10, Math.PI / 2, ry, 0);
      box(0, 0.44, 0.68, 0.07, 0.04, 0.38, C.bathL);
      break;
    }
    case 'coppers': {
      const W = across;
      const D = deep;
      // two brewing coppers with domed lids over their brick fire boxes, a mash tun between, pipes
      // and a gauge
      box(0, D / 2, 0.3, W, D, 0.6, C.brick);
      for (let i = 0; i < 2; i++)
        box(0, D / 2, 0.2 + i * 0.2, W + 0.012, D + 0.012, 0.02, C.brickD);
      box(0, D / 2, 0.62, W + 0.06, D + 0.06, 0.06, C.stoneD);
      const R = Math.min(D / 2 - 0.06, W / 4 - 0.08);
      for (const s of [-1, 1]) {
        const u = s * (W / 2 - R - 0.12);
        const [x, z] = at(u, D / 2);
        p.cyl(x, y0 + 1.05, z, R * 0.86, R, 0.8, C.copper, 18);
        p.cyl(x, y0 + 1.47, z, R + 0.03, R + 0.03, 0.06, C.gold, 18);
        p.cyl(x, y0 + 1.63, z, R, R * 0.42, 0.28, C.copperL, 18);
        p.cyl(x, y0 + 1.95, z, 0.09, 0.07, 0.4, C.copper, 10);
        box(u, D - 0.02, 0.3, 0.42, 0.08, 0.34, C.soot);
        box(u, D - 0.03, 0.2, 0.3, 0.1, 0.08, C.emberD);
        flame(u - 0.07, D - 0.03, 0.32, 0.7);
        flame(u + 0.07, D - 0.03, 0.3, 0.6);
        const [gx, gz] = at(u, D / 2 + R * 0.97);
        p.cyl(gx, y0 + 1.12, gz, 0.07, 0.07, 0.03, C.white, 12, Math.PI / 2, ry, 0);
        p.cyl(gx, y0 + 0.86, gz, 0.025, 0.025, 0.16, C.gold, 8, Math.PI / 2, ry, 0);
      }
      // the pipe from lid to lid, down into the tun
      const span = W - 2 * R - 0.24;
      box(0, D / 2, 2.14, span + 0.08, 0.07, 0.07, C.copper);
      const [tx, tz] = at(0, D / 2);
      p.cyl(tx, y0 + 1.75, tz, 0.035, 0.035, 0.78, C.copper, 8);
      if (span - 2 * R > 0.2) p.cyl(tx, y0 + 1.0, tz, 0.26, 0.24, 0.7, C.oak, 14);
      break;
    }
    case 'still': {
      const W = across;
      const D = deep;
      // the alchemist's bench
      box(0, D / 2, 0.72, W, D, 0.07, C.oak);
      for (const s of [-1, 1])
        for (const v of [0.08, D - 0.08]) box(s * (W / 2 - 0.08), v, 0.35, 0.09, 0.09, 0.7, C.oakD);
      box(0, D / 2, 0.2, W - 0.1, D - 0.1, 0.05, C.oakD);
      const fu = -W / 2 + 0.36;
      box(fu, D / 2, 0.88, 0.46, 0.44, 0.26, C.brick);
      box(fu, D / 2 + 0.21, 0.86, 0.2, 0.04, 0.14, C.soot);
      flame(fu, D / 2 + 0.2, 0.86, 0.55);
      const [ax, az] = at(fu, D / 2);
      p.cyl(ax, y0 + 1.12, az, 0.13, 0.19, 0.22, C.copper, 14);
      p.cyl(ax, y0 + 1.32, az, 0.19, 0.06, 0.18, C.copperL, 14);
      p.cyl(ax, y0 + 1.46, az, 0.06, 0.08, 0.12, C.copper, 12);
      const [px, pz] = at(fu + 0.28, D / 2);
      p.cyl(px, y0 + 1.36, pz, 0.026, 0.018, 0.56, C.copper, 8, 0, ry, -Math.PI / 2 - 0.42);
      const flask = (u: number, v: number, r: number, c: string): void => {
        const [x, z] = at(u, v);
        p.cyl(x, y0 + 0.755 + r * 0.7, z, r * 0.7, r, r * 1.4, c, 12);
        p.cyl(x, y0 + 0.755 + r * 1.75, z, r, r * 0.3, r * 0.7, c, 12);
        p.cyl(x, y0 + 0.755 + r * 2.5, z, r * 0.28, r * 0.3, r * 0.9, C.white, 8);
      };
      flask(fu + 0.62, D / 2, 0.1, C.glassG);
      flask(fu + 0.9, D / 2 - 0.12, 0.075, C.glassV);
      flask(fu + 1.05, D / 2 + 0.12, 0.065, C.ember);
      box(W / 2 - 0.36, D / 2 + 0.06, 0.78, 0.42, 0.3, 0.05, C.white);
      box(W / 2 - 0.36, D / 2 + 0.06, 0.765, 0.46, 0.34, 0.03, C.red);
      // a rack of jars along the back
      box(0, 0.06, 1.28, W, 0.1, 0.03, C.oakD);
      for (const s of [-1, 1]) box(s * (W / 2 - 0.04), 0.06, 1.05, 0.05, 0.1, 0.6, C.oakD);
      const cols = [C.glassG, C.white, C.glassV, C.copperL, C.gold, C.bath];
      for (let i = 0; i < Math.floor(W / 0.17); i++) {
        const [x, z] = at(-W / 2 + 0.14 + i * 0.17, 0.06);
        const h = 0.12 + ((i * 5) % 4) * 0.025;
        p.cyl(x, y0 + 1.295 + h / 2, z, 0.045, 0.05, h, cols[(i * 5) % 6] as string, 9);
        p.cyl(x, y0 + 1.31 + h, z, 0.03, 0.03, 0.03, C.oakD, 8);
      }
      for (let i = 0; i < 4; i++)
        box(-W / 2 + 0.3 + i * 0.4, D / 2, 0.33, 0.28, 0.3, 0.2, i % 2 ? C.oak : C.leather);
      break;
    }
  }
  return flames;
}
