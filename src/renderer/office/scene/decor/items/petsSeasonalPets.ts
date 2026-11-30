// The pets half of petsSeasonal

import { Group } from 'three';
import {
  PAL,
  ball,
  box,
  cone,
  cyl,
  darken,
  ellipsoid,
  leaf,
  lathe,
  lighten,
  mix,
  moving,
  part,
  soft,
  tones,
  tube,
  type ProcBuilder,
} from './kit';
import { band, barX, barZ, bead, fit, pick } from './petsSeasonalKit';

const STILL = (motion: string): number => (motion === 'still' ? 0 : motion === 'lean' ? 0.5 : 1);

const domeProfile = (R: number, H: number, steps = 9): [number, number][] => {
  const out: [number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * (Math.PI / 2);
    out.push([Math.max(0.001, R * Math.cos(a)), H * Math.sin(a)]);
  }
  return out;
};

const catCave: ProcBuilder = (ctx) => {
  const g = part('catCave');
  const c = tones(ctx, { main: '#A9AF9F', dark: '#818874', light: '#CBD0BF' });
  const inside = darken(c.dark, 0.6);
  // the cushion: a round pad with a rolled edge, flattened front to back
  const pad = cyl(g, 0.31, 0.32, 0.07, c.light, 0, 0.035, 0, 20);
  pad.scale.z = 0.76;
  band(g, 0.305, 0.03, mix(c.light, c.main, 0.45), 0, 0.068, 0, Math.PI / 2).scale.set(1, 0.76, 1);
  // the dome
  const dome = lathe(g, domeProfile(0.25, 0.3), c.main, 0, 0.068, -0.03, 22);
  dome.scale.z = 0.8;
  const hem = band(g, 0.248, 0.011, c.dark, 0, 0.082, -0.03, Math.PI / 2);
  hem.scale.set(1, 0.8, 1);
  // the arched doorway: a framed arch standing a little proud of the dome, leaning back with its
  // curve
  const door = part('door', g);
  door.position.set(0, 0.068, 0.145);
  door.rotation.x = -0.26;
  cyl(door, 0.1, 0.1, 0.05, c.light, 0, 0.12, 0, 18).rotation.x = Math.PI / 2;
  box(door, 0.2, 0.12, 0.05, c.light, 0, 0.06, 0);
  cyl(door, 0.08, 0.08, 0.05, inside, 0, 0.12, 0.004, 18).rotation.x = Math.PI / 2;
  box(door, 0.16, 0.12, 0.05, inside, 0, 0.06, 0.004);
  // a pom-pom on the crown, a felt ball on the cushion
  ball(g, 0.03, c.light, 0, 0.368 - 0.006, -0.03, 10);
  ball(g, 0.03, '#D9A441', 0.2, 0.1, 0.19, 10);
  return { group: fit(g, ctx.kind) };
};

/** A bolster bed: a flat cushion with a rolled wall on three sides, a pillow, and a chew bone */
const dogBed: ProcBuilder = (ctx) => {
  const g = part('dogBed');
  const c = tones(ctx, { main: '#B98B6A', dark: '#9A7050', light: '#DCC2A4' });
  // the cushion
  soft(g, 0.66, 0.09, 0.44, 0.035, c.light, 0, 0.045, 0.0);
  // the bolsters: one along the back, one down each side, with round ends
  const r = 0.08;
  barX(g, r, 0.66, c.main, 0, r, -0.17, 14);
  ball(g, r, c.main, -0.33, r, -0.17, 12);
  ball(g, r, c.main, 0.33, r, -0.17, 12);
  for (const sx of [-1, 1]) {
    barZ(g, r * 0.94, 0.3, c.main, sx * 0.33, r * 0.94, -0.02, 14);
    ball(g, r * 0.94, c.main, sx * 0.33, r * 0.94, 0.13, 12);
    // a piping band where the bolster is tied
    band(g, r * 0.97, 0.008, c.dark, sx * 0.33, r * 0.94, 0.07, 0, 0, 0);
  }
  band(g, r * 1.01, 0.008, c.dark, -0.17, r, -0.17, Math.PI / 2, Math.PI / 2, 0);
  band(g, r * 1.01, 0.008, c.dark, 0.17, r, -0.17, Math.PI / 2, Math.PI / 2, 0);
  // a pillow, a little crooked, with a button
  const pillow = soft(g, 0.3, 0.07, 0.2, 0.03, mix(c.main, '#F1E6D2', 0.55), -0.1, 0.122, -0.05);
  pillow.rotation.y = 0.18;
  bead(g, 0.012, c.dark, -0.1, 0.16, -0.05);
  // a chew bone on the cushion
  const bone = part('bone', g);
  bone.position.set(0.14, 0.108, 0.11);
  bone.rotation.y = -0.4;
  barX(bone, 0.014, 0.1, PAL.cream, 0, 0, 0, 8);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) ball(bone, 0.02, PAL.cream, sx * 0.053, 0, sz * 0.015, 8);
  return { group: fit(g, ctx.kind) };
};

