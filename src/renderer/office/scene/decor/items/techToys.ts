import { Group, Vector3 } from 'three';
import {
  PAL,
  ball,
  box,
  cone,
  cyl,
  darken,
  ellipsoid,
  glow,
  lathe,
  moving,
  part,
  ring,
  soft,
  tones,
  tube,
  type ProcBuilder,
} from './kit';
import { calm, glassMaterial, ringAlong, rod } from './techParts';

const INK = '#3A2E28';

const rubberDuck: ProcBuilder = (ctx) => {
  const g = part('rubberDuck');
  const Y = '#F2CB4F';
  const Yd = '#E2B13C';
  const beak = '#E58A4A';
  ellipsoid(g, 0.062, 0.047, 0.078, Y, 0, 0.047, 0, 16);
  // the tail flips up at the back
  const tail = ellipsoid(g, 0.024, 0.019, 0.034, Y, 0, 0.078, -0.07, 10);
  tail.rotation.x = 0.6;
  for (const s of [-1, 1]) {
    const wing = ellipsoid(g, 0.013, 0.03, 0.046, Yd, s * 0.057, 0.058, -0.008, 10);
    wing.rotation.z = s * 0.25;
    ellipsoid(g, 0.011, 0.009, 0.01, '#F0A27A', s * 0.034, 0.108, 0.068, 8);
    ball(g, 0.0085, INK, s * 0.03, 0.127, 0.07, 8);
    ball(g, 0.0028, '#FFF6E4', s * 0.0275, 0.1305, 0.0775, 6);
  }
  ball(g, 0.043, Y, 0, 0.115, 0.04, 16);
  ellipsoid(g, 0.027, 0.009, 0.023, beak, 0, 0.105, 0.079, 10);
  ellipsoid(g, 0.022, 0.006, 0.017, '#D9743A', 0, 0.097, 0.075, 8);
  // the hat sits a little crooked on the head
  const hat = part('hat', g);
  hat.position.set(0, 0.15, 0.036);
  hat.rotation.z = 0.12;
  const look = ctx.look ?? 'topHat';
  if (look === 'party') {
    cyl(hat, 0.03, 0.03, 0.01, PAL.cream, 0, 0.005, 0, 14);
    cone(hat, 0.027, 0.068, PAL.clay, 0, 0.044, 0, 12);
    cyl(hat, 0.0285, 0.0285, 0.007, '#8FA68A', 0, 0.025, 0, 12);
    ball(hat, 0.009, PAL.cream, 0, 0.081, 0, 8);
  } else if (look === 'beret') {
    ellipsoid(hat, 0.045, 0.016, 0.042, '#8E4B5A', 0, 0.012, 0, 12);
    cyl(hat, 0.004, 0.005, 0.014, '#6E3744', 0, 0.03, 0, 6);
    cyl(hat, 0.04, 0.04, 0.006, '#7A3F4C', 0, 0.004, 0, 14);
  } else {
    cyl(hat, 0.038, 0.038, 0.006, INK, 0, 0.003, 0, 18);
    cyl(hat, 0.025, 0.027, 0.044, INK, 0, 0.028, 0, 16);
    cyl(hat, 0.0272, 0.0272, 0.011, PAL.clay, 0, 0.013, 0, 16);
    cyl(hat, 0.026, 0.026, 0.004, '#5A4A40', 0, 0.052, 0, 16);
  }
  return { group: g };
};

