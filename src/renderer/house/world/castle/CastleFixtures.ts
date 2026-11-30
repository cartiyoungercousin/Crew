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
};

export interface Flame {
  x: number;
  y: number;
  z: number;
  // Size (1 = a torch's flame).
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
      const v = D / 2 + 0.1;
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
  }
  return flames;
}
