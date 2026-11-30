// Built-in pieces: the small plants (Cosmetics v2): shelf plants, window-sill pots and desk
// ornaments.

import type { Object3D } from 'three';
import { ball, box, cyl, ellipsoid, lathe, part, pot, ring, soft, tones, tube, type ProcBuilder } from './kit';
import { GLASS, GREENS, blade, glassShell } from './plantsParts';

const WOOD = '#C99A68';
const WOOD_DARK = '#8A5A3B';
const CREAM = { main: '#EFE6D2', dark: '#CFC3A8', light: '#F8F2E4' };

function streaks(p: Object3D, r: number, y0: number, y1: number, cx = 0, cz = 0): void {
  for (const a of [0.55, 0.95]) {
    const h = (y1 - y0) * (a < 0.7 ? 1 : 0.5);
    const e = ellipsoid(p, 0.0045, h / 2, 0.0025, GLASS.streak, cx + Math.sin(a + 0.4) * (r + 0.001), y0 + h / 2 + (a < 0.7 ? 0 : (y1 - y0) * 0.1), cz + Math.cos(a + 0.4) * (r + 0.001), 6);
    e.rotation.y = a + 0.4;
  }
}

const ORCHIDS: Record<string, { petal: string; lip: string }> = {
  white: { petal: '#F7F1EC', lip: '#D9628F' },
  pink: { petal: '#EFA9C4', lip: '#B83C77' },
  sunny: { petal: '#F4D56A', lip: '#C9602F' },
};

function orchidBloom(p: Object3D, x: number, y: number, z: number, yaw: number, tilt: number, petal: string, lip: string, s: number): void {
  const yawG = part('bloomYaw', p);
  yawG.position.set(x, y, z);
  yawG.rotation.y = yaw;
  const f = part('bloom', yawG);
  f.rotation.x = -tilt;
  for (const side of [-1, 1]) ellipsoid(f, 0.03 * s, 0.027 * s, 0.006 * s, petal, side * 0.024 * s, 0.002 * s, 0, 7);
  ellipsoid(f, 0.015 * s, 0.03 * s, 0.005 * s, petal, 0, 0.028 * s, -0.003 * s, 7);
  for (const side of [-1, 1]) {
    const m = ellipsoid(f, 0.011 * s, 0.026 * s, 0.005 * s, petal, side * 0.013 * s, -0.026 * s, -0.003 * s, 7);
    m.rotation.z = side * 0.3;
  }
  ellipsoid(f, 0.011 * s, 0.013 * s, 0.008 * s, lip, 0, -0.008 * s, 0.006 * s, 7);
  ball(f, 0.005 * s, '#F3E3A3', 0, 0.006 * s, 0.008 * s, 6);
}

// A moth orchid in a glazed pot: a rosette of broad leaves and a spike that arches over with five
// blooms
const orchid: ProcBuilder = (ctx) => {
  const g = part('orchid');
  const c = tones(ctx, CREAM);
  const o = ORCHIDS[ctx.look ?? 'white'] ?? (ORCHIDS.white as { petal: string; lip: string });
  lathe(
    g,
    [
      [0.001, 0],
      [0.045, 0],
      [0.054, 0.012],
      [0.066, 0.06],
      [0.07, 0.098],
      [0.062, 0.098],
    ],
    c.main,
    0,
    0,
    0,
    20,
  );
  cyl(g, 0.0685, 0.0685, 0.014, c.dark, 0, 0.088, 0, 20);
  cyl(g, 0.062, 0.062, 0.01, '#6B4F3B', 0, 0.094, 0, 16);
  const top = 0.099;
  for (let i = 0; i < 6; i++) ball(g, 0.011, i % 2 ? '#8A6A4A' : '#6B4F3B', Math.sin(i * 2.1) * 0.04, top + 0.003, Math.cos(i * 2.1) * 0.04, 5).scale.y = 0.6;
  for (let i = 0; i < 5; i++) {
    const yaw = i * 1.26 + 0.3;
    blade(
      g,
      { len: 0.15, wid: 0.06, pitch: 1.1 - 0.12 * (i % 2), bend: 0.55, profile: 'paddle', fold: 0.3, segs: 5 },
      i % 2 ? GREENS.leaf : GREENS.leafDark,
      Math.sin(yaw) * 0.012,
      top,
      Math.cos(yaw) * 0.012,
      yaw,
    );
  }
  // the stake and the spike
  cyl(g, 0.0028, 0.0028, 0.3, '#B58E5C', -0.012, top + 0.15, -0.01, 5);
  tube(g, [[0, top, 0], [0.003, top + 0.12, 0.005], [0.02, top + 0.22, 0.01], [0.06, top + 0.27, 0.02], [0.115, top + 0.265, 0.03], [0.15, top + 0.24, 0.03]], 0.0032, '#6F9A5E', 10);
  orchidBloom(g, 0.017, top + 0.17, 0.02, 0.5, 0.25, o.petal, o.lip, 0.8);
  orchidBloom(g, 0.045, top + 0.225, 0.035, 0.2, 0.2, o.petal, o.lip, 1);
  orchidBloom(g, 0.09, top + 0.268, 0.04, 0.8, 0.15, o.petal, o.lip, 1);
  orchidBloom(g, 0.128, top + 0.265, 0.025, 0.4, 0.2, o.petal, o.lip, 0.9);
  ball(g, 0.011, o.petal, 0.155, top + 0.236, 0.03, 6);
  return { group: g };
};