// Five steel balls on strings in a wooden frame; the end ones swing, one then the other, very
// slowly.
const newtonsCradle: ProcBuilder = (ctx) => {
  const g = part('newtonsCradle');
  const c = tones(ctx, { main: PAL.woodDark, dark: '#5E3B27', light: PAL.wood });
  soft(g, 0.27, 0.018, 0.15, 0.006, c.main, 0, 0.009, 0);
  soft(g, 0.25, 0.008, 0.13, 0.003, c.light, 0, 0.022, 0);
  const top = 0.165;
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      cyl(g, 0.0055, 0.0055, 0.15, PAL.brass, sx * 0.115, 0.097, sz * 0.052, 8);
      cyl(g, 0.009, 0.009, 0.008, PAL.brass, sx * 0.115, 0.03, sz * 0.052, 8);
      ball(g, 0.0085, PAL.brass, sx * 0.115, top + 0.004, sz * 0.052, 8);
    }
  for (const sz of [-1, 1]) {
    const bar = cyl(g, 0.0045, 0.0045, 0.23, PAL.brass, 0, top, sz * 0.052, 8);
    bar.rotation.z = Math.PI / 2;
  }
  const drop = 0.1165;
  const pivots: Group[] = [];
  for (let i = 0; i < 5; i++) {
    const p = moving(part(`ball${i}`, g));
    p.position.set((i - 2) * 0.04, top, 0);
    for (const sz of [-1, 1]) rod(p, [0, 0, sz * 0.052], [0, -drop + 0.018, 0], 0.0016, 0.0016, '#7C766F', 4);
    ball(p, 0.02, '#CBD2D6', 0, -drop, 0, 10);
    pivots.push(p);
  }
  const first = pivots[0] as Group;
  const last = pivots[4] as Group;
  return {
    group: g,
    animate: (t, motion) => {
      const k = calm(motion);
      const s = Math.sin((t / 6) * Math.PI * 2);
      first.rotation.z = -Math.max(s, 0) * 0.36 * k;
      last.rotation.z = Math.max(-s, 0) * 0.36 * k;
    },
  };
};

const snowGlobe: ProcBuilder = (ctx) => {
  const g = part('snowGlobe');
  const c = tones(ctx, { main: PAL.woodDark, dark: '#5E3B27', light: PAL.wood });
  lathe(
    g,
    [
      [0.001, 0],
      [0.0855, 0],
      [0.0893, 0.006],
      [0.0893, 0.02],
      [0.0827, 0.03],
      [0.072, 0.04],
      [0.064, 0.05],
      [0.064, 0.058],
      [0.001, 0.058],
    ],
    c.main,
    0,
    0,
    0,
    24,
  );
  cyl(g, 0.0897, 0.0897, 0.008, c.dark, 0, 0.012, 0, 24);
  ring(g, 0.067, 0.0045, PAL.brass, 0, 0.058, 0);
  // the glass, and what is inside it
  ellipsoid(g, 0.064, 0.016, 0.064, '#F8F4EC', 0, 0.066, 0, 14);
  box(g, 0.036, 0.028, 0.03, PAL.cream, 0, 0.085, 0.002);
  const roof = cone(g, 0.032, 0.026, PAL.clay, 0, 0.112, 0.002, 4);
  roof.rotation.y = Math.PI / 4;
  box(g, 0.009, 0.018, 0.002, c.dark, 0.004, 0.0775, 0.0175);
  box(g, 0.008, 0.008, 0.002, '#F6D58B', -0.01, 0.09, 0.0175);
  box(g, 0.007, 0.016, 0.007, c.dark, 0.011, 0.122, -0.004);
  for (const [x, z, s] of [
    [0.04, 0.012, 1],
    [-0.038, 0.016, 0.8],
    [0.02, -0.04, 0.7],
  ] as const) {
    cone(g, 0.016 * s, 0.032 * s, '#5C8F68', x, 0.08 + 0.016 * s, z, 8);
    cone(g, 0.012 * s, 0.026 * s, '#6FA874', x, 0.08 + 0.034 * s, z, 8);
    cyl(g, 0.003, 0.003, 0.012, c.dark, x, 0.076, z, 5);
  }
  const flakes = moving(part('flakes', g));
  const spots: [number, number, number, number][] = [];
  for (let i = 0; i < 11; i++) {
    const a = i * 2.4;
    const rr = 0.02 + 0.03 * ((i * 37) % 10) / 10;
    spots.push([Math.cos(a) * rr, 0.105 + 0.07 * (((i * 53) % 10) / 10), Math.sin(a) * rr, a]);
  }
  const flakeMeshes = spots.map(([x, y, z]) => {
    const m = ball(flakes, 0.0036, '#F8F4EC', x, y, z, 6);
    return m;
  });
  ball(g, 0.088, glassMaterial('#D6EEF8', 0.26), 0, 0.14, 0, 24).castShadow = false;
  return {
    group: g,
    animate: (t, motion) => {
      const k = calm(motion);
      flakeMeshes.forEach((m, i) => {
        const s = spots[i] as [number, number, number, number];
        const a = s[3] + t * 0.35 * k;
        const rr = Math.hypot(s[0], s[2]);
        m.position.set(Math.cos(a) * rr, s[1] + Math.sin(t * 0.6 + i) * 0.01 * k, Math.sin(a) * rr);
      });
    },
  };
};

