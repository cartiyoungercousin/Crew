// Built-in pieces: plants (Cosmetics v2)

import { ball, cone, cyl, ellipsoid, lathe, moving, part, pot, tube, type ProcBuilder } from './kit';
import {
  CREAM_GLAZE,
  GREENS,
  SLATE_GLAZE,
  aim,
  arc,
  blade,
  bowlPlanter,
  flatten,
  pebbles,
  plantLegs,
  potTones,
  saucer,
  sway,
  tallPlanter,
  withTone,
} from './plantsParts';
import { PLANTS_SMALL_BUILDERS } from './plantsSmall';
import { PLANTS_WALL_BUILDERS } from './plantsWall';

const monstera: ProcBuilder = (ctx) => {
  const g = part('monstera');
  const s = saucer(g, ctx, 0.16);
  const base = part('pot', g);
  base.position.y = s - 0.004;
  const top = pot(base, ctx, 0.16, 0.27) + base.position.y;
  // the moss pole, bound with twine
  const poleH = 0.78;
  cyl(g, 0.026, 0.028, poleH, '#7E8B58', 0, top - 0.04 + poleH / 2, 0, 10);
  for (const f of [0.16, 0.36, 0.56, 0.76]) cyl(g, 0.031, 0.031, 0.012, '#B79A66', 0, top - 0.04 + poleH * f, 0, 10);
  ball(g, 0.027, '#6E7B4C', 0, top - 0.04 + poleH, 0, 8).scale.y = 0.7;
  const crown = moving(part('crown', g));
  crown.position.y = top;
  const tones3 = [GREENS.leaf, GREENS.leafDark, GREENS.leafDeep];
  const n = 9;
  for (let i = 0; i < n; i++) {
    const yaw = 0.6 + i * 2.4;
    const h = 0.14 + i * 0.075;
    const reach = 0.02 + (n - i) * 0.003;
    const len = 0.245 - i * 0.005;
    const x = Math.sin(yaw) * reach;
    const z = Math.cos(yaw) * reach;
    tube(
      crown,
      [
        [0, 0, 0],
        [x * 0.3, h * 0.55, z * 0.3],
        [x, h, z],
      ],
      0.0085,
      GREENS.stem,
      6,
    );
    const shape = { len, wid: len * 1.02, pitch: 1.4 - i * 0.05, bend: 0.4, profile: 'heart' as const, base: 0.55, lobe: 0.05, fold: 0.18, segs: 6 };
    blade(crown, shape, tones3[i % 3] as string, x, h, z, yaw);
    // the pale rib down the middle of the leaf
    blade(crown, { ...shape, wid: 0.016, base: 0, lobe: 0, lift: 0.004, thick: 0.014, profile: 'lance' as const }, '#A5CC9E', x, h, z, yaw);
  }
  flatten(crown);
  return { group: g, animate: (t, motion) => sway(crown, t, motion, 0.028, 0.9) };
};

const snakePlant: ProcBuilder = (ctx) => {
  const g = part('snakePlant');
  const top = tallPlanter(g, ctx, 0.14, 0.26, 0, CREAM_GLAZE);
  pebbles(g, 0.12, top + 0.006, 8, 3);
  const lens = [0.95, 0.82, 0.88, 0.7, 0.62, 0.74, 0.55, 0.5, 0.6, 0.44, 0.38];
  const greens = ['#40714D', '#4D8058', '#35624A'];
  lens.forEach((len, i) => {
    const yaw = i * 2.4 + 0.3;
    const rad = i < 3 ? 0.014 : 0.04 + 0.022 * (i % 3);
    const lean = 0.015 + rad * 1.4;
    const wid = 0.105 - rad * 0.25;
    const x = Math.sin(yaw) * rad;
    const z = Math.cos(yaw) * rad;
    const shape = { len, pitch: lean, bend: 0.08 + 0.06 * (i % 2), profile: 'sword' as const, fold: 0.5, segs: 6, base: 0.7 };
    blade(g, { ...shape, wid }, '#C4C073', x, top, z, yaw);
    blade(g, { ...shape, wid: wid * 0.7, lift: 0.006, thick: 0.02 }, greens[i % 3] as string, x, top, z, yaw);
  });
  return { group: g };
};