const wickerBasket: ProcBuilder = (ctx) => {
  const g = part('wickerBasket');
  const c = tones(ctx, { main: '#C7BBA6', dark: '#9F9279', light: '#E6DCC8' });
  const top = 0.27;
  const radius = (h: number): number => 0.175 + (0.206 - 0.175) * (h / top);
  // the wall (dark between the weave) and the floor of the basket
  lathe(
    g,
    [
      [0.001, 0],
      [0.17, 0],
      [0.18, 0.015],
      [0.206, top],
      [0.192, top],
      [0.165, 0.04],
      [0.001, 0.035],
    ],
    '#8E6E48',
    0,
    0,
    0,
    18,
  );
  // woven rows: bands of two straw tones
  const straw = ['#D8BF92', '#C4A271'];
  const rows = 6;
  for (let i = 0; i < rows; i++) {
    const h = 0.03 + (i / (rows - 1)) * (top - 0.065);
    band(g, radius(h) + 0.003, 0.026, pick(straw, i), 0, h, 0, Math.PI / 2);
  }
  band(g, radius(top) - 0.004, 0.03, straw[1] as string, 0, top, 0, Math.PI / 2);
  // two woven handles
  for (const sx of [-1, 1])
    band(g, 0.055, 0.014, straw[1] as string, sx * (radius(0.2) + 0.012), 0.19, 0, 0, 0, sx > 0 ? -Math.PI / 2 : Math.PI / 2, Math.PI);
  // a plump cushion filling the basket, and a knitted blanket folded across it and spilling over
  // the front rim
  cyl(g, 0.185, 0.19, 0.2, c.light, 0, 0.13, 0, 18);
  cyl(g, 0.172, 0.18, 0.03, mix(c.light, '#FFFFFF', 0.25), 0, 0.235, 0, 18);
  soft(g, 0.27, 0.04, 0.2, 0.018, c.main, 0.0, 0.265, 0.0).rotation.y = 0.15;
  // the blanket rolled over the rim and hanging down the front, with two stripes
  ellipsoid(g, 0.13, 0.05, 0.075, c.main, 0.0, top + 0.01, radius(top) - 0.012, 12);
  const hang = ellipsoid(g, 0.125, 0.085, 0.022, c.main, 0.0, 0.185, radius(0.19) + 0.012, 12);
  hang.rotation.x = -0.12;
  for (const sy of [0.215, 0.17]) {
    const s = ellipsoid(g, 0.122, 0.011, 0.025, c.dark, 0.0, sy, radius(sy) + 0.014, 10);
    s.rotation.x = -0.12;
  }
  // a ball of yarn on the rim
  ball(g, 0.03, c.dark, -0.14, top + 0.02, -0.08, 10);
  return { group: fit(g, ctx.kind) };
};

function sisal(p: Group, r: number, y0: number, y1: number, x: number, z: number): void {
  const prof: [number, number][] = [[r * 0.9, 0]];
  const steps = Math.max(2, Math.round((y1 - y0) / 0.04));
  for (let i = 0; i < steps; i++) {
    const h = ((y1 - y0) / steps) * i;
    prof.push([r * 1.08, h + (y1 - y0) / steps / 2]);
    prof.push([r * 0.9, h + (y1 - y0) / steps]);
  }
  lathe(p, prof, '#CDB07C', x, y0, z, 10);
}