const hourglass: ProcBuilder = (ctx) => {
  const g = part('hourglass');
  const c = tones(ctx, { main: PAL.woodDark, dark: '#5E3B27', light: PAL.wood });
  const sand = '#E3BF84';
  lathe(g, [[0.001, 0], [0.047, 0], [0.053, 0.004], [0.053, 0.01], [0.047, 0.014], [0.001, 0.014]], c.main, 0, 0, 0, 20);
  lathe(g, [[0.001, 0.186], [0.047, 0.186], [0.053, 0.19], [0.053, 0.196], [0.047, 0.2], [0.001, 0.2]], c.main, 0, 0, 0, 20);
  ring(g, 0.05, 0.003, c.dark, 0, 0.014, 0);
  ring(g, 0.05, 0.003, c.dark, 0, 0.186, 0);
  for (let i = 0; i < 3; i++) {
    const a = Math.PI / 2 + (i * Math.PI * 2) / 3;
    cyl(g, 0.0042, 0.0042, 0.176, PAL.brass, Math.cos(a) * 0.043, 0.1, Math.sin(a) * 0.043, 8);
  }
  // sand first (inside), glass over it
  lathe(g, [[0.001, 0.016], [0.03, 0.017], [0.034, 0.03], [0.03, 0.04], [0.012, 0.054], [0.001, 0.058]], sand, 0, 0, 0, 14);
  lathe(g, [[0.004, 0.104], [0.012, 0.108], [0.026, 0.12], [0.031, 0.134], [0.027, 0.139], [0.001, 0.136]], sand, 0, 0, 0, 14);
  cyl(g, 0.0016, 0.0016, 0.052, sand, 0, 0.078, 0, 5);
  const glass = glassMaterial('#D6EEF8', 0.3);
  const lower: [number, number][] = [[0.001, 0.014], [0.025, 0.016], [0.037, 0.03], [0.04, 0.05], [0.031, 0.075], [0.013, 0.094], [0.005, 0.1]];
  lathe(g, lower, glass, 0, 0, 0, 20);
  lathe(g, lower.map(([r, h]) => [r, 0.2 - h] as [number, number]).reverse(), glass, 0, 0, 0, 20);
  return { group: g };
};

const ROBOT_LOOKS: Record<string, { body: string; trim: string }> = {
  cream: { body: '#EDE2CC', trim: '#C97B55' },
  sage: { body: '#97B392', trim: '#F1E6D2' },
  clay: { body: '#D08560', trim: '#F1E6D2' },
};

const deskRobot: ProcBuilder = (ctx) => {
  const g = part('deskRobot');
  const pick = ROBOT_LOOKS[ctx.look ?? 'cream'] ?? (ROBOT_LOOKS.cream as { body: string; trim: string });
  const body = pick.body;
  const shade = darken(body, 0.12);
  for (const s of [-1, 1]) {
    soft(g, 0.044, 0.026, 0.07, 0.01, '#4A403A', s * 0.036, 0.013, 0.004);
    soft(g, 0.03, 0.018, 0.012, 0.005, pick.trim, s * 0.036, 0.022, 0.044);
  }
  ellipsoid(g, 0.066, 0.07, 0.061, body, 0, 0.1, 0, 18);
  // the face plate
  ellipsoid(g, 0.047, 0.034, 0.022, INK, 0, 0.12, 0.043, 14);
  for (const s of [-1, 1]) {
    ellipsoid(g, 0.0095, 0.0125, 0.004, '#FFE7B0', s * 0.021, 0.124, 0.063, 8);
    // side caps and little arms
    const cap = cyl(g, 0.016, 0.016, 0.012, pick.trim, s * 0.068, 0.12, 0, 12);
    cap.rotation.z = Math.PI / 2;
    const arm = ellipsoid(g, 0.011, 0.026, 0.014, shade, s * 0.069, 0.082, 0.004, 8);
    arm.rotation.z = s * 0.3;
  }
  // a tiny smile and a chest dial
  tube(g, [[-0.013, 0.114, 0.0635], [0, 0.108, 0.0665], [0.013, 0.114, 0.0635]], 0.0017, '#FFE7B0', 8);
  const dial = cyl(g, 0.016, 0.016, 0.006, pick.trim, 0, 0.078, 0.06, 14);
  dial.rotation.x = Math.PI / 2;
  const dialIn = cyl(g, 0.007, 0.007, 0.008, INK, 0, 0.078, 0.062, 10);
  dialIn.rotation.x = Math.PI / 2;
  // the antenna
  cyl(g, 0.0035, 0.0035, 0.05, '#6F6660', 0, 0.185, 0, 6);
  const bulb = moving(ball(g, 0.0135, glow('#FFD58A'), 0, 0.216, 0, 10));
  return {
    group: g,
    animate: (t, motion) => {
      const k = calm(motion);
      bulb.scale.setScalar(1 + Math.sin((t / 3.2) * Math.PI * 2) * 0.22 * k);
    },
  };
};