// Lucky bamboo in a low bowl on a bed of pebbles: slim jointed canes with tufts of narrow leaves at
// the top.
const bambooPot: ProcBuilder = (ctx) => {
  const g = part('bambooPot');
  const top = bowlPlanter(g, ctx, 0.2, 0.17, 0, SLATE_GLAZE);
  pebbles(g, 0.18, top + 0.004, 16, 5);
  const crown = moving(part('crown', g));
  crown.position.y = top;
  const canes = [
    [0.0, 0.0, 1.22, 0.0, 0.0],
    [0.04, 0.02, 1.02, 0.04, 0.04],
    [-0.035, 0.03, 1.1, -0.04, 0.03],
    [0.02, -0.04, 0.9, 0.02, -0.05],
    [-0.05, -0.03, 0.82, -0.05, -0.04],
    [0.06, -0.03, 0.7, 0.06, -0.03],
    [-0.02, 0.05, 0.64, -0.02, 0.06],
  ];
  canes.forEach(([x, z, h, tx, tz], i) => {
    const c = part('cane', crown);
    c.position.set(x as number, 0, z as number);
    c.rotation.set(tz as number, 0, -(tx as number));
    const body = i % 2 === 0 ? '#9DB860' : '#88A653';
    cyl(c, 0.011, 0.013, h as number, body, 0, (h as number) / 2 - 0.02, 0, 8);
    const step = 0.17;
    for (let y = 0.12 + (i % 3) * 0.03; y < (h as number) - 0.05; y += step) cyl(c, 0.0158, 0.0158, 0.011, '#70903F', 0, y, 0, 8);
    // leaf tufts at the last three joints
    for (let k = 0; k < 3; k++) {
      const y = (h as number) - 0.02 - k * step;
      if (y < 0.4) continue;
      for (let j = 0; j < 4 - k; j++) {
        const yaw = j * 2.2 + k * 1.1 + i;
        blade(
          c,
          { len: 0.1 + 0.02 * (3 - k), wid: 0.03, pitch: 0.6 + 0.1 * j, bend: 0.5, profile: 'lance', fold: 0.35, segs: 3 },
          (j + k + i) % 2 === 0 ? '#5E9A58' : '#7BAE66',
          0,
          y,
          0,
          yaw,
        );
      }
    }
  });
  flatten(crown);
  return { group: g, animate: (t, motion) => sway(crown, t, motion, 0.018, 0.7, 0.6) };
};

const arecaPalm: ProcBuilder = (ctx) => {
  const g = part('arecaPalm');
  const s = saucer(g, ctx, 0.15);
  const base = part('pot', g);
  base.position.y = s - 0.004;
  const top = pot(base, ctx, 0.16, 0.26) + base.position.y;
  const crown = moving(part('crown', g));
  crown.position.y = top;
  // a slim palm for a slim spot: the fronds stand closer than a real one's
  crown.scale.set(0.62, 1, 0.62);
  const cols = ['#5E9A58', '#7BAE66', '#4E8A55'];
  const FRONDS = [
    [0.04, 0.95, 0.4],
    [0.12, 0.85, 0.5],
    [0.2, 0.8, 0.6],
    [0.3, 0.7, 0.9],
    [0.1, 0.9, 0.45],
    [0.35, 0.62, 1.0],
    [0.25, 0.75, 0.7],
    [0.42, 0.58, 1.1],
  ];
  for (let i = 0; i < FRONDS.length; i++) {
    const yaw = i * 2.4 + 0.5;
    const [pitch, len, bend] = FRONDS[i] as [number, number, number];
    const N = 12;
    const pts = arc(len, pitch, bend, N, 2);
    const world = aim(pts, yaw, 0, 0, 0);
    tube(crown, world.filter((_, k) => k % 2 === 0 || k === N), 0.0065, '#6F9456', 6);
    for (let k = 3; k <= N; k += 1) {
      const p0 = world[k] as [number, number, number];
      const along = k / N;
      const ll = 0.12 * Math.sin(Math.PI * Math.min(1, 0.15 + 0.85 * (1 - along) * along * 3.2)) + 0.04;
      const col = cols[(k + i) % 3] as string;
      for (const side of [-1, 1]) {
        blade(
          crown,
          { len: ll * 1.2, wid: 0.04, pitch: 0.75, bend: 0.8, profile: 'needle', fold: 0.3, segs: 2 },
          col,
          p0[0],
          p0[1],
          p0[2],
          yaw + side * 1.15,
        );
      }
    }
  }
  flatten(crown);
  return { group: g, animate: (t, motion) => sway(crown, t, motion, 0.022, 0.8, 1.1) };
};

