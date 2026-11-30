// The useful pieces: they do something when the user presses E (house/gadgets/ draws what moves)

import { Group } from 'three';
import { PAL, Piece, WALL_FACE, glow, inside, seeded, shade } from '../kit';
import type { ModelBuilder } from '../registry';

const Z = WALL_FACE;

// A display face in the item frame: centre, size and heading (the gadget lays a canvas over it).
export interface ScreenSpot {
  x: number;
  y: number;
  z: number;
  ry: number;
  w: number;
  h: number;
}

export const USEFUL_POINTS = {
  cup: { x: -0.22, y: 1.0, z: 0.19 },
  /** The jukebox's record window and its glow arch */
  jukeRecord: { x: 0, y: 0.98, z: 0.33 },
  board: { x: 0, y: 0.52, z: Z + 0.035, ry: 0, w: 1.38, h: 0.8 } as ScreenSpot,
  /** The command desk's three monitors (left, middle, right) */
  monitors: [
    { x: -0.53, y: 1.07, z: -0.38, ry: 0.42, w: 0.5, h: 0.29 },
    { x: 0, y: 1.07, z: -0.47, ry: 0, w: 0.5, h: 0.29 },
    { x: 0.53, y: 1.07, z: -0.38, ry: -0.42, w: 0.5, h: 0.29 },
  ] as ScreenSpot[],
  // the fridge door's front face (the light spills from here when it opens).
  fridgeDoor: { x: 0, y: 0.9, z: 0.35 },
  tub: { x: 0, y: 0.58, z: 0, rx: 0.72, rz: 0.36, spoutX: 0.62, spoutY: 0.86 },
  // The shower's rain head and its floor.
  shower: { x: 0.08, y: 2.05, z: -0.05, floor: 0.09 },
  /** the vacuum's parking place in front of its dock */
  dock: { x: 0, z: 0.1 },
  pet: { x: 0, y: 0.12, z: 0.02 },
  claw: { x0: -0.36, x1: 0.36, z0: -0.32, z1: 0.3, floor: 0.98, top: 1.66 },
  eyepiece: { x: 0, y: 0.69, z: 0.27 },
};

export function vacuumRobot(): Group {
  const p = new Piece();
  p.cyl(0.17, 0.17, 0.07, 0, 0.012, 0, PAL.charcoal, 24);
  p.cyl(0.172, 0.172, 0.03, 0, 0.02, 0, PAL.slate, 24);
  p.cyl(0.12, 0.12, 0.006, 0, 0.082, 0, PAL.ink, 24);
  p.ring(0.13, 0.006, 0, 0.083, 0, PAL.chrome, { rx: Math.PI / 2 });
  p.ball(0.012, 0, 0.088, 0.09, glow('#7CE0A6'), [1, 0.5, 1], 8);
  p.box(0.06, 0.02, 0.02, 0, 0.086, -0.04, PAL.steel, 0.005);
  for (const s of [-1, 1]) p.cyl(0.03, 0.03, 0.004, s * 0.11, 0.003, 0.1, PAL.steel, 8);
  return p.bake().group;
}

export function catFigure(fur: string): Group {
  const g = new Group();
  const light = shade(fur, fur === PAL.ink ? 2.0 : 1.25);
  const body = new Piece();
  body.ball(0.15, 0, 0.09, 0, fur, [1.25, 0.62, 1], 16);
  body.ball(0.08, 0.06, 0.07, 0.1, fur === PAL.ink ? PAL.white : light, [1, 0.6, 0.6], 10);
  for (const x of [-0.08, 0.04])
    body.ball(0.035, x, 0.03, 0.13, fur === PAL.ink ? PAL.white : fur, [1.2, 0.6, 1.1], 8);
  body.bake();
  body.group.name = 'body';
  g.add(body.group);
  const head = new Piece();
  head.ball(0.075, 0, 0, 0, fur, [1.05, 0.92, 1], 14);
  head.ball(0.04, 0, -0.02, 0.05, fur === PAL.ink ? PAL.white : light, [1, 0.7, 0.8], 10);
  for (const s of [-1, 1]) {
    head.cone(0.03, 0.055, s * 0.045, 0.045, -0.005, fur, 4, { rz: -s * 0.3 });
    head.box(0.022, 0.005, 0.004, s * 0.03, 0.005, 0.07, PAL.ink, 0, { rz: s * 0.15 });
  }
  head.ball(0.008, 0, -0.01, 0.083, PAL.pink, [1, 0.8, 0.8], 6);
  head.bake();
  head.group.name = 'head';
  head.group.position.set(0.16, 0.1, 0.06);
  head.group.rotation.set(0, 0.6, -0.25);
  g.add(head.group);
  const tail = new Piece();
  tail.tube(
    [
      [0, 0, 0],
      [0.02, 0.0, 0.1],
      [0.12, 0.0, 0.16],
      [0.22, 0.01, 0.13],
    ],
    0.022,
    fur,
    false,
    14,
  );
  tail.bake();
  tail.group.name = 'tail';
  tail.group.position.set(-0.15, 0.04, 0.0);
  g.add(tail.group);
  return g;
}