const succulentTrio: ProcBuilder = (ctx) => {
  const g = part('succulentTrio');
  // the tray
  box(g, 0.36, 0.012, 0.15, WOOD, 0, 0.006, 0);
  box(g, 0.36, 0.026, 0.012, WOOD, 0, 0.013, 0.069);
  box(g, 0.36, 0.026, 0.012, WOOD, 0, 0.013, -0.069);
  box(g, 0.012, 0.026, 0.126, WOOD, 0.174, 0.013, 0);
  box(g, 0.012, 0.026, 0.126, WOOD, -0.174, 0.013, 0);
  const slots = [-0.11, 0, 0.11];
  const tops: number[] = [];
  slots.forEach((x) => {
    const pg = part('pot', g);
    pg.position.set(x, 0.012, 0);
    tops.push(pot(pg, ctx, 0.045, 0.06) + 0.012);
  });
  const rosetteA = '#7FA891';
  const rosetteB = '#A9CAB4';
  // echeveria rosette: tight in the middle, opening to the outside
  const rings = [
    { n: 5, pitch: 0.25, len: 0.04, wid: 0.03, bend: -0.1, col: rosetteB, y: 0.012 },
    { n: 7, pitch: 0.7, len: 0.05, wid: 0.036, bend: 0.2, col: rosetteA, y: 0.004 },
    { n: 8, pitch: 1.15, len: 0.055, wid: 0.04, bend: 0.35, col: rosetteA, y: -0.002 },
  ];
  rings.forEach((r, k) => {
    for (let j = 0; j < r.n; j++) {
      const yaw = (j / r.n) * Math.PI * 2 + k * 0.45;
      blade(g, { len: r.len, wid: r.wid, pitch: r.pitch, bend: r.bend, profile: 'petal', fold: 0.5, segs: 3 }, r.col, -0.11 + Math.sin(yaw) * 0.004, (tops[0] as number) + r.y, Math.cos(yaw) * 0.004, yaw);
    }
  });
  // haworthia: upright pointed blades
  for (let j = 0; j < 10; j++) {
    const yaw = j * 2.4;
    blade(g, { len: 0.075 + 0.04 * (j % 3 === 0 ? 1 : 0), wid: 0.024, pitch: 0.12 + 0.07 * (j % 5), bend: 0.3, profile: 'sword', fold: 0.8, segs: 3, base: 0.6 }, GREENS.leafDark, Math.sin(yaw) * 0.006, tops[1] as number, Math.cos(yaw) * 0.006, yaw);
  }
  // barrel cactus
  const cy = (tops[2] as number) + 0.03;
  ellipsoid(g, 0.036, 0.034, 0.036, GREENS.leaf, 0.11, cy, 0, 10);
  for (let j = 0; j < 8; j++) {
    const a = (j / 8) * Math.PI * 2;
    ellipsoid(g, 0.006, 0.03, 0.006, GREENS.leafDark, 0.11 + Math.sin(a) * 0.034, cy, Math.cos(a) * 0.034, 5);
  }
  for (let j = 0; j < 5; j++) {
    const yaw = (j / 5) * Math.PI * 2;
    blade(g, { len: 0.022, wid: 0.015, pitch: 0.9, bend: 0.2, profile: 'petal', fold: 0.4, segs: 2 }, '#E58FA6', 0.11, cy + 0.03, 0, yaw);
  }
  ball(g, 0.006, '#F2D27A', 0.11, cy + 0.036, 0, 5);
  return { group: g };
};