// One bird-of-paradise flower: a green boat-shaped bract with orange petals fanning out of it and a
// blue tongue.
function craneFlower(p: ReturnType<typeof part>, x: number, y: number, z: number, yaw: number): void {
  // the bract points out and a little up
  blade(p, { len: 0.26, wid: 0.09, pitch: 1.3, bend: 0.2, profile: 'petal', fold: 0.7, segs: 4 }, GREENS.leafDark, x, y, z, yaw);
  blade(p, { len: 0.26, wid: 0.045, pitch: 1.3, bend: 0.2, profile: 'petal', fold: 0.5, segs: 4, lift: 0.008, thick: 0.014 }, '#8E4A4F', x, y, z, yaw);
  const bx = x + Math.sin(yaw) * 0.05;
  const bz = z + Math.cos(yaw) * 0.05;
  const fan: [number, number, number][] = [
    [-0.55, 0.5, 0.2],
    [0.0, 0.25, 0.25],
    [0.55, 0.5, 0.19],
  ];
  fan.forEach(([dy, pitch, len]) => {
    blade(p, { len, wid: 0.055, pitch, bend: -0.2, profile: 'lance', fold: 0.4, segs: 3 }, '#EE8A2E', bx, y + 0.025, bz, yaw + dy);
  });
  blade(p, { len: 0.14, wid: 0.03, pitch: 0.85, bend: 0.1, profile: 'lance', fold: 0.3, segs: 2 }, '#5B7CB8', bx, y + 0.02, bz, yaw + 0.25);
  blade(p, { len: 0.14, wid: 0.03, pitch: 0.85, bend: 0.1, profile: 'lance', fold: 0.3, segs: 2 }, '#5B7CB8', bx, y + 0.02, bz, yaw - 0.25);
}

const birdOfParadise: ProcBuilder = (ctx) => {
  const g = part('birdOfParadise');
  const legH = 0.1;
  plantLegs(g, 0.13, legH, '#B98A5A');
  const top = tallPlanter(g, ctx, 0.17, 0.26, legH);
  const crown = moving(part('crown', g));
  crown.position.y = top;
  crown.scale.set(0.8, 1, 0.8);
  const cols = [GREENS.leaf, GREENS.leafDark, '#5B9462'];
  const leaves = 8;
  for (let i = 0; i < leaves; i++) {
    const yaw = 0.2 + i * 2.4;
    const h = 0.36 + i * 0.075;
    const reach = 0.035 + (leaves - i) * 0.005;
    const x = Math.sin(yaw) * reach;
    const z = Math.cos(yaw) * reach;
    tube(
      crown,
      [
        [0, 0, 0],
        [x * 0.4, h * 0.5, z * 0.4],
        [x, h, z],
      ],
      0.01,
      '#5E8F5A',
      6,
    );
    blade(
      crown,
      { len: 0.36 - i * 0.01, wid: 0.17, pitch: 0.7 - i * 0.05, bend: 0.5, profile: 'paddle', fold: 0.28, segs: 6 },
      cols[i % 3] as string,
      x,
      h,
      z,
      yaw,
    );
  }
  // two flower stalks
  const stalks = [
    { yaw: 0.8, h: 1.04, lean: 0.11 },
    { yaw: 2.3, h: 0.88, lean: 0.1 },
  ];
  for (const s of stalks) {
    const x = Math.sin(s.yaw) * s.lean;
    const z = Math.cos(s.yaw) * s.lean;
    tube(
      crown,
      [
        [0, 0, 0],
        [x * 0.3, s.h * 0.5, z * 0.3],
        [x, s.h, z],
      ],
      0.009,
      '#5E8F5A',
      6,
    );
    craneFlower(crown, x, s.h, z, s.yaw);
  }
  flatten(crown);
  return { group: g, animate: (t, motion) => sway(crown, t, motion, 0.02, 0.75, 2.1) };
};