export function dogFigure(fur: string): Group {
  const g = new Group();
  const dark = shade(fur, 0.72);
  const body = new Piece();
  body.ball(0.2, 0, 0.13, 0, fur, [0.85, 0.62, 1.35], 16);
  for (const [x, z] of [
    [-0.1, 0.24],
    [0.1, 0.24],
  ] as const)
    body.ball(0.05, x, 0.04, z, fur, [0.8, 0.6, 1.8], 8);
  body.ball(0.06, -0.14, 0.05, -0.18, fur, [0.9, 0.7, 1.2], 8);
  body.bake();
  body.group.name = 'body';
  g.add(body.group);
  const head = new Piece();
  head.ball(0.1, 0, 0, 0, fur, [0.95, 0.85, 1.05], 14);
  head.ball(0.06, 0, -0.03, 0.09, shade(fur, 1.1), [0.85, 0.7, 1.1], 12);
  head.ball(0.022, 0, -0.005, 0.155, PAL.ink, [1.2, 0.9, 1], 8);
  for (const s of [-1, 1]) head.box(0.03, 0.006, 0.006, s * 0.045, 0.03, 0.085, PAL.ink, 0);
  head.bake();
  head.group.name = 'head';
  head.group.position.set(0, 0.12, 0.3);
  g.add(head.group);
  for (const s of [-1, 1]) {
    const ear = new Piece();
    ear.ball(0.05, 0, -0.05, 0, dark, [0.45, 1.1, 0.9], 10);
    ear.bake();
    ear.group.name = s < 0 ? 'earL' : 'earR';
    ear.group.position.set(s * 0.085, 0.04, 0);
    head.group.add(ear.group);
  }
  const tail = new Piece();
  tail.tube(
    [
      [0, 0, 0],
      [0.02, 0.03, -0.1],
      [0.08, 0.05, -0.18],
    ],
    0.025,
    fur,
    false,
    10,
  );
  tail.bake();
  tail.group.name = 'tail';
  tail.group.position.set(0.05, 0.14, -0.24);
  g.add(tail.group);
  return g;
}

export function clawFigure(): Group {
  const g = new Group();
  const p = new Piece();
  p.cyl(0.006, 0.006, 0.12, 0, -0.12, 0, PAL.steel, 6);
  p.cyl(0.035, 0.03, 0.04, 0, -0.16, 0, PAL.chrome, 12);
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI * 2;
    p.tube(
      [
        [Math.sin(a) * 0.025, -0.16, Math.cos(a) * 0.025],
        [Math.sin(a) * 0.07, -0.21, Math.cos(a) * 0.07],
        [Math.sin(a) * 0.045, -0.27, Math.cos(a) * 0.045],
      ],
      0.007,
      PAL.chrome,
      false,
      8,
    );
  }
  p.bake();
  p.group.name = 'claw';
  g.add(p.group);
  return g;
}

