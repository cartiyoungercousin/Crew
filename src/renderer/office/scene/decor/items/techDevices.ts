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
  moving,
  part,
  ring,
  soft,
  tones,
  tube,
  type ProcBuilder,
} from './kit';
import { calm, rod } from './techParts';

const INK = '#3A2E28';

const NOTE_LOOKS: Record<string, [string, string, string]> = {
  earth: ['#C97B55', '#8FA68A', '#E3C197'],
  berry: ['#8E4B5A', '#D1A64A', '#6C7F96'],
  ink: ['#3F5679', '#8FA68A', '#C97B55'],
};

// One notebook lying flat: covers, a block of pages, a spine on the left, an elastic band.
function notebook(
  parent: Group,
  w: number,
  h: number,
  d: number,
  yaw: number,
  y: number,
  x: number,
  z: number,
  cover: string,
): Group {
  const n = part('notebook', parent);
  n.position.set(x, y, z);
  n.rotation.y = yaw;
  box(n, w, 0.004, d, cover, 0, 0.002, 0);
  box(n, w, 0.004, d, cover, 0, h - 0.002, 0);
  box(n, 0.008, h, d, cover, -w / 2 + 0.004, h / 2, 0);
  box(n, w - 0.012, h - 0.008, d - 0.006, PAL.paper, 0.002, h / 2, 0);
  box(n, 0.007, h, 0.003, INK, w / 2 - 0.045, h / 2, d / 2 + 0.0005);
  box(n, 0.007, 0.002, d, INK, w / 2 - 0.045, h + 0.001, 0);
  return n;
}

const notebookStack: ProcBuilder = (ctx) => {
  const g = part('notebookStack');
  const [a, b, c] = NOTE_LOOKS[ctx.look ?? 'earth'] ?? (NOTE_LOOKS.earth as [string, string, string]);
  notebook(g, 0.21, 0.026, 0.15, 0.08, 0, 0, 0.004, a);
  notebook(g, 0.19, 0.022, 0.135, -0.14, 0.026, 0.004, 0, b);
  notebook(g, 0.17, 0.018, 0.12, 0.22, 0.048, -0.003, -0.002, c);
  // the ribbon marker hangs out of the bottom book
  box(g, 0.005, 0.002, 0.034, PAL.brass, 0.04, 0.003, 0.088);
  // a blank sticky note
  const note = box(g, 0.05, 0.0015, 0.05, '#F3D98A', -0.045, 0.0668, 0.012);
  note.rotation.y = -0.3;
  // the pencil
  const pencil = part('pencil', g);
  pencil.position.set(0.02, 0.0715, -0.006);
  pencil.rotation.y = 0.5;
  const body = cyl(pencil, 0.0046, 0.0046, 0.15, '#E2B13C', 0, 0, 0, 6);
  body.rotation.z = Math.PI / 2;
  const ferrule = cyl(pencil, 0.0049, 0.0049, 0.014, PAL.brass, -0.082, 0, 0, 8);
  ferrule.rotation.z = Math.PI / 2;
  const eraser = cyl(pencil, 0.0045, 0.0045, 0.01, '#E0A0A0', -0.094, 0, 0, 8);
  eraser.rotation.z = Math.PI / 2;
  const tip = cone(pencil, 0.0046, 0.02, PAL.woodLight, 0.085, 0, 0, 6);
  tip.rotation.z = -Math.PI / 2;
  const lead = cone(pencil, 0.0018, 0.007, '#4A403A', 0.0975, 0, 0, 6);
  lead.rotation.z = -Math.PI / 2;
  return { group: g };
};