const catTree: ProcBuilder = (ctx) => {
  const g = part('catTree');
  const c = tones(ctx, { main: '#BFAE95', dark: '#9C8A70', light: '#DDD0BB' });
  const dark = darken(c.dark, 0.4);
  // base board
  soft(g, 0.6, 0.06, 0.6, 0.02, c.main, 0, 0.03, 0);
  // the house: walls, an arched door, a roof deck
  box(g, 0.34, 0.3, 0.34, c.light, 0.1, 0.21, 0.0);
  const door = part('door', g);
  door.position.set(0.1, 0.06, 0.175);
  box(door, 0.15, 0.1, 0.012, dark, 0, 0.05, 0);
  cyl(door, 0.075, 0.075, 0.012, dark, 0, 0.1, 0, 14).rotation.x = Math.PI / 2;
  band(door, 0.082, 0.011, c.main, 0, 0.1, 0.004, 0, 0, 0, Math.PI);
  box(door, 0.022, 0.1, 0.016, c.main, -0.082, 0.05, 0.003);
  box(door, 0.022, 0.1, 0.016, c.main, 0.082, 0.05, 0.003);
  // a round window on the side
  cyl(g, 0.045, 0.045, 0.012, dark, 0.272, 0.21, 0.0, 12).rotation.z = Math.PI / 2;
  soft(g, 0.44, 0.045, 0.44, 0.016, c.dark, 0.1, 0.382, 0.0);
  // the long post, and the short one from the roof up to the tray
  sisal(g, 0.045, 0.06, 1.36, -0.17, 0.14);
  sisal(g, 0.035, 0.4, 0.8, 0.12, -0.06);
  // the bed tray: a deck with a low lip
  soft(g, 0.44, 0.04, 0.36, 0.014, c.dark, -0.02, 0.79, 0.08);
  box(g, 0.44, 0.045, 0.03, c.main, -0.02, 0.825, 0.245);
  box(g, 0.03, 0.045, 0.36, c.main, -0.24, 0.825, 0.08);
  box(g, 0.03, 0.045, 0.36, c.main, 0.2, 0.825, 0.08);
  box(g, 0.44, 0.045, 0.03, c.main, -0.02, 0.825, -0.085);
  cyl(g, 0.12, 0.12, 0.03, c.light, -0.02, 0.825, 0.08, 14);
  // the perch on top
  cyl(g, 0.19, 0.19, 0.04, c.dark, -0.12, 1.36, 0.06, 18);
  cyl(g, 0.17, 0.17, 0.03, c.light, -0.12, 1.385, 0.06, 18);
  band(g, 0.185, 0.02, c.main, -0.12, 1.385, 0.06, Math.PI / 2);
  // an arm off the post with a toy on a string: a felt ball and a feather
  tube(g, [[-0.17, 1.08, 0.14], [-0.06, 1.14, 0.17], [0.09, 1.12, 0.2], [0.17, 1.06, 0.2]], 0.008, '#8A7560', 8);
  box(g, 0.05, 0.02, 0.05, '#8A7560', -0.17, 1.08, 0.14);
  const toy = moving(part('toy', g));
  toy.position.set(0.17, 1.06, 0.2);
  cyl(toy, 0.0035, 0.0035, 0.2, '#6B5A48', 0, -0.1, 0, 6);
  ball(toy, 0.04, '#C97A5D', 0, -0.225, 0, 10);
  const plume = part('plume', toy);
  plume.position.set(0, -0.255, 0);
  cone(plume, 0.014, 0.07, '#E7D6B8', 0.0, -0.025, 0, 6).rotation.z = Math.PI;
  cone(plume, 0.012, 0.06, '#C9B48F', 0.015, -0.02, 0.005, 6).rotation.z = Math.PI + 0.4;
  const built = fit(g, ctx.kind);
  return {
    group: built,
    animate: (t, motion) => {
      const k = STILL(motion);
      toy.rotation.z = Math.sin(t * 1.1) * 0.13 * k;
      toy.rotation.x = Math.sin(t * 0.8 + 1.1) * 0.09 * k;
    },
  };
};

const MAT_LOOKS: Record<string, { main: string; light: string }> = {
  sage: { main: '#8FA68A', light: '#A9BCA4' },
  terracotta: { main: '#C97A5D', light: '#DA9C85' },
  slate: { main: '#6C7F96', light: '#8FA0B4' },
};