const espressoBar: ModelBuilder = () => {
  const p = new Piece();
  // the counter: cabinets with doors and a marble top
  p.box(1.22, 0.06, 0.66, 0, 0, -0.02, PAL.charcoal, 0.01);
  p.box(1.22, 0.82, 0.68, 0, 0.06, -0.02, PAL.sage, 0.015);
  for (const x of [-0.3, 0.3]) {
    p.box(0.56, 0.7, 0.02, x, 0.12, 0.33, shade(PAL.sage, 1.08), 0.01);
    p.box(0.14, 0.015, 0.015, x, 0.72, 0.345, PAL.brass, 0.005);
  }
  p.box(1.25, 0.04, 0.72, 0, 0.88, -0.01, PAL.marble, 0.008);
  // the machine: body, group head, portafilter, steam wand, drip tray, gauges, cups warming on top
  const mx = USEFUL_POINTS.cup.x;
  p.box(0.48, 0.36, 0.34, mx, 0.92, -0.12, PAL.red, 0.03);
  p.box(0.5, 0.04, 0.36, mx, 1.28, -0.12, PAL.chrome, 0.01);
  p.box(0.44, 0.12, 0.02, mx, 1.12, 0.06, PAL.chrome, 0.01);
  for (const x of [-0.09, 0.09]) {
    p.cyl(0.035, 0.035, 0.012, mx + x, 1.18, 0.065, PAL.white, 16, { rx: Math.PI / 2 });
    p.ring(0.036, 0.005, mx + x, 1.18, 0.072, PAL.chrome);
  }
  p.cyl(0.045, 0.04, 0.05, mx, 1.05, 0.12, PAL.chrome, 14);
  p.box(0.03, 0.025, 0.16, mx + 0.03, 1.04, 0.2, PAL.ink, 0.01, { ry: -0.3 });
  p.cyl(0.006, 0.006, 0.16, mx + 0.2, 0.98, 0.1, PAL.chrome, 6, { rz: 0.2 });
  p.box(0.3, 0.03, 0.14, mx, 0.92, 0.16, PAL.steel, 0.006);
  for (let k = 0; k < 3; k++)
    p.cyl(0.028, 0.022, 0.05, mx - 0.12 + k * 0.08, 1.32, -0.14, PAL.white, 12);
  // the cup on the tray
  p.cyl(0.03, 0.024, 0.055, mx, 0.95, 0.19, PAL.white, 14);
  p.ring(0.016, 0.005, mx + 0.033, 0.975, 0.19, PAL.white, { rx: 0 });
  // the grinder and a jar of beans
  p.box(0.15, 0.22, 0.18, 0.25, 0.92, -0.12, PAL.ink, 0.02);
  p.lathe(
    [
      [0.04, 0],
      [0.09, 0.12],
      [0.09, 0.14],
    ],
    0.25,
    1.14,
    -0.12,
    glow('#8A5A3B', 'screen'),
    16,
  );
  p.cyl(0.05, 0.05, 0.14, 0.47, 0.92, 0.0, PAL.glass, 14);
  p.cyl(0.046, 0.046, 0.1, 0.47, 0.93, 0.0, PAL.darkWood, 14);
  p.cyl(0.052, 0.052, 0.02, 0.47, 1.06, 0.0, PAL.oak, 14);
  return p;
};

const jukebox: ModelBuilder = () => {
  const p = new Piece();
  // the cabinet and its arched top
  p.box(0.96, 0.08, 0.66, 0, 0, -0.02, PAL.darkWood, 0.02);
  p.box(0.92, 1.0, 0.62, 0, 0.08, -0.02, PAL.walnut, 0.03);
  p.cyl(0.46, 0.46, 0.62, 0, 1.08, -0.33, PAL.walnut, 28, { rx: Math.PI / 2 });
  // glowing tubes round the arch, chrome trim
  p.ring(0.43, 0.025, 0, 1.08, 0.3, glow('#FF9E5E'), undefined, Math.PI);
  p.ring(0.37, 0.022, 0, 1.08, 0.31, glow('#FF6FA0'), undefined, Math.PI);
  p.ring(0.31, 0.018, 0, 1.08, 0.31, glow('#FFD36B'), undefined, Math.PI);
  for (const s of [-1, 1]) {
    p.box(0.07, 0.95, 0.06, s * 0.43, 0.1, 0.29, glow(s < 0 ? '#FF9E5E' : '#FF6FA0'), 0.02);
    p.box(0.02, 0.95, 0.02, s * 0.39, 0.1, 0.31, PAL.chrome);
  }
  // the record window (dark glass with a record visible), the title strip and buttons, the speaker
  // grille
  p.cyl(0.28, 0.28, 0.02, 0, 1.08, 0.3, glow('#2A2730', 'screen'), 24, { rx: Math.PI / 2 });
  p.box(0.6, 0.1, 0.03, 0, 0.84, 0.29, PAL.cream, 0.01);
  for (let k = 0; k < 8; k++)
    p.box(0.05, 0.03, 0.02, -0.21 + k * 0.06, 0.77, 0.3, k % 2 ? PAL.red : PAL.butter, 0.006);
  p.box(0.66, 0.5, 0.02, 0, 0.18, 0.29, PAL.charcoal, 0.01);
  for (let k = 0; k < 9; k++) p.box(0.6, 0.012, 0.02, 0, 0.22 + k * 0.05, 0.305, PAL.chrome);
  p.cyl(0.07, 0.07, 0.02, 0, 0.4, 0.31, PAL.brass, 16, { rx: Math.PI / 2 });
  return p;
};