const basilPot: ProcBuilder = (ctx) => {
  const g = part('basilPot');
  const top = pot(g, ctx, 0.07, 0.1);
  const cols = ['#6FAE5A', '#8DC46C', '#4F8F48'];
  tube(g, [[0, top - 0.01, 0], [0.004, top + 0.07, 0], [0, top + 0.14, 0.004]], 0.006, '#6F9A5E', 5);
  const tiers = [
    { y: 0.025, r: 0.032, n: 6, pitch: 1.05, len: 0.075 },
    { y: 0.07, r: 0.03, n: 6, pitch: 0.78, len: 0.072 },
    { y: 0.108, r: 0.022, n: 5, pitch: 0.5, len: 0.064 },
    { y: 0.14, r: 0.01, n: 4, pitch: 0.28, len: 0.052 },
  ];
  tiers.forEach((t, k) => {
    for (let j = 0; j < t.n; j++) {
      const yaw = (j / t.n) * Math.PI * 2 + k * 0.7;
      blade(
        g,
        { len: t.len, wid: t.len * 0.8, pitch: t.pitch, bend: 0.75, profile: 'ovate', fold: 0.5, segs: 3 },
        cols[(j + k) % 3] as string,
        Math.sin(yaw) * t.r,
        top + t.y,
        Math.cos(yaw) * t.r,
        yaw,
      );
    }
  });
  // a plain wooden tag in the soil
  const tag = box(g, 0.022, 0.07, 0.004, '#E3C197', 0.06, top + 0.025, 0.035);
  tag.rotation.set(0.1, 0.5, -0.12);
  return { group: g };
};

const lavenderPot: ProcBuilder = (ctx) => {
  const g = part('lavenderPot');
  const c = tones(ctx, { main: '#EFE6D2', dark: '#CFC3A8', light: '#F8F2E4' });
  soft(g, 0.3, 0.09, 0.12, 0.014, c.main, 0, 0.045, 0);
  box(g, 0.306, 0.014, 0.126, c.dark, 0, 0.082, 0);
  box(g, 0.27, 0.012, 0.09, GREENS.soil, 0, 0.088, 0);
  const top = 0.092;
  const n = 11;
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    const x = -0.12 + t * 0.24;
    const z = ((i * 37) % 7) * 0.012 - 0.036;
    const h = 0.2 + 0.06 * Math.sin(i * 1.7 + 1);
    const lx = (t - 0.5) * 0.09;
    tube(g, [[x, top, z], [x + lx * 0.4, top + h * 0.55, z * 0.9], [x + lx, top + h, z * 0.8]], 0.0032, '#7E9A72', 5);
    const hx = x + lx;
    const hz = z * 0.8;
    ellipsoid(g, 0.0095, 0.034, 0.0095, '#8E7BB8', hx, top + h + 0.012, hz, 6);
    ellipsoid(g, 0.0075, 0.02, 0.0075, '#A998CC', hx + 0.003, top + h + 0.032, hz, 6);
    ball(g, 0.0075, '#8E7BB8', hx - 0.004, top + h - 0.016, hz + 0.003, 5);
  }
  // grey-green tufts
  for (let i = 0; i < 12; i++) {
    const x = -0.125 + (i / 11) * 0.25;
    const yaw = i * 2.2;
    blade(g, { len: 0.09 + 0.025 * (i % 3), wid: 0.012, pitch: 0.4 + 0.1 * (i % 3), bend: 0.7, profile: 'grass', fold: 0.3, segs: 3, base: 1 }, '#8FA788', x, top, ((i % 3) - 1) * 0.025, yaw);
  }
  return { group: g };
};

// A little aloe in a handled ceramic cup: thick pointed leaves opening like a rosette.
const aloeCup: ProcBuilder = (ctx) => {
  const g = part('aloeCup');
  const c = tones(ctx, { main: '#E8D9BE', dark: '#C7B391', light: '#F4EAD8' });
  lathe(
    g,
    [
      [0.001, 0],
      [0.042, 0],
      [0.05, 0.01],
      [0.058, 0.07],
      [0.062, 0.1],
      [0.054, 0.1],
    ],
    c.main,
    0,
    0,
    0,
    20,
  );
  cyl(g, 0.0615, 0.0615, 0.012, c.dark, 0, 0.088, 0, 20);
  cyl(g, 0.055, 0.055, 0.01, GREENS.soil, 0, 0.093, 0, 16);
  // the handle on the +x side
  tube(g, [[0.058, 0.085, 0], [0.09, 0.08, 0], [0.1, 0.055, 0], [0.065, 0.03, 0]], 0.008, c.main, 10);
  const top = 0.098;
  const cols = ['#7FA77E', '#6B9A71', '#92B88A'];
  const n = 10;
  for (let j = 0; j < n; j++) {
    const yaw = j * 2.4;
    const inner = j < 4;
    blade(
      g,
      { len: inner ? 0.11 : 0.125, wid: 0.04, pitch: inner ? 0.1 + j * 0.05 : 0.35 + (j % 3) * 0.12, bend: 0.5, profile: 'strap', fold: 0.7, segs: 5 },
      cols[j % 3] as string,
      Math.sin(yaw) * 0.01,
      top,
      Math.cos(yaw) * 0.01,
      yaw,
    );
  }
  return { group: g };
};