const petBowls: ProcBuilder = (ctx) => {
  const g = part('petBowls');
  const m = MAT_LOOKS[ctx.look ?? 'sage'] ?? (MAT_LOOKS.sage as { main: string; light: string });
  soft(g, 0.5, 0.02, 0.34, 0.008, m.main, 0, 0.01, 0);
  box(g, 0.45, 0.008, 0.29, m.light, 0, 0.0205, 0);
  // a paw print in the front strip
  const pawY = 0.025;
  ellipsoid(g, 0.022, 0.004, 0.017, m.main, 0, pawY, 0.125, 8);
  for (const [dx, dz] of [[-0.03, -0.028], [-0.011, -0.04], [0.011, -0.04], [0.03, -0.028]] as const)
    ellipsoid(g, 0.009, 0.004, 0.011, m.main, dx, pawY, 0.125 + dz, 6);
  // the two bowls: cream ceramic with a coloured band
  const bowlProfile: [number, number][] = [
    [0.001, 0],
    [0.045, 0],
    [0.05, 0.006],
    [0.088, 0.052],
    [0.092, 0.06],
    [0.092, 0.066],
    [0.082, 0.066],
    [0.078, 0.06],
    [0.042, 0.014],
    [0.001, 0.014],
  ];
  const baseY = 0.025;
  for (const bx of [-0.125, 0.125]) {
    lathe(g, bowlProfile, PAL.cream, bx, baseY, -0.03, 18);
    cyl(g, 0.0925, 0.087, 0.016, m.main, bx, baseY + 0.049, -0.03, 18);
  }
  // kibble heaped in the left bowl
  const kib = ['#8A5A3B', '#A8703F', '#6B4430'];
  ellipsoid(g, 0.076, 0.032, 0.076, '#7A4E34', -0.125, baseY + 0.036, -0.03, 14);
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    const rr = i === 6 ? 0 : 0.042;
    ball(g, 0.0155, pick(kib, i), -0.125 + Math.cos(a) * rr, baseY + (i === 6 ? 0.07 : 0.058), -0.03 + Math.sin(a) * rr, 6);
  }
  // water in the right bowl
  cyl(g, 0.064, 0.064, 0.004, '#A9CFDC', 0.125, baseY + 0.044, -0.03, 18);
  return { group: fit(g, ctx.kind) };
};

const toyBasket: ProcBuilder = (ctx) => {
  const g = part('toyBasket');
  const c = tones(ctx, { main: '#94AB91', dark: '#6F8A6D', light: '#BFCFBA' });
  lathe(
    g,
    [
      [0.001, 0],
      [0.125, 0],
      [0.132, 0.01],
      [0.15, 0.17],
      [0.138, 0.17],
      [0.12, 0.03],
      [0.001, 0.025],
    ],
    c.main,
    0,
    0,
    0,
    18,
  );
  // a folded cuff, a stitched band and two rope handles
  cyl(g, 0.158, 0.152, 0.05, c.light, 0, 0.145, 0, 18);
  band(g, 0.135, 0.007, c.dark, 0, 0.04, 0, Math.PI / 2);
  // toys heaped inside: a plush lump and a pair of felt things
  ellipsoid(g, 0.12, 0.06, 0.12, mix(c.light, '#E7D6B8', 0.5), 0, 0.15, 0, 12);
  ball(g, 0.04, '#C97A5D', 0.07, 0.205, 0.07, 10);
  for (const sx of [-1, 1]) band(g, 0.05, 0.009, '#CDB07C', sx * 0.155, 0.14, 0, 0, 0, sx > 0 ? -Math.PI / 2 : Math.PI / 2, Math.PI);
  // the ball, the bone, the rope
  ball(g, 0.045, '#D9A441', -0.04, 0.2, 0.0, 12);
  const bone = part('bone', g);
  bone.position.set(0.06, 0.13, -0.02);
  bone.rotation.z = -0.3;
  bone.rotation.y = 0.3;
  cyl(bone, 0.015, 0.015, 0.17, PAL.cream, 0, 0.085, 0, 8);
  for (const sx of [-1, 1]) ball(bone, 0.022, PAL.cream, sx * 0.016, 0.17, 0, 8);
  const rope = part('rope', g);
  rope.position.set(-0.07, 0.14, -0.04);
  rope.rotation.z = 0.5;
  rope.rotation.y = 0.5;
  cyl(rope, 0.012, 0.012, 0.12, '#C97A5D', 0, 0.06, 0, 6);
  ball(rope, 0.022, '#C97A5D', 0, 0.12, 0, 7);
  return { group: fit(g, ctx.kind) };
};

const FISH_LOOKS: Record<string, string> = { coral: '#D9826F', sage: '#7E9C7A', slate: '#6C7F96' };