// Pampas grass in a tall vase: cream plumes on thin stems with a few long blades arching over the
// lip
const pampasVase: ProcBuilder = (ctx) => {
  const g = part('pampasVase');
  const c = potTones(ctx, CREAM_GLAZE);
  const h = 0.42;
  const k = 1.12;
  lathe(
    g,
    [
      [0.001, 0],
      [0.072 * k, 0],
      [0.077 * k, 0.014],
      [0.108 * k, 0.1],
      [0.116 * k, 0.2],
      [0.098 * k, 0.3],
      [0.064 * k, 0.37],
      [0.06 * k, h - 0.02],
      [0.084 * k, h],
      [0.07 * k, h],
      [0.05 * k, h - 0.03],
    ],
    c.main,
    0,
    0,
    0,
    20,
  );
  cyl(g, 0.119 * k, 0.119 * k, 0.012, c.dark, 0, 0.17, 0, 20);
  cyl(g, 0.11 * k, 0.11 * k, 0.012, c.dark, 0, 0.21, 0, 20);
  cyl(g, 0.086 * k, 0.084 * k, 0.012, c.light, 0, h - 0.004, 0, 18);
  cyl(g, 0.052 * k, 0.052 * k, 0.01, '#3A2E28', 0, h - 0.025, 0, 12);
  const plumes: [number, number, number, number, number][] = [
    [0.0, 0.0, 1.05, 0, 0],
    [0.02, 0.01, 0.9, 0.2, 0.08],
    [-0.02, 0.0, 0.94, -0.19, 0.04],
    [0.01, -0.02, 0.82, 0.06, -0.2],
    [0.0, 0.02, 0.8, 0.0, 0.2],
    [-0.01, 0.0, 0.7, -0.24, -0.1],
    [0.02, 0.0, 0.66, 0.25, -0.05],
    [-0.02, 0.02, 0.76, -0.09, 0.2],
  ];
  const stems: ReturnType<typeof part>[] = [];
  plumes.forEach(([px, pz, H, tx, tz]) => {
    const s = moving(part('stem', g));
    s.position.set(px, h - 0.03, pz);
    s.rotation.set(tz, 0, -tx);
    cyl(s, 0.0035, 0.0045, H - 0.1, '#C9BC8E', 0, (H - 0.1) / 2, 0, 6);
    const y = H - 0.08;
    ellipsoid(s, 0.05, 0.15, 0.05, '#E4D6B8', 0, y, 0, 8);
    ellipsoid(s, 0.036, 0.11, 0.036, '#F1E8D3', 0.006, y + 0.035, 0.006, 8);
    ellipsoid(s, 0.026, 0.08, 0.026, '#D3C29E', 0, y - 0.06, 0, 8);
    stems.push(s);
  });
  // long blades arching over the lip
  for (let i = 0; i < 6; i++) {
    const yaw = i * 1.05 + 0.4;
    blade(
      g,
      { len: 0.26 + 0.04 * (i % 3), wid: 0.024, pitch: 0.25 + 0.1 * (i % 2), bend: 1.3, profile: 'grass', fold: 0.3, segs: 6, base: 1 },
      i % 2 === 0 ? '#B2B07D' : '#9AA874',
      Math.sin(yaw) * 0.03,
      h - 0.03,
      Math.cos(yaw) * 0.03,
      yaw,
    );
  }
  stems.forEach(flatten);
  return {
    group: g,
    animate: (t, motion) => stems.forEach((s, i) => sway(s, t, motion, 0.03, 0.7 + (i % 3) * 0.08, i * 1.3)),
  };
};