const propagationJar: ProcBuilder = () => {
  const g = part('propagationJar');
  const jar: [number, number][] = [
    [0.001, 0],
    [0.05, 0],
    [0.058, 0.012],
    [0.062, 0.06],
    [0.058, 0.11],
    [0.044, 0.13],
    [0.036, 0.142],
    [0.037, 0.155],
    [0.042, 0.158],
  ];
  const jx = -0.04;
  glassShell(g, jar, GLASS.body, jx, 0, 0, 18);
  // the water: a slightly smaller far wall in a deeper aqua, and its bright surface
  const water: [number, number][] = [
    [0.001, 0.004],
    [0.048, 0.004],
    [0.055, 0.015],
    [0.059, 0.06],
    [0.057, 0.094],
  ];
  glassShell(g, water, GLASS.water, jx, 0, 0, 18);
  cyl(g, 0.057, 0.057, 0.004, '#BFE3EA', jx, 0.094, 0, 18);
  // rim and twine
  ring(g, 0.04, 0.0045, GLASS.rim, jx, 0.157, 0, 0);
  ring(g, 0.038, 0.0042, '#C9A878', jx, 0.136, 0, 0);
  streaks(g, 0.061, 0.02, 0.1, jx);
  // three cuttings: stem down into the water with roots, up out of the neck into leaves
  const cuts: [number, number, number][] = [
    [-0.012, 0.01, 0.0],
    [0.01, -0.006, 0.9],
    [-0.002, -0.014, 1.8],
  ];
  cuts.forEach(([dx, dz, yaw], i) => {
    const x = jx + dx;
    const topX = x + Math.sin(yaw) * 0.045;
    const topZ = dz + Math.cos(yaw) * 0.045;
    tube(g, [[x, 0.02 + i * 0.006, dz], [x, 0.1, dz], [x + (topX - x) * 0.4, 0.18 + i * 0.02, dz + (topZ - dz) * 0.4], [topX, 0.215 + i * 0.016, topZ]], 0.0034, '#6F9A5E', 8);
    // leaves on the cutting
    blade(g, { len: 0.075, wid: 0.065, pitch: 1.0, bend: 0.5, profile: 'heart', base: 0.5, lobe: 0.015, fold: 0.2, segs: 4 }, i % 2 ? GREENS.leafDark : GREENS.leaf, topX, 0.215 + i * 0.016, topZ, yaw);
    blade(g, { len: 0.06, wid: 0.05, pitch: 0.4, bend: 0.4, profile: 'heart', base: 0.5, lobe: 0.012, fold: 0.2, segs: 3 }, GREENS.leaf, x + (topX - x) * 0.4, 0.18 + i * 0.02, dz + (topZ - dz) * 0.4, yaw + 2.2);
    // white roots in the water
    for (let r = 0; r < 3; r++) {
      const rx = x + (r - 1) * 0.011;
      tube(g, [[x, 0.02 + i * 0.006, dz], [rx, 0.012, dz + (r - 1) * 0.01], [rx + (r - 1) * 0.006, 0.0075, dz + 0.012 * (r - 1)]], 0.0016, '#F0E8D4', 4);
    }
  });
  // a bud vial with one cutting
  const vx = 0.058;
  glassShell(g, [[0.001, 0], [0.024, 0], [0.028, 0.01], [0.028, 0.07], [0.02, 0.085], [0.02, 0.1], [0.024, 0.102]], GLASS.body, vx, 0, 0.01, 14);
  glassShell(g, [[0.001, 0.003], [0.023, 0.003], [0.027, 0.012], [0.027, 0.056]], GLASS.water, vx, 0, 0.01, 14);
  cyl(g, 0.0268, 0.0268, 0.004, '#BFE3EA', vx, 0.056, 0.01, 14);
  tube(g, [[vx, 0.012, 0.01], [vx, 0.09, 0.01], [vx + 0.014, 0.14, 0.012], [vx + 0.03, 0.165, 0.014]], 0.003, '#6F9A5E', 8);
  blade(g, { len: 0.07, wid: 0.06, pitch: 1.0, bend: 0.5, profile: 'heart', base: 0.5, lobe: 0.014, fold: 0.2, segs: 4 }, GREENS.leaf, vx + 0.03, 0.165, 0.014, 1.4);
  blade(g, { len: 0.05, wid: 0.045, pitch: 0.5, bend: 0.4, profile: 'heart', base: 0.5, lobe: 0.01, fold: 0.2, segs: 3 }, GREENS.leafDark, vx + 0.008, 0.11, 0.011, -0.6);
  tube(g, [[vx, 0.012, 0.01], [vx - 0.008, 0.008, 0.012], [vx - 0.012, 0.005, 0.016]], 0.0015, '#F0E8D4', 4);
  tube(g, [[vx, 0.012, 0.01], [vx + 0.006, 0.008, 0.016], [vx + 0.012, 0.006, 0.02]], 0.0015, '#F0E8D4', 4);
  streaks(g, 0.027, 0.015, 0.07, vx, 0.01);
  return { group: g };
};

