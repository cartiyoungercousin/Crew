// Wall pieces, part two

import { Group } from 'three';
import {
  PAL,
  ball,
  box,
  cone,
  cyl,
  darken,
  ellipsoid,
  lathe,
  lighten,
  mix,
  moving,
  part,
  ring,
  soft,
  tones,
  tube,
  type ItemMotion,
  type ProcBuilder,
} from './kit';
import { archPoints, disc, slab, wedge } from './wallArtKit';

const kScale = (motion: ItemMotion): number => (motion === 'still' ? 0 : motion === 'lean' ? 0.6 : 1);

export const ukulele: ProcBuilder = (ctx) => {
  const g = part('ukulele');
  const t = tones(ctx, { main: '#DDAE6E', dark: '#8A5A3B', light: '#EBCB97' });
  const ink = '#2A211C';
  // the body: sides and back, then the soundboard in front of them
  ellipsoid(g, 0.105, 0.1, 0.037, t.dark, 0, 0.1, 0.037, 16);
  ellipsoid(g, 0.08, 0.075, 0.037, t.dark, 0, 0.245, 0.037, 16);
  ellipsoid(g, 0.098, 0.094, 0.012, t.main, 0, 0.1, 0.068, 16);
  ellipsoid(g, 0.073, 0.069, 0.012, t.main, 0, 0.245, 0.068, 16);
  // sound hole with its ring, and the bridge
  disc(g, 0.028, 0.003, ink, 0, 0.215, 0.0805, 20);
  ring(g, 0.033, 0.0035, t.light, 0, 0.215, 0.0805, 0, 0);
  box(g, 0.07, 0.014, 0.01, t.dark, 0, 0.06, 0.085);
  box(g, 0.05, 0.004, 0.012, t.light, 0, 0.0675, 0.085);
  // the neck, its fingerboard and frets, the nut
  box(g, 0.04, 0.27, 0.026, t.dark, 0, 0.43, 0.052);
  box(g, 0.036, 0.27, 0.014, '#3A2E28', 0, 0.43, 0.071);
  for (const y of [0.34, 0.385, 0.425, 0.46, 0.49, 0.515]) box(g, 0.038, 0.0025, 0.002, PAL.brass, 0, y, 0.0785);
  box(g, 0.036, 0.006, 0.012, t.light, 0, 0.5625, 0.072);
  // the headstock and its four pegs
  slab(g, [[-0.026, 0], [0.026, 0], [0.032, 0.085], [-0.032, 0.085]], 0.022, t.dark, 0, 0.56, 0.04);
  for (const y of [0.578, 0.612]) {
    for (const s of [-1, 1]) {
      cyl(g, 0.0045, 0.0045, 0.026, PAL.metal, s * 0.036, y, 0.051, 6).rotation.z = Math.PI / 2;
      ball(g, 0.0105, t.light, s * 0.054, y, 0.051, 8);
    }
  }
  // four strings
  for (const x of [-0.0135, -0.0045, 0.0045, 0.0135]) box(g, 0.0018, 0.495, 0.0018, '#EDE7D8', x, 0.3125, 0.0845);
  // the wall hook: a little plate behind the neck and a brass arm that cradles the headstock
  soft(g, 0.07, 0.1, 0.014, 0.006, PAL.woodDark, 0, 0.56, 0.007);
  tube(g, [[0, 0.553, 0.012], [0, 0.553, 0.09], [0, 0.572, 0.11], [0, 0.665, 0.11]], 0.0075, PAL.brass, 10);
  return { group: g };
};

const DREAM_LOOKS: Record<string, readonly [string, string, string]> = {
  boho: ['#F1E6D2', '#C97B55', '#8FA68A'],
  ocean: ['#F1E6D2', '#6C7F96', '#3F5679'],
  dusk: ['#E8B8A8', '#7A5C7E', '#D1A64A'],
};