const laptopStand: ProcBuilder = (ctx) => {
  const g = part('laptopStand');
  const m = tones(ctx, { main: '#C9D1D6', dark: '#8E9AA1', light: '#E3E8EB' });
  const lean = part('lean', g);
  lean.position.set(0, 0.016, 0.075);
  lean.rotation.x = -0.4;
  soft(lean, 0.28, 0.23, 0.008, 0.003, m.main, 0, 0.115, -0.004);
  soft(lean, 0.28, 0.016, 0.026, 0.005, m.dark, 0, 0.008, 0.008);
  // the tablet leans on the panel, held by the lip
  soft(lean, 0.22, 0.155, 0.009, 0.008, '#35302D', 0, 0.098, 0.0075);
  box(lean, 0.202, 0.137, 0.002, '#2F4A57', 0, 0.098, 0.0125);
  box(lean, 0.1, 0.011, 0.002, '#E6DCC4', -0.03, 0.14, 0.0138);
  box(lean, 0.05, 0.006, 0.002, PAL.clay, 0.064, 0.14, 0.0138);
  for (const [x, col] of [
    [-0.066, PAL.clay],
    [-0.012, '#8FA68A'],
    [0.042, '#D1A64A'],
  ] as const) {
    soft(lean, 0.046, 0.046, 0.002, 0.008, col, x, 0.09, 0.0138);
  }
  box(lean, 0.17, 0.008, 0.002, '#E6DCC4', 0, 0.045, 0.0138);
  const dot = cyl(lean, 0.004, 0.004, 0.002, '#F3D98A', 0.074, 0.045, 0.0145, 10);
  dot.rotation.x = Math.PI / 2;
  // the base: two rails on the desk and a back bar; struts run up to the panel
  for (const s of [-1, 1]) {
    const rail = soft(g, 0.018, 0.016, 0.23, 0.006, m.dark, s * 0.1, 0.008, -0.01);
    rail.castShadow = true;
    const top = new Vector3(s * 0.1, 0.17, -0.012);
    lean.localToWorld(top);
    rod(g, [s * 0.1, 0.012, -0.115], [top.x, top.y, top.z], 0.007, 0.007, m.dark, 6);
  }
  cyl(g, 0.007, 0.007, 0.2, m.dark, 0, 0.013, -0.108, 8).rotation.z = Math.PI / 2;
  return { group: g };
};

const recordPlayer: ProcBuilder = (ctx) => {
  const g = part('recordPlayer');
  const c = tones(ctx, { main: '#8A5A3B', dark: '#5E3B27', light: '#A97A58' });
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) cyl(g, 0.014, 0.016, 0.012, '#3A2E28', sx * 0.18, 0.006, sz * 0.14, 8);
  soft(g, 0.42, 0.07, 0.34, 0.012, c.main, 0, 0.047, 0);
  box(g, 0.4, 0.005, 0.32, PAL.cream, 0, 0.0835, 0);
  box(g, 0.42, 0.006, 0.016, c.dark, 0, 0.056, 0.166);
  const cx = -0.06;
  const cz = 0.01;
  cyl(g, 0.125, 0.125, 0.008, '#8C8A86', cx, 0.0915, cz, 28);
  const disc = moving(part('disc', g));
  disc.position.set(cx, 0.0955, cz);
  cyl(disc, 0.116, 0.116, 0.004, '#2A2522', 0, 0.002, 0, 28);
  ring(disc, 0.095, 0.0013, '#40372F', 0, 0.0045, 0);
  ring(disc, 0.07, 0.0013, '#40372F', 0, 0.0045, 0);
  box(disc, 0.1, 0.0015, 0.014, '#4A423C', 0.055, 0.0045, 0.0);
  box(disc, 0.1, 0.0015, 0.014, '#4A423C', -0.055, 0.0045, 0.0);
  cyl(disc, 0.04, 0.04, 0.003, PAL.clay, 0, 0.0045, 0, 20);
  cyl(disc, 0.008, 0.008, 0.0032, PAL.cream, 0.022, 0.0047, 0.0, 8);
  cyl(disc, 0.003, 0.003, 0.014, PAL.brass, 0, 0.009, 0, 6);
  // the tone arm
  cyl(g, 0.024, 0.026, 0.02, '#8C8A86', 0.15, 0.096, -0.115, 14);
  const px = 0.15;
  const pz = -0.115;
  rod(g, [px, 0.112, pz], [0.036, 0.103, 0.034], 0.0035, 0.0035, '#C9D1D6', 6);
  rod(g, [px, 0.112, pz], [px + 0.021, 0.112, pz - 0.028], 0.0035, 0.0035, '#C9D1D6', 6);
  cyl(g, 0.011, 0.011, 0.024, '#55524F', px + 0.027, 0.112, pz - 0.036, 10).rotation.x = Math.PI / 2 - 0.6;
  const shell = box(g, 0.012, 0.005, 0.022, INK, 0.036, 0.1, 0.038);
  shell.rotation.y = 0.5;
  ball(g, 0.008, PAL.brass, px, 0.12, pz, 8);
  // controls on the front right
  cyl(g, 0.014, 0.014, 0.012, PAL.brass, 0.15, 0.092, 0.118, 14);
  cyl(g, 0.006, 0.006, 0.014, INK, 0.15, 0.092, 0.118, 8);
  box(g, 0.026, 0.006, 0.012, '#C9D1D6', 0.11, 0.0885, 0.122);
  return {
    group: g,
    animate: (t, motion) => {
      disc.rotation.y = -t * 0.9 * calm(motion);
    },
  };
};