const oliveTree: ProcBuilder = (ctx) => {
  const g = part('oliveTree');
  const top = pot(g, ctx, 0.2, 0.3);
  pebbles(g, 0.17, top + 0.004, 10, 2);
  const crown = moving(part('crown', g));
  crown.position.y = top;
  crown.scale.set(0.84, 1.2, 0.84);
  const bark = '#7C6A59';
  cyl(crown, 0.045, 0.06, 0.07, bark, 0, 0.02, 0, 9);
  tube(crown, [[0, 0, 0], [0.012, 0.12, -0.01], [-0.012, 0.25, 0.014], [0.0, 0.36, 0.0]], 0.032, bark, 8);
  const limbs: [number, number, number][][] = [
    [[-0.005, 0.28, 0.01], [-0.06, 0.4, 0.03], [-0.13, 0.58, 0.04]],
    [[0.005, 0.32, 0.0], [0.07, 0.44, -0.03], [0.14, 0.62, -0.04]],
    [[0.0, 0.34, 0.0], [0.03, 0.5, 0.07], [0.05, 0.68, 0.11]],
    [[0.0, 0.32, 0.0], [-0.03, 0.5, -0.07], [-0.05, 0.7, -0.11]],
    [[0.0, 0.36, 0.0], [0.0, 0.56, 0.0], [0.01, 0.78, 0.0]],
  ];
  for (const l of limbs) tube(crown, l, 0.017, bark, 6);
  // the canopy: rounded masses of silvery leaves, each bristling with narrow leaf points
  const masses: [number, number, number, number, string][] = [
    [-0.1, 0.56, 0.03, 0.105, GREENS.silver],
    [0.11, 0.6, -0.03, 0.105, GREENS.sage],
    [0.03, 0.66, 0.1, 0.1, '#8DA277'],
    [-0.03, 0.68, -0.1, 0.1, GREENS.silver],
    [0.0, 0.8, 0.0, 0.115, GREENS.sage],
    [-0.08, 0.74, -0.03, 0.085, '#8DA277'],
    [0.08, 0.76, 0.06, 0.085, GREENS.silver],
    [0.0, 0.58, 0.0, 0.08, '#8DA277'],
  ];
  const leafCols = [GREENS.silver, GREENS.sage, '#8DA277'];
  masses.forEach(([cx, cy, cz, r, col], i) => {
    ellipsoid(crown, r, r * 0.8, r, col, cx, cy, cz, 8);
    for (let j = 0; j < 12; j++) {
      const yaw = (j / 12) * Math.PI * 2 + i;
      blade(
        crown,
        { len: 0.14, wid: 0.036, pitch: 0.5 + (j % 4) * 0.33, bend: 0.4, profile: 'lance', fold: 0.3, segs: 2 },
        leafCols[(i + j) % 3] as string,
        cx + Math.sin(yaw) * r * 0.8,
        cy + ((j % 4) - 1.5) * 0.02,
        cz + Math.cos(yaw) * r * 0.8,
        yaw,
      );
    }
  });
  // olives
  const olives: [number, number, number, string][] = [
    [-0.12, 0.52, 0.1, '#4D3A52'],
    [0.15, 0.56, 0.02, '#8E9B4E'],
    [0.05, 0.64, 0.18, '#8E9B4E'],
    [-0.14, 0.66, -0.08, '#4D3A52'],
    [0.1, 0.76, 0.12, '#4D3A52'],
  ];
  for (const [x, y, z, col] of olives) ball(crown, 0.016, col, x, y, z, 7).scale.set(0.85, 1.1, 0.85);
  flatten(crown);
  return { group: g, animate: (t, motion) => sway(crown, t, motion, 0.016, 0.6, 0.4) };
};