export const dreamcatcher: ProcBuilder = (ctx) => {
  const g = part('dreamcatcher');
  const [f0, f1, f2] = DREAM_LOOKS[ctx.look ?? 'boho'] ?? DREAM_LOOKS.boho!;
  const cy = 0.6;
  const R = 0.15;
  const z = 0.012;
  const willow = '#B08A5A';
  ring(g, R, 0.009, willow, 0, cy, z, 0, 0);
  // a suede binding wound round the lower half of the hoop
  for (let i = 0; i < 10; i++) {
    const a = Math.PI * 1.1 + (i / 9) * Math.PI * 0.8;
    const m = ellipsoid(g, 0.011, 0.0135, 0.0135, f1, Math.cos(a) * R, cy + Math.sin(a) * R, z, 8);
    m.rotation.z = a + Math.PI / 2;
  }
  // the web: threads across, and three rings of thread
  const thread = '#EFE6D2';
  for (let k = 0; k < 4; k++) box(g, 0.0035, R * 2 - 0.012, 0.0035, thread, 0, cy, z).rotation.z = (k * Math.PI) / 4;
  ring(g, 0.1, 0.0028, thread, 0, cy, z, 0, 0);
  ring(g, 0.062, 0.0028, thread, 0, cy, z, 0, 0);
  ring(g, 0.028, 0.0028, thread, 0, cy, z, 0, 0);
  ball(g, 0.016, '#6FA8A0', 0, cy, z, 10);
  ball(g, 0.012, f2, -R, cy, z, 8);
  ball(g, 0.012, f2, R, cy, z, 8);
  // the loop up to a nail
  const cord = darken(thread, 0.3);
  tube(g, [[-0.045, cy + 0.143, z], [-0.02, cy + 0.17, z], [0, cy + 0.19, z]], 0.0035, cord, 8);
  tube(g, [[0.045, cy + 0.143, z], [0.02, cy + 0.17, z], [0, cy + 0.19, z]], 0.0035, cord, 8);
  ball(g, 0.011, PAL.brass, 0, cy + 0.19, z, 8);
  // five strands with a bead and a feather each
  const strands: readonly (readonly [number, number, number, string])[] = [
    [-0.125, 0.36, 0.06, f2],
    [-0.065, 0.3, 0.085, f1],
    [0, 0.25, 0.125, f0],
    [0.065, 0.3, 0.085, f1],
    [0.125, 0.36, 0.06, f2],
  ];
  for (const [x, end, len, c] of strands) {
    const top = cy - Math.sqrt(R * R - x * x);
    const mid = (top + end) / 2;
    box(g, 0.0035, top - end, 0.0035, cord, x, mid, z);
    ball(g, 0.0105, '#6FA8A0', x, mid, z, 8);
    ball(g, 0.0095, f2 === c ? f1 : f2, x, end + (top - end) * 0.2, z, 8);
    ellipsoid(g, 0.03, len, 0.005, c, x, end - len + 0.012, z, 10);
    box(g, 0.0035, len * 1.9, 0.0035, darken(c, 0.25), x, end - len + 0.012, z + 0.005);
  }
  return { group: g };
};

// One paper crane hanging by its back: the origin is the top of its body, it faces +z.
function crane(parent: Group, color: string, dark: string): void {
  const c = new Group();
  c.scale.setScalar(1.25);
  parent.add(c);
  ellipsoid(c, 0.014, 0.02, 0.045, color, 0, -0.02, 0, 10);
  const w1 = ellipsoid(c, 0.06, 0.0045, 0.032, dark, -0.047, -0.01, -0.002, 10);
  w1.rotation.z = -0.42;
  const w2 = ellipsoid(c, 0.06, 0.0045, 0.032, dark, 0.047, -0.01, -0.002, 10);
  w2.rotation.z = 0.42;
  tube(c, [[0, -0.016, 0.035], [0, 0.0, 0.062], [0, 0.014, 0.076]], 0.0048, color, 8);
  const beak = cone(c, 0.006, 0.022, '#D9A94E', 0, 0.013, 0.09, 6);
  beak.rotation.x = Math.PI / 2;
  tube(c, [[0, -0.022, -0.036], [0, -0.012, -0.066], [0, 0.0, -0.08]], 0.0042, color, 8);
}

const CRANE_LOOKS: Record<string, readonly [string, string, string]> = {
  warm: ['#C97B55', '#D9A94E', '#8FA68A'],
  cool: ['#6C7F96', '#8FA68A', '#E2C79A'],
  mono: ['#F1E6D2', '#C9BBA2', '#8A7D6C'],
};