// A globe on a tilted axis inside a brass half-meridian, on a round wooden foot; it turns very
// slowly.
const deskGlobe: ProcBuilder = (ctx) => {
  const g = part('deskGlobe');
  const c = tones(ctx, { main: PAL.woodDark, dark: '#5E3B27', light: PAL.wood });
  const R = 0.092;
  const arcR = 0.106;
  const tilt = 0.41;
  const centreY = 0.016 + arcR * Math.cos(tilt) + 0.002;
  lathe(g, [[0.001, 0], [0.066, 0], [0.07, 0.004], [0.07, 0.01], [0.06, 0.016], [0.001, 0.016]], c.main, 0, 0, 0, 22);
  ring(g, 0.066, 0.0035, PAL.brass, 0, 0.005, 0);
  // the globe, built unparented so each continent can face outward from its place on the sphere
  const spin = new Group();
  ball(spin, R, '#7FAAB8', 0, 0, 0, 24);
  const land = ['#9DB27A', '#B5B282', '#8DA876'];
  // each continent is a flat blob sunk into the sphere so its edge melts into the sea
  const patches: [number, number, number, number][] = [
    [48, -100, 0.036, 0.026],
    [-14, -58, 0.018, 0.032],
    [48, 12, 0.022, 0.018],
    [8, 22, 0.024, 0.036],
    [52, 88, 0.042, 0.028],
    [-24, 134, 0.02, 0.016],
    [-84, 0, 0.034, 0.012],
  ];
  patches.forEach(([lat, lon, a, b], i) => {
    const la = (lat * Math.PI) / 180;
    const lo = (lon * Math.PI) / 180;
    const dir = new Vector3(Math.cos(la) * Math.sin(lo), Math.sin(la), Math.cos(la) * Math.cos(lo));
    const m = ellipsoid(spin, a, b, 0.016, land[i % land.length] as string, dir.x * R, dir.y * R, dir.z * R, 8);
    m.lookAt(dir.clone().multiplyScalar(2 * R));
    m.position.multiplyScalar(0.95);
  });
  const ringEq = ring(spin, R + 0.001, 0.0016, '#D6CBB0', 0, 0, 0);
  ringEq.rotation.x = Math.PI / 2;
  // the meridian side faces the left of the screen, so the arc reads beside the globe
  const yawG = part('yaw', g);
  yawG.rotation.y = Math.PI / 4;
  const tiltG = part('tilt', yawG);
  tiltG.position.set(0, centreY, 0);
  tiltG.rotation.z = tilt;
  tiltG.add(spin);
  moving(spin);
  // the half meridian: from the foot, round the west side of the globe, to a cap over the pole
  const pts: [number, number, number][] = [];
  for (let i = 0; i <= 10; i++) {
    const a = -Math.PI / 2 + (i / 10) * Math.PI;
    pts.push([-arcR * Math.cos(a), arcR * Math.sin(a), 0]);
  }
  tube(tiltG, pts, 0.0048, PAL.brass, 28);
  ball(tiltG, 0.0085, PAL.brass, 0, arcR, 0, 8);
  rod(tiltG, [0, -arcR + 0.004, 0], [0, arcR, 0], 0.003, 0.003, PAL.brass, 6);
  const foot = cyl(tiltG, 0.0085, 0.0085, 0.02, PAL.brass, 0, -arcR - 0.002, 0, 8);
  foot.position.y = -arcR + 0.002;
  return {
    group: g,
    animate: (t, motion) => {
      spin.rotation.y = t * 0.22 * calm(motion);
    },
  };
};

type Scene = { sky: string; low: string; sun: string; hills: [string, string]; trees: boolean };
const SCENES: Record<string, Scene> = {
  sunset: { sky: '#E9A57E', low: '#F4CF98', sun: '#FFE8AA', hills: ['#6C8A6E', '#4D6B57'], trees: false },
  forest: { sky: '#CFE3D3', low: '#E6EFD9', sun: '#FBF4E6', hills: ['#8FB07F', '#6FA874'], trees: true },
  sea: { sky: '#BFD9E4', low: '#E4EEF0', sun: '#FFF3D6', hills: ['#6D95B0', '#4F7896'], trees: false },
};