// A bonsai in a shallow glazed pot: a twisting trunk, cloud pads of leaves, a mossy bed and a small
// rock
const bonsaiTray: ProcBuilder = (ctx) => {
  const g = part('bonsaiTray');
  const c = tones(ctx, { main: '#6C7F96', dark: '#4F6076', light: '#8FA0B4' });
  // the pot: a rounded rectangle with a foot and a rim
  soft(g, 0.27, 0.05, 0.17, 0.012, c.main, 0, 0.03, 0);
  soft(g, 0.285, 0.014, 0.185, 0.006, c.dark, 0, 0.052, 0);
  for (const [x, z] of [[-0.1, -0.06], [0.1, -0.06], [-0.1, 0.06], [0.1, 0.06]] as const) box(g, 0.04, 0.012, 0.03, c.dark, x, 0.006, z);
  box(g, 0.25, 0.012, 0.15, GREENS.mossDark, 0, 0.056, 0);
  // moss bed
  const moss = [GREENS.moss, '#93B06B'];
  for (let i = 0; i < 9; i++) {
    const a = i * 2.2;
    const d = 0.04 + 0.05 * ((i * 0.37) % 1);
    ellipsoid(g, 0.038, 0.016, 0.034, moss[i % 2] as string, Math.cos(a) * d * 1.5, 0.062, Math.sin(a) * d, 7);
  }
  // a rock
  ellipsoid(g, 0.034, 0.022, 0.026, GREENS.stone, -0.085, 0.07, 0.03, 7);
  ellipsoid(g, 0.02, 0.015, 0.018, GREENS.stoneDark, -0.07, 0.065, 0.052, 6);
  // the trunk: an S-curve with a low branch
  const bark = '#6B5444';
  tube(g, [[0.02, 0.06, 0.0], [0.035, 0.1, 0.01], [-0.005, 0.15, 0.0], [-0.02, 0.2, -0.005], [0.0, 0.24, 0.0]], 0.014, bark, 10);
  tube(g, [[0.04, 0.09, 0.01], [0.08, 0.13, 0.02], [0.1, 0.16, 0.025]], 0.008, bark, 6);
  tube(g, [[-0.015, 0.17, -0.002], [-0.07, 0.19, -0.01], [-0.09, 0.2, -0.012]], 0.007, bark, 6);
  cyl(g, 0.026, 0.032, 0.02, bark, 0.02, 0.066, 0, 8);
  // foliage pads
  const pads: [number, number, number, number, number][] = [
    [0.0, 0.265, 0.0, 0.075, 0.034],
    [0.11, 0.185, 0.028, 0.06, 0.028],
    [-0.095, 0.22, -0.01, 0.058, 0.026],
  ];
  const greens = ['#4E8660', '#5F9A6C', '#3E7052'];
  pads.forEach(([x, y, z, r, h], i) => {
    ellipsoid(g, r, h, r * 0.92, greens[0] as string, x, y, z, 9);
    ellipsoid(g, r * 0.7, h * 0.8, r * 0.64, greens[1] as string, x + 0.006, y + h * 0.55, z + 0.004, 8);
    ellipsoid(g, r * 0.9, h * 0.5, r * 0.8, greens[2] as string, x, y - h * 0.55, z, 8);
    void i;
  });
  ellipsoid(g, 0.036, 0.022, 0.034, greens[1] as string, 0.0, 0.31, 0.0, 8);
  return { group: g };
};