const statusBoard: ModelBuilder = (ctx) => {
  const p = new Piece();
  const b = USEFUL_POINTS.board;
  p.box(1.48, 0.92, 0.03, 0, 0.06, Z + 0.015, PAL.chrome, 0.008);
  p.box(b.w, b.h, 0.012, 0, b.y - b.h / 2, Z + 0.028, PAL.white);
  // the marker tray and markers, two magnets
  p.box(1.0, 0.03, 0.07, 0, 0.04, Z + 0.05, PAL.steel, 0.008);
  for (const [x, c] of [
    [-0.2, PAL.red],
    [-0.1, PAL.navy],
    [0.0, PAL.leaf],
  ] as const)
    p.rod(0.01, 0.12, x, 0.08, Z + 0.06, c, 8);
  p.box(0.07, 0.06, 0.03, 0.3, 0.04, Z + 0.055, PAL.butter, 0.01);
  for (const x of [-0.62, 0.62])
    p.cyl(0.018, 0.018, 0.012, x, 0.88, Z + 0.035, PAL.red, 12, { rx: Math.PI / 2 });
  if (ctx.preview) {
    // the shop picture: a title and four agents' lines, as the live board draws them
    p.box(0.4, 0.025, 0.004, -0.42, 0.82, Z + 0.036, PAL.navy);
    const dots = [PAL.coral, PAL.denim, PAL.leaf, PAL.steel];
    dots.forEach((d, i) => {
      const y = 0.66 - i * 0.14;
      p.cyl(0.022, 0.022, 0.004, -0.6, y, Z + 0.036, d, 10, { rx: Math.PI / 2 });
      p.box(0.18, 0.02, 0.004, -0.42, y - 0.01, Z + 0.036, PAL.ink);
      p.box(0.5 - i * 0.06, 0.016, 0.004, 0.08 - i * 0.03, y - 0.008, Z + 0.036, PAL.slate);
    });
  }
  return p;
};