export const craneMobile: ProcBuilder = (ctx) => {
  const g = part('craneMobile');
  const cols = CRANE_LOOKS[ctx.look ?? 'warm'] ?? CRANE_LOOKS.warm!;
  const wood = PAL.woodDark;
  const barY = 0.74;
  const barZ = 0.218;
  // the bracket: a plate on the wall, an arm out, a crossbar with a knob at each end
  soft(g, 0.07, 0.15, 0.014, 0.006, wood, 0, 0.7, 0.007);
  box(g, 0.02, 0.02, 0.22, wood, 0, barY, 0.115);
  box(g, 0.62, 0.016, 0.018, wood, 0, barY, barZ);
  ball(g, 0.018, wood, -0.31, barY, barZ, 8);
  ball(g, 0.018, wood, 0.31, barY, barZ, 8);
  const spins: Group[] = [];
  const hangs: readonly (readonly [number, number, number, number])[] = [
    [-0.24, 0.36, 0, 0.5],
    [0, 0.69, 1, -0.4],
    [0.24, 0.5, 2, 0.3],
  ];
  for (const [x, len, i, rest] of hangs) {
    const h = moving(new Group());
    h.position.set(x, barY - 0.008, barZ);
    h.userData.rest = rest;
    g.add(h);
    box(h, 0.0032, len, 0.0032, '#BDB2A0', 0, -len / 2, 0);
    ball(h, 0.0085, cols[(i + 1) % 3] as string, 0, -len * 0.45, 0, 8);
    const hc = cols[i] as string;
    crane(h, hc, mix(hc, '#2E221B', 0.2));
    h.children[h.children.length - 1]!.position.y = -len;
    spins.push(h);
  }
  const set = (t: number, motion: ItemMotion): void => {
    const k = kScale(motion);
    spins.forEach((h, n) => {
      h.rotation.y = (h.userData.rest as number) + Math.sin(t * 0.22 + n * 2.1) * 0.7 * k;
    });
  };
  set(0, 'still');
  return { group: g, animate: set };
};

export const roundClock: ProcBuilder = (ctx) => {
  const g = part('roundClock');
  const t = tones(ctx, { main: '#B98657', dark: '#7A4E2F', light: '#D9AE7A' });
  const ink = '#3A2E28';
  const cy = 0.253;
  disc(g, 0.245, 0.02, t.dark, 0, cy, 0.01, 36);
  ring(g, 0.225, 0.028, t.main, 0, cy, 0.028, 0, 0);
  disc(g, 0.2, 0.012, '#F6EFE0', 0, cy, 0.026, 36);
  ring(g, 0.197, 0.004, t.light, 0, cy, 0.032, 0, 0);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const big = i % 3 === 0;
    const r = big ? 0.16 : 0.17;
    const m = box(g, big ? 0.014 : 0.008, big ? 0.04 : 0.024, 0.004, big ? '#B24A3E' : ink, Math.sin(a) * r, cy + Math.cos(a) * r, 0.034);
    m.rotation.z = -a;
  }
  const hand = (len: number, wid: number, tail: number, z: number, color: string): Group => {
    const h = moving(new Group());
    h.position.set(0, cy, z);
    box(h, wid, len + tail, 0.005, color, 0, (len - tail) / 2, 0);
    g.add(h);
    return h;
  };
  const hour = hand(0.098, 0.022, 0.02, 0.038, ink);
  const minute = hand(0.158, 0.014, 0.024, 0.044, ink);
  const second = hand(0.17, 0.005, 0.04, 0.05, '#B24A3E');
  ball(second, 0.009, '#B24A3E', 0, -0.04, 0, 8);
  const cap = ball(g, 0.014, '#B24A3E', 0, cy, 0.054, 10);
  cap.scale.z = 0.5;
  const TAU = Math.PI * 2;
  const pose = (h: number, m: number, s: number): void => {
    hour.rotation.z = -(((h % 12) + m / 60) / 12) * TAU;
    minute.rotation.z = -((m + s / 60) / 60) * TAU;
    second.rotation.z = -(s / 60) * TAU;
  };
  pose(10, 10, 0);
  return {
    group: g,
    animate: (_t, motion) => {
      if (motion === 'still') return pose(10, 10, 0);
      const d = new Date();
      pose(d.getHours(), d.getMinutes(), d.getSeconds());
    },
  };
};