// A wooden frame in polaroid proportions, on an easel leg, with an abstract picture.
const photoFrame: ProcBuilder = (ctx) => {
  const g = part('photoFrame');
  const s = SCENES[ctx.look ?? 'sunset'] ?? (SCENES.sunset as Scene);
  const c = tones(ctx, { main: PAL.woodLight, dark: PAL.wood, light: '#F3E3C6' });
  const lean = part('lean', g);
  lean.position.set(0, 0, 0.035);
  lean.rotation.x = -0.2;
  soft(lean, 0.13, 0.156, 0.014, 0.004, c.main, 0, 0.078, 0);
  soft(lean, 0.108, 0.134, 0.008, 0.003, PAL.paper, 0, 0.078, 0.004);
  box(lean, 0.09, 0.054, 0.003, s.sky, 0, 0.108, 0.0085);
  box(lean, 0.09, 0.026, 0.003, s.low, 0, 0.068, 0.0085);
  const sun = cyl(lean, 0.014, 0.014, 0.003, s.sun, 0.02, 0.088, 0.011, 14);
  sun.rotation.x = Math.PI / 2;
  ellipsoid(lean, 0.033, 0.016, 0.003, s.hills[0], -0.012, 0.072, 0.011, 12);
  ellipsoid(lean, 0.031, 0.013, 0.003, s.hills[1], 0.014, 0.07, 0.0125, 12);
  box(lean, 0.09, 0.012, 0.003, s.hills[1], 0, 0.061, 0.0125);
  if (s.trees) {
    for (const [x, h] of [
      [-0.026, 0.034],
      [-0.008, 0.044],
      [0.028, 0.03],
    ] as const) {
      const t = cone(lean, 0.01, h, '#4E8660', x, 0.066 + h / 2, 0.014, 7);
      t.scale.z = 0.35;
    }
  }
  // a thin brass edge
  box(lean, 0.134, 0.004, 0.003, PAL.brass, 0, 0.002, 0.0075);
  // the easel leg: from the back of the frame down to a small foot behind it
  const back = new Vector3(0, 0.1, -0.007).applyAxisAngle(new Vector3(1, 0, 0), -0.2);
  rod(g, [0, back.y, back.z + 0.035], [0, 0.004, -0.045], 0.0045, 0.0045, c.dark, 6);
  box(g, 0.05, 0.008, 0.016, c.dark, 0, 0.004, -0.045);
  return { group: g };
};

const FAN_LOOKS: Record<string, { body: string; accent: string }> = {
  sage: { body: '#9DB596', accent: '#F1E6D2' },
  cream: { body: '#EDE2CC', accent: '#C97B55' },
  clay: { body: '#D08560', accent: '#F1E6D2' },
};

// A small desk fan with a round guard; its four blades turn slowly (and stop when motion is
// reduced).
const deskFan: ProcBuilder = (ctx) => {
  const g = part('deskFan');
  const pick = FAN_LOOKS[ctx.look ?? 'sage'] ?? (FAN_LOOKS.sage as { body: string; accent: string });
  lathe(g, [[0.001, 0], [0.062, 0], [0.066, 0.006], [0.058, 0.018], [0.03, 0.03], [0.001, 0.032]], pick.body, 0, 0, 0, 20);
  cyl(g, 0.013, 0.016, 0.1, pick.body, 0, 0.082, -0.006, 12);
  ring(g, 0.016, 0.003, pick.accent, 0, 0.035, -0.006);
  const head = part('head', g);
  head.position.set(0, 0.18, -0.006);
  head.rotation.x = -0.1;
  // the motor and the guard
  const motor = ellipsoid(head, 0.034, 0.034, 0.046, pick.body, 0, 0, -0.014, 14);
  motor.scale.set(0.034, 0.034, 0.046);
  ball(head, 0.012, pick.accent, 0, 0, 0.03, 10);
  const front = 0.042;
  const back = -0.008;
  for (const z of [back, front]) ringAlong(head, 0.086, 0.0032, PAL.metalDark, [0, 0, z], [0, 0, 1]);
  ringAlong(head, 0.058, 0.0024, PAL.metalDark, [0, 0, front + 0.002], [0, 0, 1]);
  ringAlong(head, 0.03, 0.0024, PAL.metalDark, [0, 0, front + 0.004], [0, 0, 1]);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.2;
    rod(head, [0, 0, front + 0.006], [Math.cos(a) * 0.086, Math.sin(a) * 0.086, front], 0.0022, 0.0022, PAL.metalDark, 4);
  }
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.52;
    rod(head, [Math.cos(a) * 0.086, Math.sin(a) * 0.086, back], [Math.cos(a) * 0.086, Math.sin(a) * 0.086, front], 0.0028, 0.0028, PAL.metalDark, 5);
  }
  rod(head, [0, 0, 0.03], [0, 0, front + 0.006], 0.005, 0.005, PAL.metalDark, 6);
  // the blades
  const blades = moving(part('blades', head));
  blades.position.set(0, 0, 0.026);
  ball(blades, 0.014, pick.accent, 0, 0, 0.004, 10);
  for (let i = 0; i < 4; i++) {
    const holder = part(`blade${i}`, blades);
    holder.rotation.z = (i * Math.PI) / 2;
    const b = ellipsoid(holder, 0.022, 0.036, 0.0042, '#E6DCC4', 0, 0.044, 0, 10);
    b.rotation.y = 0.45;
  }
  return {
    group: g,
    animate: (t, motion) => {
      blades.rotation.z = motion === 'full' ? -t * 2.6 : 0;
    },
  };
};