const commandDesk: ModelBuilder = (ctx) => {
  const p = new Piece();
  const dz = -0.27;
  // the desk: a walnut top on two black panel legs with a modesty panel, a cable tray
  p.box(1.72, 0.04, 0.7, 0, 0.72, dz, PAL.walnut, 0.012);
  for (const x of [-0.82, 0.82]) p.box(0.05, 0.72, 0.64, x, 0, dz, PAL.ink, 0.01);
  p.box(1.6, 0.36, 0.02, 0, 0.32, dz - 0.3, PAL.ink, 0.006);
  // the monitor arm bar and the three screens (the gadget draws on them)
  p.box(0.12, 0.02, 0.16, 0, 0.76, -0.5, PAL.charcoal, 0.006);
  p.cyl(0.018, 0.018, 0.28, 0, 0.76, -0.52, PAL.charcoal, 10);
  p.box(1.2, 0.025, 0.025, 0, 1.03, -0.52, PAL.charcoal, 0.008);
  for (const m of USEFUL_POINTS.monitors) {
    const s = new Piece();
    s.box(m.w + 0.03, m.h + 0.03, 0.025, 0, -(m.h + 0.03) / 2, -0.014, PAL.ink, 0.008);
    s.box(m.w, m.h, 0.004, 0, -m.h / 2, 0.0, glow('#1F2633', 'screen'));
    if (ctx.preview)
      for (let k = 0; k < 4; k++)
        s.box(
          m.w * (0.7 - k * 0.12),
          0.022,
          0.004,
          -m.w * 0.1,
          -0.07 - k * 0.05,
          0.003,
          glow(k === 0 ? '#7FD4FF' : '#5876A8', 'screen'),
        );
    s.box(0.07, 0.06, 0.04, 0, -0.03, -0.04, PAL.charcoal, 0.01);
    s.group.position.set(m.x, m.y, m.z);
    s.group.rotation.y = m.ry;
    p.group.add(s.group);
  }
  // keyboard, mouse, a speaker pair, a mug
  p.box(0.44, 0.018, 0.14, 0, 0.76, -0.12, PAL.charcoal, 0.006);
  p.box(0.42, 0.006, 0.12, 0, 0.778, -0.12, PAL.slate, 0.002);
  p.box(0.06, 0.02, 0.1, 0.32, 0.76, -0.12, PAL.charcoal, 0.01);
  for (const x of [-0.7, 0.7]) p.box(0.1, 0.18, 0.1, x, 0.76, -0.48, PAL.charcoal, 0.015);
  p.cyl(0.04, 0.035, 0.09, -0.5, 0.76, -0.15, PAL.mustard, 12);
  // the chair: five-star base, gas lift, seat, back
  p.cyl(0.03, 0.03, 0.3, 0, 0.08, 0.34, PAL.chrome, 10);
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * Math.PI * 2;
    p.box(0.04, 0.03, 0.28, Math.sin(a) * 0.13, 0.06, 0.34 + Math.cos(a) * 0.13, PAL.ink, 0.01, {
      ry: a,
    });
    p.ball(0.025, Math.sin(a) * 0.26, 0.025, 0.34 + Math.cos(a) * 0.26, PAL.ink, [1, 1, 1], 6);
  }
  p.box(0.5, 0.08, 0.48, 0, 0.4, 0.34, PAL.charcoal, 0.03);
  p.box(0.46, 0.56, 0.08, 0, 0.5, 0.58, PAL.charcoal, 0.03, { rx: -0.12 });
  for (const s of [-1, 1]) p.box(0.04, 0.2, 0.26, s * 0.27, 0.42, 0.36, PAL.ink, 0.01);
  return p;
};

const retroFridge: ModelBuilder = (ctx) => {
  const p = new Piece();
  const c = ctx.swatch(PAL.mint);
  for (const x of [-0.26, 0.26])
    for (const z of [-0.24, 0.24]) p.cyl(0.03, 0.025, 0.06, x, 0, z, PAL.chrome, 8);
  p.box(0.68, 1.52, 0.66, 0, 0.06, -0.01, c, 0.12);
  p.box(0.62, 0.012, 0.012, 0, 1.12, 0.325, shade(c, 0.8));
  // chrome handles, a badge strip
  p.box(0.04, 0.26, 0.05, 0.25, 1.22, 0.34, PAL.chrome, 0.015);
  p.box(0.04, 0.4, 0.05, 0.25, 0.62, 0.34, PAL.chrome, 0.015);
  p.box(0.22, 0.03, 0.012, -0.12, 1.02, 0.33, PAL.chrome, 0.006);
  // a few magnets and a note
  p.box(0.12, 0.14, 0.006, -0.14, 0.75, 0.326, PAL.white, 0.002, { rz: 0.06 });
  p.cyl(0.02, 0.02, 0.012, -0.14, 0.83, 0.33, PAL.red, 10, { rx: Math.PI / 2 });
  p.cyl(0.018, 0.018, 0.012, -0.2, 1.3, 0.33, PAL.butter, 10, { rx: Math.PI / 2 });
  return p;
};