const scratchPad: ProcBuilder = (ctx) => {
  const g = part('scratchPad');
  const fishColor = FISH_LOOKS[ctx.look ?? 'coral'] ?? (FISH_LOOKS.coral as string);
  const tray = 0.018;
  box(g, 0.5, tray, 0.34, '#A68A63', 0, tray / 2, 0);
  const n = 20;
  const wave = (i: number): number => 0.035 + 0.075 * Math.sin((Math.PI * (i + 0.5)) / n);
  for (let i = 0; i < n; i++) {
    const h = wave(i);
    box(g, 0.025, h, 0.3, i % 2 ? '#D6BA90' : '#BF9F72', -0.2375 + i * 0.025, tray + h / 2, 0);
  }
  // low side rails
  box(g, 0.5, 0.045, 0.02, '#A68A63', 0, tray + 0.0225, 0.16);
  box(g, 0.5, 0.045, 0.02, '#A68A63', 0, tray + 0.0225, -0.16);
  // the fish toy, lying on the crest
  const fish = part('fish', g);
  const ix = 10;
  fish.position.set(-0.2375 + ix * 0.025, tray + wave(ix) + 0.022, 0.02);
  fish.rotation.y = 0.5;
  fish.rotation.z = 0.12;
  ellipsoid(fish, 0.08, 0.03, 0.032, fishColor, 0, 0, 0, 10);
  ellipsoid(fish, 0.07, 0.016, 0.034, lighten(fishColor, 0.45), 0.0, -0.014, 0.004, 8);
  ellipsoid(fish, 0.026, 0.026, 0.007, darken(fishColor, 0.15), -0.1, 0.0, 0, 8).rotation.z = 0.5;
  ellipsoid(fish, 0.026, 0.026, 0.007, darken(fishColor, 0.15), -0.1, 0.0, 0, 8).rotation.z = -0.5;
  ellipsoid(fish, 0.022, 0.014, 0.006, darken(fishColor, 0.15), 0.0, 0.03, 0, 6);
  ball(fish, 0.007, PAL.ink, 0.058, 0.007, 0.03, 6);
  return { group: fit(g, ctx.kind) };
};

const fishBowl: ProcBuilder = (ctx) => {
  const g = part('fishBowl');
  // the stand
  cyl(g, 0.072, 0.082, 0.012, PAL.wood, 0, 0.006, 0, 18);
  cyl(g, 0.05, 0.055, 0.008, PAL.wood, 0, 0.016, 0, 14);
  const y0 = 0.02;
  // the shell, outer wall then inner wall (a thin glass)
  lathe(
    g,
    [
      [0.001, 0],
      [0.05, 0],
      [0.09, 0.015],
      [0.112, 0.045],
      [0.116, 0.07],
      [0.108, 0.103],
      [0.1, 0.124],
      [0.103, 0.132],
      [0.095, 0.134],
      [0.093, 0.125],
      [0.1, 0.103],
      [0.108, 0.07],
      [0.104, 0.045],
      [0.084, 0.016],
      [0.04, 0.008],
      [0.001, 0.008],
    ],
    '#DCEEF4',
    0,
    y0,
    0,
    22,
  );
  // the water seen from above: a lining on the inside of the wall
  lathe(
    g,
    [
      [0.093, 0.108],
      [0.1, 0.1],
      [0.105, 0.07],
      [0.101, 0.045],
      [0.081, 0.017],
      [0.04, 0.011],
      [0.001, 0.011],
    ],
    '#9CC9D8',
    0,
    y0,
    0,
    22,
  );
  // pebbles in a heap at the back
  const peb = ['#E3D5BC', '#B9A58C'];
  const pebbles: [number, number, number][] = [
    [-0.05, 0.026, -0.06],
    [-0.025, 0.026, -0.07],
    [0.0, 0.026, -0.07],
    [0.03, 0.026, -0.06],
    [0.055, 0.026, -0.04],
    [-0.065, 0.026, -0.035],
    [-0.04, 0.036, -0.062],
    [0.01, 0.036, -0.065],
    [0.04, 0.034, -0.05],
    [0.0, 0.026, 0.04],
    [0.03, 0.026, 0.05],
  ];
  pebbles.forEach(([x, y, z], i) => ball(g, 0.0125, pick(peb, i), x, y0 + y - 0.01, z, 6));
  // grass rising through the water and over the rim
  const blades: [number, number, number, number, number][] = [
    [-0.045, -0.05, 0.17, 0.12, 0.5],
    [-0.03, -0.055, 0.155, -0.08, 0.2],
    [-0.062, -0.025, 0.14, 0.2, 0.9],
    [0.05, -0.04, 0.16, -0.14, 0.1],
    [0.035, -0.055, 0.145, 0.06, 0.7],
  ];
  blades.forEach(([x, z, len, pitch, yaw], i) =>
    leaf(g, len, 0.03, i % 2 ? PAL.leaf : PAL.leafDark, x, y0 + 0.02, z, pitch, yaw),
  );
  // a shell on the heap
  ellipsoid(g, 0.016, 0.01, 0.016, '#E3D5BC', 0.05, y0 + 0.02, 0.02, 8);
  // the goldfish, swimming a slow circle near the surface
  const fish = moving(part('fish', g));
  ellipsoid(fish, 0.032, 0.021, 0.015, '#E58A4B', 0, 0, 0, 10);
  ellipsoid(fish, 0.018, 0.012, 0.012, '#F2B27A', 0.012, -0.008, 0, 8);
  ellipsoid(fish, 0.016, 0.014, 0.004, '#F2B27A', 0.0, 0.02, 0, 6);
  ball(fish, 0.0045, PAL.ink, 0.022, 0.006, 0.011, 6);
  ball(fish, 0.0045, PAL.ink, 0.022, 0.006, -0.011, 6);
  const tail = part('tail', fish);
  tail.position.set(-0.028, 0, 0);
  ellipsoid(tail, 0.02, 0.016, 0.003, '#F2B27A', -0.015, 0.006, 0, 8).rotation.z = 0.5;
  ellipsoid(tail, 0.02, 0.016, 0.003, '#F2B27A', -0.015, -0.006, 0, 8).rotation.z = -0.5;
  const swim = (a: number, tt: number, k: number): void => {
    const R = 0.042;
    fish.position.set(Math.cos(a) * R, y0 + 0.106 + Math.sin(tt * 0.7) * 0.004 * k, -0.01 + Math.sin(a) * R * 0.8);
    fish.rotation.y = Math.atan2(-Math.cos(a), -Math.sin(a));
    tail.rotation.y = Math.sin(tt * 3.2) * 0.35 * k;
  };
  swim(0.8, 0, 0);
  return {
    group: fit(g, ctx.kind),
    animate: (t, motion) => {
      const k = STILL(motion);
      if (k === 0) swim(0.8, 0, 0);
      else swim(0.8 + t * 0.32 * k, t, k);
    },
  };
};