const TV_LOOKS: Record<string, { body: string; trim: string }> = {
  cream: { body: '#E8DCC2', trim: '#B9A98A' },
  sage: { body: '#A9BBA2', trim: '#7F9479' },
  clay: { body: '#D08560', trim: '#A55F3F' },
};

const crtTv: ProcBuilder = (ctx) => {
  const g = part('crtTv');
  const pick = TV_LOOKS[ctx.look ?? 'cream'] ?? (TV_LOOKS.cream as { body: string; trim: string });
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) cyl(g, 0.014, 0.017, 0.03, '#4A403A', sx * 0.15, 0.015, sz * 0.11, 8);
  soft(g, 0.38, 0.26, 0.18, 0.026, pick.body, 0, 0.16, 0.07);
  soft(g, 0.29, 0.22, 0.15, 0.03, pick.trim, 0, 0.14, -0.09);
  // the bezel and the screen
  const sx = -0.045;
  soft(g, 0.275, 0.215, 0.012, 0.03, '#3A2E28', sx, 0.165, 0.158);
  soft(g, 0.245, 0.185, 0.01, 0.03, glow('#BFE3F0'), sx, 0.165, 0.165);
  const blobs = [
    moving(ellipsoid(g, 0.05, 0.033, 0.0016, glow('#FFD58A'), sx, 0.165, 0.171, 12)),
    moving(ellipsoid(g, 0.042, 0.03, 0.0016, glow('#F4A6A0'), sx, 0.165, 0.1715, 12)),
    moving(ellipsoid(g, 0.046, 0.026, 0.0016, glow('#8FD4C8'), sx, 0.165, 0.172, 12)),
  ];
  const roll = moving(box(g, 0.22, 0.012, 0.0014, glow('#EEF8FB'), sx, 0.165, 0.1725));
  // control strip
  box(g, 0.075, 0.2, 0.004, pick.trim, 0.148, 0.165, 0.1595);
  for (let i = 0; i < 5; i++) box(g, 0.048, 0.0045, 0.004, INK, 0.148, 0.232 - i * 0.0105, 0.1625);
  for (const [y, s] of [
    [0.13, 1],
    [0.09, 0.85],
  ] as const) {
    const k = cyl(g, 0.0155 * s, 0.0155 * s, 0.014, '#4A403A', 0.148, y, 0.166, 14);
    k.rotation.x = Math.PI / 2;
    box(g, 0.003, 0.014 * s, 0.004, PAL.cream, 0.148, y + 0.004 * s, 0.1745);
  }
  // rabbit ears
  cyl(g, 0.034, 0.038, 0.014, '#4A403A', 0, 0.297, 0.0, 14);
  ball(g, 0.016, '#4A403A', 0, 0.304, 0.0, 10);
  for (const s of [-1, 1]) {
    const tip: [number, number, number] = [s * 0.095, 0.415, -0.04];
    rod(g, [s * 0.004, 0.31, 0.0], tip, 0.0032, 0.0026, '#B7B4AE', 6);
    ball(g, 0.0065, '#B7B4AE', tip[0], tip[1], tip[2], 6);
  }
  const place = (t: number, k: number): void => {
    blobs.forEach((b, i) => {
      const f = 0.32 + i * 0.11;
      b.position.x = sx + Math.sin(t * f + i * 2.1) * 0.06 * k + (1 - k) * Math.sin(i * 2.1) * 0.06;
      b.position.y = 0.165 + Math.sin(t * (f + 0.07) + i * 1.3) * 0.045 * k + (1 - k) * Math.sin(i * 1.3) * 0.045;
    });
    roll.position.y = 0.165 + Math.sin(t * 0.26) * 0.075 * k + (1 - k) * 0.03;
  };
  place(0, 0);
  return {
    group: g,
    animate: (t, motion) => {
      place(t, calm(motion));
    },
  };
};