const clawfootTub: ModelBuilder = () => {
  const p = new Piece();
  const t = USEFUL_POINTS.tub;
  // the oval bowl: enamel outside, white inside, a rolled rim
  p.shell(1, 0, 0.66, 0, PAL.white, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2, [0.84, 0.52, 0.46]);
  p.shell(
    1,
    0,
    0.66,
    0,
    inside(shade(PAL.white, 0.95)),
    0,
    Math.PI * 2,
    Math.PI / 2,
    Math.PI / 2,
    [0.8, 0.49, 0.42],
  );
  p.ring(1, 0.035, 0, 0.66, 0, PAL.white, { rx: Math.PI / 2 }).scale.set(0.82, 0.44, 1);
  // a sloped back at the far end
  p.ball(0.3, -0.62, 0.66, 0, PAL.white, [0.5, 0.5, 1.4], 12);
  // brass claw feet
  for (const x of [-0.55, 0.55])
    for (const z of [-0.26, 0.26]) {
      p.cone(0.05, 0.16, x, 0.18, z, PAL.brass, 8, { rx: Math.PI });
      p.ball(0.045, x, 0.03, z, PAL.brass, [1.2, 0.7, 1.2], 8);
    }
  // the gooseneck filler and its taps
  p.cyl(0.018, 0.018, 0.3, t.spoutX + 0.08, 0.66, 0, PAL.brass, 8);
  p.tube(
    [
      [t.spoutX + 0.08, 0.95, 0],
      [t.spoutX + 0.06, 1.0, 0],
      [t.spoutX - 0.02, 0.98, 0],
      [t.spoutX - 0.04, t.spoutY, 0],
    ],
    0.016,
    PAL.brass,
    false,
    12,
  );
  for (const s of [-1, 1]) {
    p.cyl(0.008, 0.008, 0.06, t.spoutX + 0.08, 0.84, s * 0.05, PAL.brass, 6, { rx: s * 1.2 });
    p.ball(0.022, t.spoutX + 0.08, 0.84, s * 0.1, PAL.white, [1, 0.7, 1], 8);
  }
  return p;
};

const rainShower: ModelBuilder = () => {
  const p = new Piece();
  const tile = shade(PAL.sky, 1.35);
  // the tray and the two tiled walls (back and left), a niche with bottles
  p.box(1.0, 0.09, 1.0, 0, 0, 0, PAL.white, 0.02);
  p.box(0.82, 0.01, 0.82, 0.04, 0.09, -0.02, shade(PAL.white, 0.93));
  p.cyl(0.04, 0.04, 0.005, 0.08, 0.1, 0.0, PAL.steel, 12);
  p.box(1.0, 2.16, 0.06, 0, 0.09, -0.47, tile);
  p.box(0.06, 2.16, 0.94, -0.47, 0.09, 0.03, tile);
  for (let k = 1; k < 9; k++) {
    p.box(0.99, 0.006, 0.062, 0, 0.09 + k * 0.24, -0.47, PAL.white);
    p.box(0.062, 0.006, 0.93, -0.47, 0.09 + k * 0.24, 0.03, PAL.white);
  }
  for (let k = 1; k < 4; k++) p.box(0.006, 2.16, 0.062, -0.5 + k * 0.25, 0.09, -0.47, PAL.white);
  p.box(0.3, 0.3, 0.04, 0.2, 1.1, -0.43, shade(tile, 0.85));
  for (const [x, c] of [
    [0.12, PAL.mint],
    [0.2, PAL.coral],
    [0.28, PAL.white],
  ] as const)
    p.cyl(0.025, 0.025, 0.14, x, 1.11, -0.42, c, 10);
  p.box(0.025, 2.0, 0.025, 0.485, 0.09, 0.485, PAL.chrome);
  p.box(0.025, 2.0, 0.025, 0.485, 0.09, -0.44, PAL.chrome);
  p.box(0.025, 0.025, 0.95, 0.485, 2.08, 0.02, PAL.chrome);
  p.box(0.01, 1.98, 0.92, 0.48, 0.1, 0.02, glow('#DDF1F8', 'screen'));
  p.box(0.5, 0.025, 0.025, 0.24, 2.08, 0.485, PAL.chrome);
  p.box(0.48, 1.98, 0.01, 0.24, 0.1, 0.48, glow('#DDF1F8', 'screen'));
  // the rain head on its arm, the valve and the hand shower
  const s = USEFUL_POINTS.shower;
  p.box(0.025, 0.025, 0.45, -0.1, 2.12, -0.24, PAL.chrome);
  p.cyl(0.14, 0.14, 0.02, s.x - 0.1, s.y, s.z, PAL.chrome, 24);
  p.cyl(0.06, 0.06, 0.02, -0.1, 1.1, -0.43, PAL.chrome, 16, { rx: Math.PI / 2 });
  p.box(0.08, 0.015, 0.03, -0.1, 1.1, -0.41, PAL.chrome, 0.006);
  p.cyl(0.012, 0.012, 0.8, -0.44, 0.9, -0.2, PAL.chrome, 6);
  return p;
};