const PHONE_LOOKS: Record<string, { shell: string; pad: string }> = {
  clay: { shell: '#C97B55', pad: '#F1E6D2' },
  sage: { shell: '#8FA68A', pad: '#F1E6D2' },
  ink: { shell: '#4A403A', pad: '#C9A24E' },
};

// A walnut stand (round foot, slim post, rounded cradle) with a pair of over-ear headphones hanging
// on it.
const headphoneStand: ProcBuilder = (ctx) => {
  const g = part('headphoneStand');
  const pick = PHONE_LOOKS[ctx.look ?? 'clay'] ?? (PHONE_LOOKS.clay as { shell: string; pad: string });
  const w = { main: PAL.woodDark, dark: '#5E3B27', light: PAL.wood };
  lathe(g, [[0.001, 0], [0.072, 0], [0.076, 0.005], [0.076, 0.014], [0.066, 0.02], [0.03, 0.026], [0.001, 0.028]], w.main, 0, 0, 0, 22);
  ring(g, 0.0765, 0.0025, PAL.brass, 0, 0.011, 0);
  cyl(g, 0.011, 0.014, 0.18, w.main, 0, 0.115, 0, 12);
  // the cradle the band rests on
  const cradle = ellipsoid(g, 0.04, 0.014, 0.02, w.light, 0, 0.215, 0, 12);
  cradle.rotation.z = 0;
  ball(g, 0.011, PAL.brass, 0, 0.126, 0, 8);
  // the headphones: a band over the cradle, a cup each side
  const arch: [number, number, number][] = [
    [-0.082, 0.13, 0],
    [-0.078, 0.172, 0],
    [-0.052, 0.213, 0],
    [0, 0.234, 0],
    [0.052, 0.213, 0],
    [0.078, 0.172, 0],
    [0.082, 0.13, 0],
  ];
  tube(g, arch, 0.0065, pick.shell, 30);
  tube(g, arch.slice(2, 5), 0.0105, pick.pad, 12);
  for (const s of [-1, 1]) {
    const cup = cyl(g, 0.04, 0.04, 0.026, pick.shell, s * 0.086, 0.1, 0, 20);
    cup.rotation.z = Math.PI / 2;
    const cap = cyl(g, 0.028, 0.028, 0.006, darken(pick.shell, 0.2), s * 0.1, 0.1, 0, 16);
    cap.rotation.z = Math.PI / 2;
    const cushion = ring(g, 0.032, 0.0092, pick.pad, s * 0.068, 0.1, 0, 0, 0);
    cushion.rotation.set(0, Math.PI / 2, 0);
    rod(g, [s * 0.082, 0.138, 0], [s * 0.086, 0.116, 0], 0.0058, 0.0058, pick.shell, 6);
  }
  return { group: g };
};

export const TOY_BUILDERS: Readonly<Record<string, ProcBuilder>> = {
  rubberDuck,
  newtonsCradle,
  snowGlobe,
  hourglass,
  deskRobot,
  deskGlobe,
  photoFrame,
  deskFan,
  headphoneStand,
};