const RADIO_LOOKS: Record<string, { body: string; trim: string }> = {
  sage: { body: '#8FA68A', trim: '#F1E6D2' },
  clay: { body: '#C97B55', trim: '#F1E6D2' },
  mustard: { body: '#D1A64A', trim: '#F1E6D2' },
};

// A portable radio and cassette player
const cassetteRadio: ProcBuilder = (ctx) => {
  const g = part('cassetteRadio');
  const pick = RADIO_LOOKS[ctx.look ?? 'sage'] ?? (RADIO_LOOKS.sage as { body: string; trim: string });
  const dark = darken(pick.body, 0.25);
  for (const s of [-1, 1]) box(g, 0.05, 0.008, 0.07, '#3A2E28', s * 0.12, 0.004, 0);
  soft(g, 0.34, 0.17, 0.1, 0.02, pick.body, 0, 0.093, 0);
  box(g, 0.3, 0.008, 0.004, pick.trim, 0, 0.026, 0.0505);
  // the speakers
  for (const s of [-1, 1]) {
    const sp = cyl(g, 0.043, 0.043, 0.01, '#3A2E28', s * 0.1, 0.078, 0.05, 20);
    sp.rotation.x = Math.PI / 2;
    ring(g, 0.032, 0.0018, '#6B5A4E', s * 0.1, 0.078, 0.0565, 0, 0);
    ring(g, 0.019, 0.0018, '#6B5A4E', s * 0.1, 0.078, 0.0565, 0, 0);
    ball(g, 0.0095, pick.trim, s * 0.1, 0.078, 0.0575, 8);
  }
  // cassette window and buttons
  box(g, 0.1, 0.062, 0.004, dark, 0, 0.078, 0.0505);
  box(g, 0.086, 0.048, 0.004, '#2A2522', 0, 0.078, 0.0525);
  for (const s of [-1, 1]) {
    const reel = cyl(g, 0.0125, 0.0125, 0.003, '#E6DCC4', s * 0.022, 0.078, 0.0548, 12);
    reel.rotation.x = Math.PI / 2;
    const hub = cyl(g, 0.005, 0.005, 0.0035, '#2A2522', s * 0.022, 0.078, 0.0552, 8);
    hub.rotation.x = Math.PI / 2;
  }
  for (let i = 0; i < 4; i++) box(g, 0.016, 0.01, 0.008, i === 0 ? PAL.clay : pick.trim, (i - 1.5) * 0.02, 0.04, 0.053);
  // the tuner strip with a needle, and two knobs
  box(g, 0.11, 0.018, 0.004, pick.trim, 0, 0.142, 0.0505);
  box(g, 0.0025, 0.022, 0.005, PAL.clay, 0.012, 0.142, 0.0535);
  for (const s of [-1, 1]) {
    const k = cyl(g, 0.0115, 0.0115, 0.012, '#3A2E28', s * 0.08, 0.142, 0.055, 12);
    k.rotation.x = Math.PI / 2;
    box(g, 0.002, 0.008, 0.004, pick.trim, s * 0.08, 0.145, 0.061);
  }
  // the handle
  tube(g, [[-0.105, 0.172, 0], [-0.08, 0.205, 0], [0, 0.222, 0], [0.08, 0.205, 0], [0.105, 0.172, 0]], 0.0062, '#3A2E28', 24);
  // the telescopic aerial, leaning in over the body
  const base = new Vector3(0.14, 0.176, -0.028);
  const dir = new Vector3(-0.28, 0.96, 0).normalize();
  ball(g, 0.0085, '#3A2E28', base.x, base.y, base.z, 8);
  let p = base.clone();
  for (const [len, r] of [
    [0.085, 0.0036],
    [0.065, 0.0027],
    [0.055, 0.002],
  ] as const) {
    const q = p.clone().addScaledVector(dir, len);
    rod(g, [p.x, p.y, p.z], [q.x, q.y, q.z], r, r, '#C9D1D6', 6);
    ball(g, r * 1.5, '#8C8A86', q.x, q.y, q.z, 6);
    p = q;
  }
  return { group: g };
};

export const DEVICE_BUILDERS: Readonly<Record<string, ProcBuilder>> = {
  notebookStack,
  laptopStand,
  recordPlayer,
  crtTv,
  cassetteRadio,
};