const robotVacuum: ModelBuilder = (ctx) => {
  const p = new Piece();
  // the dock: a wedge against the wall with a charging light
  p.box(0.38, 0.12, 0.12, 0, 0, -0.27, PAL.white, 0.03);
  p.box(0.38, 0.02, 0.16, 0, 0, -0.17, shade(PAL.white, 0.92), 0.008);
  p.box(0.05, 0.015, 0.01, 0, 0.08, -0.205, glow('#7CE0A6'));
  for (const s of [-1, 1]) p.box(0.03, 0.006, 0.04, s * 0.06, 0.02, -0.13, PAL.brass);
  if (ctx.preview) p.addGroup(vacuumRobot(), 0, 0, USEFUL_POINTS.dock.z);
  return p;
};

function petBed(p: Piece, rx: number, rz: number, color: string): void {
  p.cyl(1, 1, 0.08, 0, 0, 0, shade(color, 0.85), 28).scale.set(rx, 1, rz);
  p.ring(1, 0.09, 0, 0.12, 0, color, { rx: Math.PI / 2 }).scale.set(rx - 0.06, rz - 0.06, 1);
  p.cyl(1, 1, 0.05, 0, 0.06, 0, PAL.cream, 24).scale.set(rx - 0.1, 1, rz - 0.1);
}

const catBed: ModelBuilder = (ctx) => {
  const p = new Piece();
  petBed(p, 0.34, 0.34, PAL.lilac);
  // a toy mouse and a ball of yarn beside it
  p.ball(0.04, 0.27, 0.04, 0.25, PAL.rose, [1, 1, 1], 10);
  if (ctx.preview) {
    const cat = catFigure(ctx.swatch('#E89A4F'));
    cat.position.set(USEFUL_POINTS.pet.x, USEFUL_POINTS.pet.y, USEFUL_POINTS.pet.z);
    p.group.add(cat);
  }
  return p;
};

const dogBed: ModelBuilder = (ctx) => {
  const p = new Piece();
  petBed(p, 0.46, 0.34, PAL.denim);
  p.box(0.12, 0.04, 0.04, 0.38, 0.0, 0.28, PAL.white, 0.015, { ry: 0.5 });
  if (ctx.preview) {
    const dog = dogFigure(ctx.swatch('#E3B46A'));
    dog.position.set(USEFUL_POINTS.pet.x, USEFUL_POINTS.pet.y, USEFUL_POINTS.pet.z - 0.08);
    dog.rotation.y = Math.PI / 2;
    p.group.add(dog);
  }
  return p;
};