const terrarium: ProcBuilder = (ctx) => {
  const g = part('terrarium');
  const desert = ctx.look === 'desert';
  // the base
  cyl(g, 0.105, 0.11, 0.022, WOOD, 0, 0.011, 0, 22);
  cyl(g, 0.1, 0.1, 0.008, WOOD_DARK, 0, 0.026, 0, 22);
  // the cloche: a dome, far wall only
  const R = 0.092;
  const H = 0.2;
  const prof: [number, number][] = [[R + 0.004, 0.03]];
  for (let k = 0; k <= 8; k++) {
    const a = (k / 8) * (Math.PI / 2);
    prof.push([Math.max(0.001, R * Math.cos(a) ** 0.9), 0.034 + H * Math.sin(a)]);
  }
  glassShell(g, prof, GLASS.body, 0, 0, 0, 22);
  // streaks of light on the near side, high on the dome
  for (const [a, y, half] of [[0.75, 0.15, 0.035], [1.1, 0.12, 0.016]] as const) {
    const r = R * Math.cos(Math.asin((y - 0.034) / H)) ** 0.9 + 0.001;
    const e = ellipsoid(g, 0.0042, half, 0.0025, GLASS.streak, Math.sin(a) * r, y, Math.cos(a) * r, 6);
    e.rotation.y = a;
  }
  // the knob
  ball(g, 0.016, WOOD, 0, 0.034 + H + 0.012, 0, 10);
  cyl(g, 0.008, 0.01, 0.01, WOOD_DARK, 0, 0.034 + H - 0.002, 0, 8);
  // inside
  if (desert) {
    ellipsoid(g, 0.085, 0.022, 0.085, '#E5CFA0', 0, 0.034, 0, 12);
    ellipsoid(g, 0.05, 0.02, 0.05, '#D8BE88', -0.01, 0.042, 0.01, 10);
    ellipsoid(g, 0.026, 0.05, 0.026, GREENS.leaf, 0.03, 0.08, 0.0, 8);
    ellipsoid(g, 0.012, 0.024, 0.012, GREENS.leaf, 0.052, 0.088, 0.0, 6).rotation.z = -0.5;
    for (let j = 0; j < 8; j++) blade(g, { len: 0.045, wid: 0.016, pitch: 0.15 + 0.1 * (j % 4), bend: 0.4, profile: 'sword', fold: 0.6, segs: 3, base: 0.6 }, GREENS.leafDark, -0.04 + Math.sin(j) * 0.004, 0.05, 0.02 + Math.cos(j) * 0.004, j * 2.2);
    ellipsoid(g, 0.026, 0.018, 0.022, GREENS.stone, -0.04, 0.054, -0.03, 7);
    ball(g, 0.012, GREENS.stoneDark, -0.01, 0.048, -0.045, 6);
  } else {
    ellipsoid(g, 0.082, 0.024, 0.082, GREENS.mossDark, 0, 0.036, 0, 12);
    ellipsoid(g, 0.066, 0.034, 0.062, GREENS.moss, 0.004, 0.046, 0, 12);
    ellipsoid(g, 0.04, 0.03, 0.04, '#93B06B', -0.02, 0.06, 0.02, 10);
    ellipsoid(g, 0.028, 0.022, 0.028, GREENS.moss, 0.035, 0.07, -0.018, 8);
    ellipsoid(g, 0.03, 0.022, 0.024, GREENS.stone, 0.03, 0.058, 0.03, 7);
    // a tiny fern and a sprout
    for (let j = 0; j < 7; j++) {
      const yaw = j * 0.9;
      blade(g, { len: 0.075 - 0.006 * (j % 3), wid: 0.02, pitch: 0.45 + 0.12 * (j % 3), bend: 0.7, profile: 'lance', fold: 0.4, segs: 3 }, j % 2 ? GREENS.leaf : GREENS.leafDark, -0.02, 0.085, 0.02, yaw);
    }
    tube(g, [[-0.048, 0.06, -0.03], [-0.05, 0.1, -0.03], [-0.04, 0.125, -0.028]], 0.0025, GREENS.leafDark, 5);
    blade(g, { len: 0.04, wid: 0.03, pitch: 0.8, bend: 0.4, profile: 'ovate', fold: 0.4, segs: 3 }, GREENS.leaf, -0.04, 0.125, -0.028, 0.5);
    blade(g, { len: 0.04, wid: 0.03, pitch: 0.8, bend: 0.4, profile: 'ovate', fold: 0.4, segs: 3 }, GREENS.leaf, -0.04, 0.125, -0.028, 3.6);
    // a tiny mushroom
    cyl(g, 0.004, 0.005, 0.02, GLASS.streak, -0.045, 0.08, 0.045, 6);
    ellipsoid(g, 0.014, 0.008, 0.014, '#D98A6A', -0.045, 0.093, 0.045, 7);
  }
  return { group: g };
};

const TULIP_COLOURS: Record<string, string[]> = {
  mixed: ['#D6584E', '#EFC24C', '#E8A0B4', '#F5EFE6'],
  red: ['#D6584E', '#E36F5C'],
  pink: ['#E8A0B4', '#F2BBC9'],
  yellow: ['#EFC24C', '#F6D676'],
};

/** One tulip: a stem and a cup of four petals that lean in at the tip */
function tulip(p: Object3D, x: number, y: number, z: number, lean: number, colour: string, light: string): void {
  void lean;
  for (let k = 0; k < 4; k++) {
    const yaw = k * (Math.PI / 2) + 0.4;
    blade(p, { len: 0.075, wid: 0.048, pitch: 0.22, bend: -0.42, profile: 'petal', fold: 0.55, segs: 4 }, k % 2 ? light : colour, x + Math.sin(yaw) * 0.01, y, z + Math.cos(yaw) * 0.01, yaw);
  }
}