export const cuckooClock: ProcBuilder = (ctx) => {
  const g = part('cuckooClock');
  const t = tones(ctx, { main: '#B07A4A', dark: '#6E452B', light: '#D9AE7A' });
  const ink = '#3A2E28';
  const bodyY = 0.47;
  // the house: a body, a gable above it and a pitched roof with a finial
  box(g, 0.24, 0.22, 0.13, t.main, 0, bodyY, 0.065);
  slab(g, [[-0.12, 0], [0.12, 0], [0.12, 0.034], [0, 0.13], [-0.12, 0.034]], 0.13, t.main, 0, bodyY + 0.11, 0);
  const a = 0.17;
  const b = 0.15;
  const slope = Math.atan2(b, a);
  const len = Math.hypot(a, b) + 0.012;
  const eave = bodyY + 0.11 + 0.005;
  const roofL = box(g, len, 0.024, 0.16, t.dark, -a / 2, eave + b / 2, 0.08);
  roofL.rotation.z = slope;
  const roofR = box(g, len, 0.024, 0.16, t.dark, a / 2, eave + b / 2, 0.08);
  roofR.rotation.z = -slope;
  box(g, 0.026, 0.022, 0.165, t.dark, 0, eave + b + 0.004, 0.08);
  ball(g, 0.02, t.light, 0, eave + b + 0.028, 0.08, 10);
  // the little door the bird lives behind, with a perch
  slab(g, archPoints(0.074, 0.088), 0.005, t.light, 0, bodyY + 0.11 - 0.002, 0.13);
  slab(g, archPoints(0.056, 0.07), 0.005, ink, 0, bodyY + 0.11 + 0.007, 0.135);
  box(g, 0.05, 0.008, 0.026, t.light, 0, bodyY + 0.11 - 0.004, 0.14);
  ball(g, 0.0075, PAL.brass, 0.012, bodyY + 0.135, 0.14, 6);
  // the face, with a brass rim, four marks and hands at ten past ten
  const fy = bodyY - 0.015;
  disc(g, 0.07, 0.008, '#F6EFE0', 0, fy, 0.134, 28);
  ring(g, 0.072, 0.006, PAL.brass, 0, fy, 0.136, 0, 0);
  for (let i = 0; i < 4; i++) {
    const ang = (i / 4) * Math.PI * 2;
    box(g, 0.008, 0.016, 0.003, ink, Math.sin(ang) * 0.054, fy + Math.cos(ang) * 0.054, 0.139).rotation.z = -ang;
  }
  box(g, 0.009, 0.036, 0.003, ink, -0.011, fy + 0.014, 0.141).rotation.z = 0.5;
  box(g, 0.007, 0.052, 0.003, ink, 0.016, fy + 0.019, 0.143).rotation.z = -1.05;
  ball(g, 0.007, PAL.brass, 0, fy, 0.144, 6);
  // carved corner posts and leaves
  for (const s of [-1, 1]) {
    box(g, 0.014, 0.22, 0.014, t.dark, s * 0.117, bodyY, 0.137);
    ellipsoid(g, 0.026, 0.011, 0.006, t.light, s * 0.082, bodyY - 0.085, 0.137, 8).rotation.z = s * 0.5;
  }
  // the foot, the pendulum on its pin, and the two cone weights on chains
  box(g, 0.2, 0.028, 0.11, t.dark, 0, bodyY - 0.124, 0.06);
  const pivotY = bodyY - 0.138;
  ball(g, 0.008, PAL.brass, 0, pivotY, 0.05, 6);
  const swing = moving(new Group());
  swing.position.set(0, pivotY, 0.05);
  g.add(swing);
  box(swing, 0.006, pivotY - 0.04, 0.004, PAL.brass, 0, -(pivotY - 0.04) / 2, 0);
  disc(swing, 0.04, 0.012, PAL.brass, 0, -(pivotY - 0.04), 0, 20);
  disc(swing, 0.026, 0.016, lighten(PAL.brass, 0.3), 0, -(pivotY - 0.04), 0, 16);
  const cone4: readonly (readonly [number, number])[] = [
    [0.001, 0],
    [0.012, 0],
    [0.025, 0.02],
    [0.028, 0.05],
    [0.02, 0.085],
    [0.009, 0.1],
    [0.001, 0.105],
  ];
  for (const [x, drop] of [[-0.085, 0.14], [0.085, 0.2]] as const) {
    const top = bodyY - 0.138;
    box(g, 0.004, drop, 0.004, PAL.brass, x, top - drop / 2, 0.05);
    lathe(g, cone4, t.dark, x, top - drop - 0.105, 0.05, 10);
    ring(g, 0.027, 0.003, t.main, x, top - drop - 0.07, 0.05, Math.PI / 2, 0);
    ring(g, 0.02, 0.003, t.main, x, top - drop - 0.04, 0.05, Math.PI / 2, 0);
  }
  return {
    group: g,
    animate: (time, motion) => {
      swing.rotation.z = Math.sin(time * Math.PI) * 0.13 * kScale(motion);
    },
  };
};