const clawMachine: ModelBuilder = (ctx) => {
  const p = new Piece();
  const c = PAL.pink;
  const k = USEFUL_POINTS.claw;
  // the cabinet: base, control deck with joystick and button, prize chute
  p.box(0.92, 0.9, 0.86, 0, 0, -0.04, c, 0.03);
  p.box(0.92, 0.1, 0.24, 0, 0.84, 0.36, shade(c, 0.85), 0.02, { rx: 0.25 });
  p.cyl(0.012, 0.012, 0.08, -0.15, 0.92, 0.38, PAL.chrome, 6);
  p.ball(0.028, -0.15, 1.0, 0.38, PAL.red, [1, 1, 1], 10);
  p.cyl(0.04, 0.04, 0.03, 0.15, 0.9, 0.4, PAL.butter, 14, { rx: 0.25 });
  p.box(0.24, 0.24, 0.04, 0.24, 0.3, 0.4, PAL.ink, 0.02);
  // the glass box: posts at the corners (open sides so the toys show), the floor of the play box
  for (const x of [-0.44, 0.44])
    for (const z of [-0.44, 0.36]) p.box(0.035, 0.7, 0.035, x, 0.9, z, PAL.chrome, 0.008);
  p.box(0.86, 0.02, 0.78, 0, 0.9, -0.04, shade(c, 0.7));
  p.box(0.25, 0.08, 0.25, 0.28, 0.9, 0.2, PAL.chrome, 0.01);
  // the plush pile
  const rand = seeded(53);
  const plush = [PAL.butter, PAL.sky, PAL.mint, PAL.lilac, PAL.coral, PAL.white];
  for (let i = 0; i < 16; i++) {
    const x = k.x0 + 0.04 + rand() * (k.x1 - k.x0 - 0.35);
    const z = k.z0 + 0.04 + rand() * (k.z1 - k.z0 - 0.1);
    const col = plush[i % plush.length] as string;
    const y = 0.93 + rand() * 0.08;
    p.ball(0.06, x, y, z, col, [1, 0.9, 1], 8);
    p.ball(0.045, x, y + 0.08, z + 0.01, col, [1, 1, 1], 8);
    for (const s of [-1, 1]) p.ball(0.016, x + s * 0.03, y + 0.12, z, col, [1, 1, 1], 6);
  }
  // the top: a lit marquee and the gantry rail
  p.box(0.94, 0.26, 0.88, 0, 1.6, -0.04, c, 0.03);
  p.box(0.8, 0.16, 0.02, 0, 1.65, 0.405, glow('#FFE07A'), 0.01);
  p.box(0.84, 0.02, 0.02, 0, k.top - 0.02, 0.0, PAL.steel);
  for (let s = 0; s < 6; s++)
    p.ball(0.02, -0.35 + s * 0.14, 1.62, 0.41, glow(s % 2 ? '#FF6FA0' : '#7FD4FF'), [1, 1, 1], 8);
  if (ctx.preview) p.addGroup(clawFigure(), 0, k.top, 0);
  return p;
};

const telescope: ModelBuilder = () => {
  const p = new Piece();
  // the tripod: three wooden legs meeting at a brass head, a spreader tray
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI * 2 + 0.5;
    p.tube(
      [
        [Math.sin(a) * 0.32, 0, Math.cos(a) * 0.32],
        [Math.sin(a) * 0.04, 0.95, Math.cos(a) * 0.04],
      ],
      0.02,
      PAL.oak,
      false,
      4,
    );
  }
  p.cyl(0.14, 0.14, 0.015, 0, 0.42, 0, PAL.oak, 3);
  p.cyl(0.05, 0.06, 0.08, 0, 0.94, 0, PAL.brass, 12);
  // the tube, tilted up toward the sky, with its dew cap, finder and eyepiece
  const tube = new Piece();
  tube.cyl(0.07, 0.065, 0.9, 0, -0.35, 0, PAL.brass, 18);
  tube.cyl(0.082, 0.082, 0.16, 0, 0.5, 0, PAL.brass, 18);
  tube.cyl(0.07, 0.07, 0.005, 0, 0.66, 0, glow('#3B4C6E', 'screen'), 18);
  tube.ring(0.072, 0.01, 0, 0.1, 0, PAL.walnut, { rx: Math.PI / 2 });
  tube.ring(0.072, 0.01, 0, -0.1, 0, PAL.walnut, { rx: Math.PI / 2 });
  tube.cyl(0.02, 0.02, 0.22, 0.09, 0.0, 0, PAL.ink, 8);
  tube.cyl(0.018, 0.024, 0.1, 0, -0.45, 0, PAL.ink, 10);
  tube.group.position.set(0, 1.06, 0.02);
  tube.group.rotation.x = -0.6;
  p.group.add(tube.group);
  return p;
};

export const USEFUL_MODELS: Record<string, ModelBuilder> = {
  espressoBar,
  jukebox,
  statusBoard,
  commandDesk,
  retroFridge,
  clawfootTub,
  rainShower,
  robotVacuum,
  catBed,
  dogBed,
  clawMachine,
  telescope,
};