const HAMSTER_LOOKS: Record<string, { body: string; belly: string }> = {
  golden: { body: '#D6A066', belly: '#F3E3C6' },
  cream: { body: '#EAD9BC', belly: '#FBF4E6' },
  grey: { body: '#A39A94', belly: '#E6DFD6' },
};

const hamsterWheel: ProcBuilder = (ctx) => {
  const g = part('hamsterWheel');
  const h = HAMSTER_LOOKS[ctx.look ?? 'golden'] ?? (HAMSTER_LOOKS.golden as { body: string; belly: string });
  const R = 0.108;
  const axle = 0.152;
  // base and support
  soft(g, 0.3, 0.02, 0.19, 0.008, PAL.wood, 0, 0.01, 0);
  box(g, 0.3, 0.012, 0.19, PAL.woodLight, 0, 0.026, 0);
  box(g, 0.06, 0.13, 0.02, PAL.wood, 0, 0.09, -0.065);
  barZ(g, 0.014, 0.05, PAL.metal, 0, axle, -0.045, 10);
  // the wheel: a pale back disc, a front hoop, rungs between them
  const wheel = moving(part('wheel', g));
  wheel.position.set(0, axle, 0);
  cyl(wheel, R, R, 0.008, '#D6E2D0', 0, 0, -0.035, 24).rotation.x = Math.PI / 2;
  band(wheel, R - 0.004, 0.008, PAL.brass, 0, 0, 0.045, 0, 0, 0);
  band(wheel, R - 0.004, 0.006, PAL.brass, 0, 0, -0.035, 0, 0, 0);
  const rungs = 16;
  for (let i = 0; i < rungs; i++) {
    const a = (i / rungs) * Math.PI * 2;
    barZ(wheel, 0.0035, 0.08, PAL.metal, Math.cos(a) * (R - 0.006), Math.sin(a) * (R - 0.006), 0.005, 5);
  }
  cyl(wheel, 0.016, 0.016, 0.02, PAL.metal, 0, 0, -0.04, 10).rotation.x = Math.PI / 2;
  // a water bottle and a wood block
  cyl(g, 0.022, 0.022, 0.08, '#D6EAF2', 0.125, 0.082, -0.06, 12);
  cyl(g, 0.014, 0.022, 0.012, PAL.brass, 0.125, 0.128, -0.06, 12);
  cyl(g, 0.004, 0.004, 0.025, PAL.metal, 0.125, 0.14, -0.06, 6);
  box(g, 0.05, 0.035, 0.04, PAL.woodLight, 0.12, 0.0495 + 0.0, 0.05);
  // the hamster: body, belly, head, ears, nose, eyes, four legs that swing
  const hm = moving(part('hamster', g));
  const floorY = axle - R + 0.012 + 0.003;
  hm.position.set(0, floorY + 0.03, 0.005);
  hm.scale.setScalar(1.2);
  ellipsoid(hm, 0.034, 0.026, 0.024, h.body, 0, 0, 0, 10);
  ellipsoid(hm, 0.024, 0.016, 0.02, h.belly, 0.004, -0.008, 0.008, 8);
  ellipsoid(hm, 0.02, 0.019, 0.019, h.body, 0.034, 0.008, 0, 10);
  ellipsoid(hm, 0.009, 0.008, 0.007, h.belly, 0.05, 0.002, 0, 6);
  ball(hm, 0.0045, PAL.ink, 0.057, 0.005, 0, 6);
  ball(hm, 0.004, PAL.ink, 0.047, 0.016, 0.014, 6);
  ball(hm, 0.004, PAL.ink, 0.047, 0.016, -0.014, 6);
  ball(hm, 0.008, h.body, 0.029, 0.028, 0.012, 6);
  ball(hm, 0.008, h.body, 0.029, 0.028, -0.012, 6);
  const legs: Group[] = [];
  for (const [lx, lz] of [[0.02, 0.016], [0.02, -0.016], [-0.022, 0.016], [-0.022, -0.016]] as const) {
    const leg = part('leg', hm);
    leg.position.set(lx, -0.02, lz);
    ellipsoid(leg, 0.009, 0.014, 0.008, h.belly, 0, -0.008, 0, 6);
    legs.push(leg);
  }
  const pose = (spin: number, trot: number, tt: number): void => {
    wheel.rotation.z = -spin;
    legs.forEach((leg, i) => {
      leg.rotation.z = Math.sin(tt * 4.6 + (i % 2 === 0 ? 0 : Math.PI) + (i > 1 ? 1.4 : 0)) * 0.7 * trot;
    });
    hm.position.y = floorY + 0.03 + Math.abs(Math.sin(tt * 4.6)) * 0.002 * trot;
  };
  pose(0, 0, 0);
  return {
    group: fit(g, ctx.kind),
    animate: (t, motion) => {
      if (motion === 'full') pose(t * 0.55, 1, t);
      else pose(0, 0, 0);
    },
  };
};

