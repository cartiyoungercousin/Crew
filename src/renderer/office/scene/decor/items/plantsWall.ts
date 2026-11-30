// Built-in pieces: the plants that hang on the wall (Cosmetics v2)

import { ball, box, cyl, ellipsoid, moving, part, pot, ring, tones, tube, type ProcBuilder } from './kit';
import { GREENS, blade, flatten, sway } from './plantsParts';

const ROPE = '#E6D9BC';
const ROPE_DARK = '#C9B58C';
const WOOD_BEAD = '#C99A68';
const BRASS = '#C9A24E';

const macrameHanger: ProcBuilder = (ctx) => {
  const out = part('macrameHanger');
  // everything is drawn from the hook at yt; the whole drawing is lowered so the lowest vine tip
  // rests on y = 0
  const g = part('body', out);
  g.position.y = -0.113;
  const yt = 0.77;
  const hz = 0.05;
  // the hook: a round plate on the wall and an arm that goes out and curls up at its end
  const plate = cyl(g, 0.022, 0.022, 0.008, BRASS, 0, yt, 0.004, 14);
  plate.rotation.x = Math.PI / 2;
  tube(g, [[0, yt, 0.006], [0, yt, 0.045], [0, yt + 0.002, 0.07], [0, yt + 0.02, 0.078], [0, yt + 0.03, 0.068]], 0.005, BRASS, 10);
  ball(g, 0.007, BRASS, 0, yt + 0.03, 0.066, 6);
  // everything below hangs from the ring and swings about the hook
  const swing = moving(part('swing', g));
  swing.position.set(0, yt, hz);
  const h = part('hang', swing);
  h.position.set(0, -yt, -hz);
  const R = 0.03;
  const ringY = yt + 0.011 - R;
  ring(h, R, 0.0065, WOOD_BEAD, 0, ringY, hz);
  const rb = ringY - R;
  // the collar knot and the cords to the pot
  const potR = 0.085;
  const potH = 0.12;
  const rimY = 0.52;
  const pcx = 0;
  const pcz = 0.115;
  cyl(h, 0.013, 0.011, 0.04, ROPE_DARK, 0, rb - 0.015, hz, 8);
  const knotY = rb - 0.036;
  const angles = [0.78, 2.36, 3.93, 5.5];
  for (const a of angles) {
    const rx = pcx + Math.sin(a) * (potR - 0.004);
    const rz = pcz + Math.cos(a) * (potR - 0.004);
    tube(h, [[0, knotY, hz], [rx * 0.4, knotY - (knotY - rimY) * 0.4, hz + (rz - hz) * 0.4], [rx, rimY + 0.004, rz]], 0.0042, ROPE, 6);
    ball(h, 0.009, WOOD_BEAD, rx * 0.5, knotY - (knotY - rimY) * 0.55, hz + (rz - hz) * 0.5, 6);
  }
  // the pot
  const pg = part('pot', h);
  pg.position.set(pcx, rimY - potH, pcz);
  pot(pg, ctx, potR, potH);
  // a second set of cords cradles the pot and meets in a knot below it
  const kb = rimY - potH - 0.03;
  for (const a of angles) {
    const s = Math.sin(a);
    const c = Math.cos(a);
    tube(
      h,
      [
        [pcx + s * (potR - 0.004), rimY + 0.004, pcz + c * (potR - 0.004)],
        [pcx + s * (potR * 0.88 + 0.004), rimY - potH * 0.45, pcz + c * (potR * 0.88 + 0.004)],
        [pcx + s * (potR * 0.66 + 0.004), rimY - potH + 0.006, pcz + c * (potR * 0.66 + 0.004)],
        [pcx + s * 0.012, kb + 0.012, pcz + c * 0.012],
      ],
      0.0042,
      ROPE,
      8,
    );
  }
  cyl(h, 0.016, 0.012, 0.03, ROPE_DARK, pcx, kb, pcz, 8);
  // the fringe
  for (let i = 0; i < 9; i++) {
    const a = i * 0.7;
    const ex = Math.sin(a) * (0.012 + 0.012 * (i % 3));
    const ez = Math.cos(a) * (0.012 + 0.012 * (i % 3));
    const len = 0.13 + 0.035 * (i % 4);
    tube(h, [[pcx + Math.sin(a) * 0.006, kb - 0.012, pcz + Math.cos(a) * 0.006], [pcx + ex * 1.4, kb - 0.012 - len * 0.5, pcz + ez * 1.4], [pcx + ex * 1.8, kb - 0.012 - len, pcz + ez * 1.8]], 0.0032, ROPE, 6);
  }
  // the pothos: a bushy top and vines trailing over the rim
  const cols = [GREENS.leaf, GREENS.leafDark, GREENS.leafLight];
  for (let i = 0; i < 12; i++) {
    const yaw = i * 2.4;
    const rad = 0.025 + 0.02 * (i % 3);
    blade(
      h,
      { len: 0.085 - 0.006 * (i % 3), wid: 0.08 - 0.006 * (i % 3), pitch: 0.45 + 0.15 * (i % 4), bend: 0.65, profile: 'heart', base: 0.5, lobe: 0.016, fold: 0.2, segs: 4 },
      cols[i % 3] as string,
      pcx + Math.sin(yaw) * rad,
      rimY - 0.01,
      pcz + Math.cos(yaw) * rad,
      yaw,
    );
  }
  const vines: [number, number, number][] = [
    [1.57, 0.28, 1],
    [4.7, 0.24, -1],
    [0.1, 0.18, 1],
  ];
  vines.forEach(([a, drop, side], vi) => {
    const x0 = pcx + Math.sin(a) * (potR - 0.01);
    const z0 = pcz + Math.cos(a) * (potR - 0.01);
    const out = Math.sin(a) * 0.026;
    const outz = Math.cos(a) * 0.026;
    const pts: [number, number, number][] = [
      [x0, rimY, z0],
      [x0 + out, rimY + 0.012, z0 + outz],
      [x0 + out * 2.2 + side * 0.012, rimY - drop * 0.4, z0 + outz * 2.2],
      [x0 + out * 2.6 - side * 0.01, rimY - drop * 0.75, z0 + outz * 2.6],
      [x0 + out * 2.8 + side * 0.014, rimY - drop, z0 + outz * 2.8],
    ];
    tube(h, pts, 0.0032, GREENS.stem, 10);
    for (let k = 1; k < pts.length; k++) {
      const p = pts[k] as [number, number, number];
      blade(h, { len: 0.07, wid: 0.065, pitch: 2.55, bend: 0.3, profile: 'heart', base: 0.5, lobe: 0.014, fold: 0.2, segs: 4 }, cols[(k + vi) % 3] as string, p[0], p[1], p[2], a + (k % 2 ? 0.9 : -0.9));
    }
    const last = pts[pts.length - 1] as [number, number, number];
    blade(h, { len: 0.055, wid: 0.05, pitch: 2.9, bend: 0.1, profile: 'heart', base: 0.5, lobe: 0.01, fold: 0.2, segs: 3 }, GREENS.leafLight, last[0], last[1], last[2], a);
  });
  flatten(swing);
  return {
    group: out,
    animate: (t, motion) => sway(swing, t, motion, 0.018, 0.55, 0.3),
  };
};