/** A rubber plant in a charcoal pot */
const rubberPlant: ProcBuilder = (ctx) => {
  const g = part('rubberPlant');
  const c2 = withTone(ctx, 'charcoal');
  const s = saucer(g, c2, 0.16);
  const base = part('pot', g);
  base.position.y = s - 0.004;
  const top = pot(base, c2, 0.165, 0.27) + base.position.y;
  const crown = moving(part('crown', g));
  crown.position.y = top;
  const burg = ctx.look === 'burgundy';
  const cols = burg ? ['#5C2F38', '#6E3A40', '#4A262E'] : ['#2F5E45', '#3C6F52', '#285240'];
  const rib = burg ? '#B07880' : '#8FBF98';
  tube(crown, [[0, 0, 0], [0.01, 0.35, -0.008], [-0.008, 0.7, 0.01], [0, 0.95, 0]], 0.0145, '#6A4B3B', 10);
  crown.scale.set(0.82, 1, 0.82);
  const n = 11;
  for (let i = 0; i < n; i++) {
    const yaw = i * 2.4 + 0.3;
    const h = 0.26 + i * 0.065;
    const shape = { len: 0.32 - i * 0.008, wid: 0.17, pitch: 1.25 - i * 0.07, bend: 0.5, profile: 'ovate' as const, fold: 0.22, segs: 6 };
    const x = Math.sin(yaw) * 0.012;
    const z = Math.cos(yaw) * 0.012;
    blade(crown, shape, cols[i % 3] as string, x, h, z, yaw);
    blade(crown, { ...shape, wid: 0.018, profile: 'lance' as const, lift: 0.004, thick: 0.014 }, rib, x, h, z, yaw);
  }
  cone(crown, 0.017, 0.11, '#C86B6B', 0, 1.0, 0, 7);
  flatten(crown);
  return { group: g, animate: (t, motion) => sway(crown, t, motion, 0.018, 0.7, 0.9) };
};

const zzPlant: ProcBuilder = (ctx) => {
  const g = part('zzPlant');
  const top = tallPlanter(g, ctx, 0.15, 0.27, 0, CREAM_GLAZE);
  pebbles(g, 0.12, top + 0.006, 7, 4);
  const stems: [number, number, number][] = [
    [0.05, 0.6, 0.5],
    [0.1, 0.52, 0.7],
    [0.16, 0.48, 0.8],
    [0.07, 0.62, 0.55],
    [0.22, 0.42, 0.8],
    [0.13, 0.54, 0.75],
    [0.27, 0.36, 0.7],
  ];
  const cols = ['#2F6B47', '#3F7F55', '#36744F'];
  stems.forEach(([pitch, len, bend], i) => {
    const yaw = i * 2.4 + 0.4;
    const N = 8;
    const pts = arc(len, pitch, bend, N, 1.6);
    const world = aim(pts, yaw, 0, top, 0);
    tube(g, world, 0.0085, '#587F4F', 6);
    for (let k = 2; k <= N; k++) {
      const p0 = world[k] as [number, number, number];
      const ll = 0.085 * (1 - (k / N) * 0.4);
      for (const side of [-1, 1]) {
        blade(g, { len: ll, wid: ll * 0.78, pitch: 1.3, bend: 0.2, profile: 'paddle', fold: 0.2, segs: 3 }, cols[(k + i) % 3] as string, p0[0], p0[1], p0[2], yaw + side * 1.3);
      }
    }
    const last = world[N] as [number, number, number];
    blade(g, { len: 0.06, wid: 0.04, pitch: 0.7, bend: 0.3, profile: 'ovate', fold: 0.4, segs: 2 }, cols[i % 3] as string, last[0], last[1], last[2], yaw);
  });
  return { group: g };
};