/** A plush bear: seated, head a little cocked, with a muzzle, belly, foot pads and a bow at the neck */
const plushBear: ProcBuilder = (ctx) => {
  const g = part('plushBear');
  const c = tones(ctx, { main: '#B78C62', dark: '#8E6A47', light: '#E0C49C' });
  const ink = PAL.ink;
  ellipsoid(g, 0.088, 0.096, 0.078, c.main, 0, 0.092, 0, 14);
  ellipsoid(g, 0.052, 0.062, 0.016, c.light, 0, 0.088, 0.064, 10);
  // legs forward, with pads
  for (const sx of [-1, 1]) {
    ellipsoid(g, 0.042, 0.034, 0.058, c.main, sx * 0.058, 0.036, 0.07, 10);
    ellipsoid(g, 0.028, 0.022, 0.007, c.light, sx * 0.058, 0.04, 0.124, 8);
    // arms
    const arm = ellipsoid(g, 0.03, 0.056, 0.03, c.main, sx * 0.098, 0.1, 0.03, 10);
    arm.rotation.z = sx * 0.5;
  }
  // the head, cocked
  const head = part('head', g);
  head.position.set(0, 0.196, 0.004);
  head.rotation.z = 0.09;
  ellipsoid(head, 0.076, 0.068, 0.068, c.main, 0, 0, 0, 14);
  for (const sx of [-1, 1]) {
    ball(head, 0.027, c.main, sx * 0.055, 0.058, -0.006, 10);
    ball(head, 0.015, c.light, sx * 0.055, 0.058, 0.016, 8);
  }
  ellipsoid(head, 0.034, 0.026, 0.024, c.light, 0, -0.016, 0.054, 10);
  ellipsoid(head, 0.013, 0.01, 0.009, ink, 0, -0.004, 0.074, 8);
  ball(head, 0.0085, ink, -0.027, 0.014, 0.06, 6);
  ball(head, 0.0085, ink, 0.027, 0.014, 0.06, 6);
  // the bow at the neck
  const accent = '#B9584B';
  cyl(g, 0.058, 0.07, 0.018, accent, 0, 0.14, 0.004, 14);
  for (const sx of [-1, 1]) ellipsoid(g, 0.022, 0.013, 0.01, accent, sx * 0.026, 0.131, 0.072, 8).rotation.z = sx * 0.3;
  ball(g, 0.011, darken(accent, 0.2), 0, 0.133, 0.075, 6);
  g.scale.setScalar(1.18);
  return { group: fit(g, ctx.kind) };
};