/** Tulips in a glass jar of water */
const tulipJar: ProcBuilder = (ctx) => {
  const g = part('tulipJar');
  const cols = TULIP_COLOURS[ctx.look ?? 'mixed'] ?? (TULIP_COLOURS.mixed as string[]);
  const jar: [number, number][] = [
    [0.001, 0],
    [0.056, 0],
    [0.068, 0.014],
    [0.07, 0.08],
    [0.064, 0.125],
    [0.07, 0.134],
  ];
  glassShell(g, jar, GLASS.body, 0, 0, 0, 20);
  glassShell(g, [[0.001, 0.005], [0.054, 0.005], [0.066, 0.017], [0.068, 0.092]], GLASS.water, 0, 0, 0, 20);
  cyl(g, 0.0675, 0.0675, 0.004, '#BFE3EA', 0, 0.092, 0, 20);
  ring(g, 0.067, 0.005, GLASS.rim, 0, 0.131, 0, 0);
  streaks(g, 0.07, 0.02, 0.1);
  const stems: [number, number, number, number][] = [
    [0.0, 0.0, 0.34, 0],
    [0.04, 0.02, 0.3, 0.7],
    [-0.04, 0.02, 0.31, 2.2],
    [0.03, -0.045, 0.27, 1.2],
    [-0.035, -0.04, 0.28, 3.4],
    [0.07, -0.01, 0.23, 0.9],
    [-0.07, 0.0, 0.22, 2.9],
  ];
  stems.forEach(([x, z, h, yaw], i) => {
    const sx = Math.sin(yaw) * 0.035 + x * 0.3;
    const sz = Math.cos(yaw) * 0.035 + z * 0.3;
    tube(g, [[x * 0.2, 0.02, z * 0.2], [x * 0.6, 0.16, z * 0.6], [x + sx * 0.3, h * 0.7, z + sz * 0.3], [x + sx * 0.5, h, z + sz * 0.5]], 0.0035, GREENS.stem, 8);
    tulip(g, x + sx * 0.5, h - 0.004, z + sz * 0.5, 0, cols[i % cols.length] as string, cols[(i + 1) % cols.length] as string);
  });
  // leaves arching out over the lip
  for (let i = 0; i < 5; i++) {
    const yaw = i * 1.3 + 0.2;
    blade(g, { len: 0.17 + 0.03 * (i % 2), wid: 0.032, pitch: 0.35 + 0.1 * (i % 3), bend: 1.0, profile: 'strap', fold: 0.5, segs: 6 }, i % 2 ? '#7CA882' : '#6C9A74', Math.sin(yaw) * 0.025, 0.13, Math.cos(yaw) * 0.025, yaw);
  }
  return { group: g };
};

const sunflowerJug: ProcBuilder = (ctx) => {
  const g = part('sunflowerJug');
  const c = tones(ctx, { main: '#E8D9BE', dark: '#C7B391', light: '#F4EAD8' });
  const h = 0.17;
  lathe(
    g,
    [
      [0.001, 0],
      [0.058, 0],
      [0.064, 0.012],
      [0.082, 0.08],
      [0.07, 0.14],
      [0.052, 0.158],
      [0.056, h],
      [0.046, h],
      [0.04, h - 0.02],
    ],
    c.main,
    0,
    0,
    0,
    20,
  );
  cyl(g, 0.0835, 0.0835, 0.014, c.dark, 0, 0.07, 0, 20);
  cyl(g, 0.0825, 0.0825, 0.01, c.dark, 0, 0.1, 0, 20);
  cyl(g, 0.057, 0.057, 0.01, c.light, 0, h - 0.004, 0, 16);
  // the handle on the +x side
  tube(g, [[0.054, 0.15, 0], [0.1, 0.145, 0], [0.108, 0.09, 0], [0.076, 0.055, 0]], 0.009, c.main, 10);
  const heads: [number, number, number, number, number][] = [
    // x, z of the stem top, height, yaw of the face, tilt
    [0.06, 0.035, 0.3, 0.6, 0.95],
    [-0.045, 0.06, 0.25, -0.9, 0.85],
    [-0.03, -0.065, 0.2, 3.4, 0.8],
  ];
  heads.forEach(([x, z, H, yaw, tilt]) => {
    tube(g, [[x * 0.1, h - 0.03, z * 0.1], [x * 0.5, h + H * 0.5, z * 0.5], [x, h + H, z]], 0.0065, GREENS.stem, 8);
    const yawG = part('headYaw', g);
    yawG.position.set(x, h + H, z);
    yawG.rotation.y = yaw;
    const head = part('head', yawG);
    head.rotation.x = tilt;
    // green sepals behind, the seed disc, and two rings of petals
    ellipsoid(head, 0.034, 0.012, 0.034, GREENS.leafDark, 0, -0.01, 0, 10);
    cyl(head, 0.03, 0.03, 0.014, '#5A3E2B', 0, 0.002, 0, 12);
    ball(head, 0.014, '#7C5638', 0, 0.01, 0, 8).scale.y = 0.5;
    for (let k = 0; k < 14; k++) {
      const a = (k / 14) * Math.PI * 2;
      blade(head, { len: 0.045, wid: 0.017, pitch: 1.35, bend: 0.25, profile: 'lance', fold: 0.3, segs: 2 }, k % 2 ? '#F2C23E' : '#E9A52E', Math.sin(a) * 0.028, 0.003, Math.cos(a) * 0.028, a);
    }
  });
  // two broad leaves
  for (const [x, z, y, yaw] of [[0.02, 0.0, 0.14, 1.8], [-0.015, 0.012, 0.1, 4.4]] as const) {
    tube(g, [[0, h - 0.02, 0], [x * 0.5, h + y * 0.5, z * 0.5], [x, h + y, z]], 0.005, GREENS.stem, 6);
    blade(g, { len: 0.1, wid: 0.085, pitch: 0.9, bend: 0.6, profile: 'heart', base: 0.5, lobe: 0.015, fold: 0.2, segs: 4 }, GREENS.leaf, x, h + y, z, yaw);
  }
  return { group: g };
};