const cactusGarden: ProcBuilder = (ctx) => {
  const g = part('cactusGarden');
  const legH = 0.2;
  plantLegs(g, 0.15, legH, '#B98A5A');
  const top = bowlPlanter(g, ctx, 0.22, 0.12, legH, SLATE_GLAZE);
  // the sand and a few stones
  cyl(g, 0.2, 0.2, 0.012, '#E3CFA2', 0, top, 0, 22);
  const sandTop = top + 0.006;
  for (const [x, z, r] of [[0.12, 0.1, 0.03], [-0.13, 0.08, 0.024], [0.04, -0.15, 0.02], [-0.06, 0.16, 0.016]] as const) {
    ellipsoid(g, r, r * 0.7, r * 0.9, GREENS.stone, x, sandTop + r * 0.3, z, 7);
  }
  const body = GREENS.leaf;
  const dark = GREENS.leafDark;
  // the tall columnar cactus with two arms
  cyl(g, 0.03, 0.033, 0.34, body, -0.05, sandTop + 0.17, -0.02, 12);
  ball(g, 0.03, body, -0.05, sandTop + 0.34, -0.02, 10);
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2;
    cyl(g, 0.004, 0.004, 0.32, dark, -0.05 + Math.sin(a) * 0.03, sandTop + 0.17, -0.02 + Math.cos(a) * 0.03, 4);
  }
  tube(g, [[-0.05, sandTop + 0.14, -0.02], [-0.1, sandTop + 0.15, -0.02], [-0.125, sandTop + 0.2, -0.02], [-0.125, sandTop + 0.27, -0.02]], 0.017, body, 10);
  ball(g, 0.017, body, -0.125, sandTop + 0.275, -0.02, 8);
  tube(g, [[-0.05, sandTop + 0.2, -0.02], [-0.0, sandTop + 0.21, -0.02], [0.02, sandTop + 0.25, -0.02], [0.02, sandTop + 0.3, -0.02]], 0.015, body, 10);
  ball(g, 0.015, body, 0.02, sandTop + 0.305, -0.02, 8);
  // a ribbed barrel with a pink crown of flowers
  ellipsoid(g, 0.06, 0.055, 0.06, body, 0.1, sandTop + 0.05, 0.06, 12);
  for (let k = 0; k < 10; k++) {
    const a = (k / 10) * Math.PI * 2;
    ellipsoid(g, 0.007, 0.052, 0.007, dark, 0.1 + Math.sin(a) * 0.058, sandTop + 0.05, 0.06 + Math.cos(a) * 0.058, 5);
  }
  for (let k = 0; k < 6; k++) ball(g, 0.011, '#E58FA6', 0.1 + Math.sin(k * 1.05) * 0.022, sandTop + 0.108, 0.06 + Math.cos(k * 1.05) * 0.022, 5);
  // a prickly pear: flat pads, one growing from another, with red fruit
  const pad = (x: number, y: number, z: number, rz: number, s: number): void => {
    const m = ellipsoid(g, 0.045 * s, 0.06 * s, 0.014 * s, '#7FAE7A', x, y, z, 9);
    m.rotation.z = rz;
  };
  pad(0.05, sandTop + 0.055, -0.1, 0.1, 1);
  pad(0.09, sandTop + 0.12, -0.1, -0.5, 0.8);
  pad(0.0, sandTop + 0.11, -0.1, 0.6, 0.75);
  ball(g, 0.012, '#C8564E', 0.12, sandTop + 0.17, -0.1, 6);
  ball(g, 0.012, '#C8564E', 0.07, sandTop + 0.18, -0.095, 6);
  // small clump of baby cacti
  for (let k = 0; k < 4; k++) ball(g, 0.02 - k * 0.002, k % 2 ? dark : body, -0.14 + Math.sin(k * 2.1) * 0.03, sandTop + 0.02, 0.12 + Math.cos(k * 2.1) * 0.03, 8);
  return { group: g };
};

export const PLANTS_BUILDERS: Readonly<Record<string, ProcBuilder>> = {
  monstera,
  snakePlant,
  bambooPot,
  arecaPalm,
  birdOfParadise,
  pampasVase,
  oliveTree,
  rubberPlant,
  zzPlant,
  cactusGarden,
  ...PLANTS_SMALL_BUILDERS,
  ...PLANTS_WALL_BUILDERS,
};