export const dartboardCabinet: ProcBuilder = (ctx) => {
  const g = part('dartboardCabinet');
  const t = tones(ctx, { main: '#9A6A44', dark: '#5E3B27', light: '#C99A68' });
  const felt = '#4F6A55';
  const H = 0.66;
  const W = 0.62;
  const cy = H / 2;
  const D = 0.1;
  // the cabinet: a back, a four-sided frame
  box(g, W, H, 0.012, '#2E2A28', 0, cy, 0.006);
  box(g, W, 0.04, D, t.main, 0, H - 0.02, D / 2);
  box(g, W, 0.04, D, t.main, 0, 0.02, D / 2);
  box(g, 0.04, H - 0.08, D, t.main, -W / 2 + 0.02, cy, D / 2);
  box(g, 0.04, H - 0.08, D, t.main, W / 2 - 0.02, cy, D / 2);
  box(g, W + 0.02, 0.012, D + 0.012, t.light, 0, H + 0.006, D / 2 + 0.006);
  // the board: black surround, then wedges layered from the outside in
  const zb = 0.02;
  disc(g, 0.25, 0.012, '#2E2A28', 0, cy, 0.013, 36);
  const ink = '#2E2A28';
  const cream = '#EBDDBE';
  const red = '#B24A3E';
  const green = '#5F8A5E';
  const layers: readonly (readonly [number, string, string])[] = [
    [0.215, red, green],
    [0.2, ink, cream],
    [0.135, red, green],
    [0.12, ink, cream],
  ];
  layers.forEach(([r, c0, c1], k) => {
    for (let i = 0; i < 20; i++) {
      const a0 = ((i - 0.5) / 20) * Math.PI * 2;
      const a1 = ((i + 0.5) / 20) * Math.PI * 2;
      wedge(g, r, a0, a1, 0.004, i % 2 === 0 ? c0 : c1, 0, cy, zb + k * 0.003);
    }
  });
  disc(g, 0.03, 0.004, green, 0, cy, zb + 0.012, 18);
  disc(g, 0.014, 0.004, red, 0, cy, zb + 0.015, 14);
  ring(g, 0.2155, 0.0016, PAL.metal, 0, cy, zb + 0.012, 0, 0);
  ring(g, 0.1355, 0.0016, PAL.metal, 0, cy, zb + 0.012, 0, 0);
  // three darts stuck in it
  const dart = (x: number, y: number, tiltX: number, tiltY: number, flight: string): void => {
    const d = new Group();
    d.position.set(x, y, zb + 0.018);
    d.rotation.set(Math.PI / 2 + tiltX, 0, tiltY);
    g.add(d);
    cyl(d, 0.0016, 0.0016, 0.02, PAL.metal, 0, 0.01, 0, 6);
    cyl(d, 0.0065, 0.0065, 0.044, PAL.metal, 0, 0.042, 0, 8);
    cyl(d, 0.003, 0.003, 0.034, ink, 0, 0.081, 0, 6);
    box(d, 0.002, 0.034, 0.03, flight, 0, 0.108, 0);
    box(d, 0.03, 0.034, 0.002, flight, 0, 0.108, 0);
  };
  dart(0.004, cy + 0.158, 0.12, 0.06, red);
  dart(0.075, cy - 0.04, -0.08, -0.1, cream);
  dart(-0.095, cy - 0.1, 0.1, 0.18, green);
  // two doors standing open, felt-lined on the inside, each on its hinge at the front corner of the
  // cabinet
  const open = (side: -1 | 1): void => {
    const h = new Group();
    h.position.set(side * (W / 2 + 0.0), cy, D);
    h.rotation.y = side < 0 ? Math.PI + 0.7 : Math.PI - 0.7;
    g.add(h);
    const dx = side < 0 ? 0.1 : -0.1;
    box(h, 0.2, H, 0.02, t.main, dx, 0, 0);
    box(h, 0.15, H - 0.09, 0.012, felt, dx, 0, -0.012);
    box(h, 0.012, 0.1, 0.012, t.light, dx + (side < 0 ? 0.08 : -0.08), 0, 0.016);
  };
  open(-1);
  open(1);
  return { group: g };
};