const mossFrame: ProcBuilder = (ctx) => {
  const g = part('mossFrame');
  const c = tones(ctx, { main: '#C99A68', dark: '#8A5A3B', light: '#E3C197' });
  const W = 0.72;
  const H = 0.5;
  const D = 0.1;
  const b = 0.05;
  box(g, W, H, 0.014, '#4A3A30', 0, H / 2, 0.007);
  box(g, W, b, D, c.main, 0, H - b / 2, D / 2);
  box(g, W, b, D, c.main, 0, b / 2, D / 2);
  box(g, b, H - 2 * b, D, c.main, -W / 2 + b / 2, H / 2, D / 2);
  box(g, b, H - 2 * b, D, c.main, W / 2 - b / 2, H / 2, D / 2);
  // a lighter lip on the front of the frame
  box(g, W - 0.01, 0.008, 0.008, c.light, 0, H - 0.004, D - 0.004 + 0.002);
  const iw = W - 2 * b;
  const ih = H - 2 * b;
  const mosses = [GREENS.mossDark, GREENS.moss, '#93B06B', '#A9BE7E'];
  const cols = 8;
  const rows = 5;
  const dx = iw / cols;
  const dy = ih / rows;
  for (let r = 0; r < rows; r++) {
    for (let k = 0; k < cols; k++) {
      const jx = (((k * 7 + r * 3) % 5) - 2) * 0.006;
      const jy = (((k * 5 + r * 11) % 5) - 2) * 0.006;
      const x = -iw / 2 + dx * (k + 0.5) + jx + (r % 2 ? dx * 0.25 : -dx * 0.1);
      const y = b + dy * (r + 0.5) + jy;
      const rad = 0.056 + 0.008 * ((k + r) % 3);
      const e = ellipsoid(g, rad, rad * 0.95, 0.034 + 0.006 * ((k * r) % 3), mosses[(k + 2 * r) % 4] as string, Math.max(-iw / 2 + 0.03, Math.min(iw / 2 - 0.03, x)), y, 0.04 + 0.006 * ((k + r) % 3), 6);
      e.rotation.z = (k + r) * 0.7;
    }
  }
  // lichen patches
  for (const [x, y] of [[-0.21, 0.17], [0.18, 0.3], [-0.05, 0.2], [0.26, 0.14]] as const) {
    ellipsoid(g, 0.03, 0.026, 0.012, '#C7D1B5', x, y, 0.082, 6);
    ball(g, 0.012, '#DDE3CD', x + 0.018, y + 0.012, 0.09, 5);
  }
  // two small rosettes growing out of the moss (the group turns +y into the room)
  for (const [x, y] of [[0.14, 0.2], [-0.19, 0.31]] as const) {
    const rg = part('rosette', g);
    rg.position.set(x, y, 0.07);
    rg.rotation.x = Math.PI / 2;
    for (let k = 0; k < 3; k++) {
      const n = 5 + k * 2;
      for (let j = 0; j < n; j++) {
        const yaw = (j / n) * Math.PI * 2 + k * 0.4;
        blade(rg, { len: 0.04 + 0.01 * k, wid: 0.032 + 0.004 * k, pitch: 0.25 + 0.45 * k, bend: 0.25, profile: 'petal', fold: 0.5, segs: 3 }, k === 0 ? '#A9CAB4' : '#7FA891', Math.sin(yaw) * 0.003, 0.004 - 0.003 * k, Math.cos(yaw) * 0.003, yaw);
      }
    }
  }
  return { group: g };
};

export const PLANTS_WALL_BUILDERS: Readonly<Record<string, ProcBuilder>> = { macrameHanger, mossFrame };