// A plush bunny: tall ears, one flopped over, sitting upright with a felt carrot held in both paws.
const plushBunny: ProcBuilder = (ctx) => {
  const g = part('plushBunny');
  const c = tones(ctx, { main: '#DAD0C2', dark: '#B5A794', light: '#F4EDE2' });
  const pink = '#E3A9A3';
  ellipsoid(g, 0.076, 0.094, 0.07, c.main, 0, 0.094, 0, 14);
  ellipsoid(g, 0.05, 0.062, 0.014, c.light, 0, 0.088, 0.062, 10);
  ball(g, 0.032, c.light, 0, 0.056, -0.072, 10);
  for (const sx of [-1, 1]) {
    ellipsoid(g, 0.034, 0.03, 0.058, c.main, sx * 0.05, 0.03, 0.062, 10);
    ellipsoid(g, 0.022, 0.018, 0.007, pink, sx * 0.05, 0.034, 0.113, 8);
  }
  // the head and ears
  const head = part('head', g);
  head.position.set(0, 0.192, 0.006);
  ellipsoid(head, 0.064, 0.058, 0.058, c.main, 0, 0, 0, 14);
  ball(head, 0.022, c.light, -0.03, -0.016, 0.044, 8);
  ball(head, 0.022, c.light, 0.03, -0.016, 0.044, 8);
  ellipsoid(head, 0.011, 0.008, 0.007, pink, 0, -0.004, 0.058, 8);
  ball(head, 0.0075, PAL.ink, -0.024, 0.012, 0.05, 6);
  ball(head, 0.0075, PAL.ink, 0.024, 0.012, 0.05, 6);
  // upright ear, and one that flops outward
  const earUp = part('earUp', head);
  earUp.position.set(0.026, 0.045, -0.004);
  earUp.rotation.z = -0.1;
  ellipsoid(earUp, 0.022, 0.07, 0.012, c.main, 0, 0.06, 0, 10);
  ellipsoid(earUp, 0.012, 0.055, 0.006, pink, 0, 0.06, 0.007, 8);
  const earDown = part('earDown', head);
  earDown.position.set(-0.026, 0.045, -0.004);
  earDown.rotation.z = 0.95;
  ellipsoid(earDown, 0.022, 0.07, 0.012, c.main, 0, 0.06, 0, 10);
  ellipsoid(earDown, 0.012, 0.055, 0.006, pink, 0, 0.06, 0.007, 8);
  // the carrot, held in the paws
  const carrot = part('carrot', g);
  carrot.position.set(0, 0.1, 0.088);
  carrot.rotation.x = 0.3;
  cone(carrot, 0.019, 0.095, '#D9803F', 0, 0, 0, 8).rotation.z = Math.PI;
  for (const [dx, pitch, yaw] of [[-0.01, 0.35, -0.5], [0, 0.1, 0], [0.01, 0.35, 0.5]] as const)
    leaf(carrot, 0.05, 0.016, PAL.leaf, dx, 0.044, 0, pitch, yaw);
  for (const sx of [-1, 1]) {
    const arm = ellipsoid(g, 0.02, 0.042, 0.02, c.main, sx * 0.038, 0.112, 0.084, 10);
    arm.rotation.z = -sx * 0.25;
    ellipsoid(g, 0.017, 0.015, 0.016, pink, sx * 0.03, 0.092, 0.098, 6);
  }
  g.scale.setScalar(1.18);
  return { group: fit(g, ctx.kind) };
};

export const PETS_BUILDERS: Readonly<Record<string, ProcBuilder>> = {
  catCave,
  dogBed,
  wickerBasket,
  catTree,
  petBowls,
  toyBasket,
  scratchPad,
  fishBowl,
  hamsterWheel,
  plushBear,
  plushBunny,
};