// A bud vase of dried flowers
const driedBunch: ProcBuilder = (ctx) => {
  const g = part('driedBunch');
  const c = tones(ctx, { main: '#EFE6D2', dark: '#CFC3A8', light: '#F8F2E4' });
  const vh = 0.15;
  lathe(
    g,
    [
      [0.001, 0],
      [0.036, 0],
      [0.043, 0.01],
      [0.054, 0.065],
      [0.032, 0.12],
      [0.023, 0.135],
      [0.028, vh],
      [0.021, vh],
      [0.017, vh - 0.012],
    ],
    c.main,
    0,
    0,
    0,
    18,
  );
  cyl(g, 0.0545, 0.0545, 0.012, c.dark, 0, 0.055, 0, 18);
  const wheat = '#D9B66E';
  const tail = '#EDE3CC';
  const gold = '#E9B63A';
  const sage = '#8E9F82';
  const stalk = '#BFA070';
  // tilt about x and z (radians), stem length, and what it carries
  const sp: [number, number, number, string][] = [
    [0.0, 0.0, 0.36, 'plume'],
    [0.22, 0.06, 0.32, 'tail'],
    [-0.22, 0.03, 0.33, 'wheat'],
    [0.08, -0.22, 0.29, 'gold'],
    [-0.1, 0.22, 0.27, 'tail'],
    [0.36, -0.03, 0.23, 'gold'],
    [-0.36, -0.06, 0.24, 'sprig'],
    [0.18, 0.27, 0.26, 'sprig'],
    [-0.16, -0.26, 0.29, 'wheat'],
    [0.05, 0.08, 0.41, 'wheat'],
    [0.28, 0.2, 0.22, 'wheat'],
    [-0.27, 0.18, 0.2, 'gold'],
    [0.0, -0.12, 0.38, 'tail'],
    [-0.04, 0.14, 0.34, 'plume'],
  ];
  sp.forEach(([tx, tz, H, kind]) => {
    const s = part('stem', g);
    s.position.set(tx * 0.04, vh - 0.02, tz * 0.04);
    s.rotation.set(tz, 0, -tx);
    cyl(s, 0.0032, 0.004, H * 0.85 - 0.06, stalk, 0, (H * 0.85 - 0.06) / 2, 0, 5);
    const y = H * 0.85 - 0.06;
    if (kind === 'wheat') {
      ellipsoid(s, 0.0095, 0.04, 0.0095, wheat, 0, y + 0.03, 0, 6);
      for (const side of [-1, 1]) blade(s, { len: 0.055, wid: 0.005, pitch: 0.05 * side + 0.1, bend: 0.1, profile: 'needle', fold: 0, segs: 2 }, '#E5C98A', side * 0.004, y + 0.045, 0, side * 1.57);
    } else if (kind === 'tail') {
      ellipsoid(s, 0.02, 0.032, 0.02, tail, 0, y + 0.024, 0, 7);
    } else if (kind === 'gold') {
      ball(s, 0.021, gold, 0, y + 0.016, 0, 8);
    } else if (kind === 'plume') {
      ellipsoid(s, 0.026, 0.07, 0.026, '#E4D6B8', 0, y + 0.045, 0, 7);
      ellipsoid(s, 0.018, 0.05, 0.018, tail, 0.004, y + 0.06, 0.004, 7);
    } else {
      for (let j = 0; j < 5; j++) blade(s, { len: 0.05, wid: 0.034, pitch: 0.5, bend: 0.3, profile: 'ovate', fold: 0.3, segs: 2 }, sage, 0, y - j * 0.04 + 0.02, 0, j * 2.4);
      blade(s, { len: 0.05, wid: 0.034, pitch: 0.05, bend: 0.1, profile: 'ovate', fold: 0.3, segs: 2 }, sage, 0, y + 0.02, 0, 0);
    }
  });
  return { group: g };
};

export const PLANTS_SMALL_BUILDERS: Readonly<Record<string, ProcBuilder>> = {
  orchid,
  succulentTrio,
  basilPot,
  lavenderPot,
  aloeCup,
  propagationJar,
  bonsaiTray,
  terrarium,
  tulipJar,
  sunflowerJug,
  driedBunch,
};
