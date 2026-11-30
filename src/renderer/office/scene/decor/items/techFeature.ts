// Tech family, part 3: the two statement pieces (a jukebox and a brass telescope on a tripod)

import { Vector3, type Mesh } from 'three';
import { PAL, ball, box, cyl, glow, moving, part, soft, tones, tube, type ProcBuilder } from './kit';
import { bandAlong, calm, rod, type V3 } from './techParts';

const INK = '#3A2E28';

const jukebox: ProcBuilder = (ctx) => {
  const g = part('jukebox');
  const c = tones(ctx, { main: '#8A5A3B', dark: '#5E3B27', light: '#A97A58' });
  const brass = PAL.brass;
  const W = 0.74;
  const D = 0.5;
  const R = W / 2;
  const front = D / 2;
  const archY = 1.0;
  // plinth and body
  box(g, 0.7, 0.07, 0.46, c.dark, 0, 0.035, 0);
  box(g, 0.72, 0.012, 0.48, brass, 0, 0.076, 0);
  soft(g, W, 0.924, D, 0.02, c.main, 0, 0.538, 0);
  // the curved top: a half cylinder lying along z, with brass ribs round it
  const arch = cyl(g, R, R, D, c.main, 0, archY, 0, 32);
  arch.rotation.x = Math.PI / 2;
  for (const z of [-0.17, 0.17]) {
    const rib: V3[] = [];
    for (let i = 0; i <= 12; i++) {
      const a = (i / 12) * Math.PI;
      rib.push([Math.cos(a) * (R + 0.003), archY + Math.sin(a) * (R + 0.003), z]);
    }
    tube(g, rib, 0.0065, brass, 24);
  }
  // brass corner strips down the front, and a brass edge round the arch
  for (const s of [-1, 1]) {
    box(g, 0.032, 0.9, 0.014, brass, s * (R - 0.016), 0.53, front + 0.002);
    box(g, 0.022, 0.012, 0.012, c.dark, s * (R - 0.016), 0.085, front + 0.004);
  }
  const rim: V3[] = [];
  for (let i = 0; i <= 12; i++) {
    const a = (i / 12) * Math.PI;
    rim.push([Math.cos(a) * (R - 0.012), archY + Math.sin(a) * (R - 0.012), front + 0.003]);
  }
  tube(g, rim, 0.0125, brass, 24);
  // the sides: a dark inset panel with a brass border, so the turned piece is as finished as the
  // front
  for (const s of [-1, 1]) {
    box(g, 0.01, 0.56, 0.34, c.dark, s * (R + 0.003), 0.46, 0);
    for (const z of [-0.17, 0.17]) box(g, 0.014, 0.58, 0.012, brass, s * (R + 0.004), 0.46, z);
    for (const y of [0.17, 0.75]) box(g, 0.014, 0.012, 0.352, brass, s * (R + 0.004), y, 0);
  }
  // lower grille: cloth, slats and a brass frame
  box(g, 0.5, 0.33, 0.012, '#E6D3A8', 0, 0.3, front + 0.001);
  for (let i = 0; i < 13; i++) box(g, 0.006, 0.31, 0.006, c.dark, -0.24 + i * 0.04, 0.3, front + 0.007);
  box(g, 0.54, 0.02, 0.016, brass, 0, 0.475, front + 0.003);
  box(g, 0.54, 0.02, 0.016, brass, 0, 0.125, front + 0.003);
  for (const s of [-1, 1]) box(g, 0.02, 0.37, 0.016, brass, s * 0.26, 0.3, front + 0.003);
  // the control band: buttons and a coin plate
  box(g, 0.62, 0.075, 0.012, INK, 0, 0.545, front + 0.001);
  const tint = [PAL.clay, PAL.cream, brass];
  for (let i = 0; i < 6; i++) {
    const b = cyl(g, 0.0125, 0.0125, 0.012, tint[i % 3] as string, -0.26 + i * 0.042, 0.545, front + 0.009, 10);
    b.rotation.x = Math.PI / 2;
  }
  box(g, 0.1, 0.05, 0.008, brass, 0.22, 0.545, front + 0.008);
  box(g, 0.05, 0.007, 0.01, INK, 0.22, 0.55, front + 0.012);
  // the window: a brass frame round a glowing panel and a record
  const wy = 0.795;
  box(g, 0.55, 0.34, 0.016, brass, 0, wy, front + 0.004);
  box(g, 0.5, 0.29, 0.012, glow('#FFC98A'), 0, wy, front + 0.014);
  const disc = moving(part('record', g));
  disc.position.set(0, wy, front + 0.026);
  const d1 = cyl(disc, 0.125, 0.125, 0.012, INK, 0, 0, 0, 30);
  d1.rotation.x = Math.PI / 2;
  const g1 = cyl(disc, 0.1, 0.1, 0.0125, '#55493F', 0, 0, 0, 30);
  g1.rotation.x = Math.PI / 2;
  const g2 = cyl(disc, 0.092, 0.092, 0.013, INK, 0, 0, 0, 30);
  g2.rotation.x = Math.PI / 2;
  const lb = cyl(disc, 0.042, 0.042, 0.004, PAL.clay, 0, 0, 0.007, 20);
  lb.rotation.x = Math.PI / 2;
  const dot = cyl(disc, 0.009, 0.009, 0.005, PAL.cream, 0.024, 0, 0.0075, 8);
  dot.rotation.x = Math.PI / 2;
  box(disc, 0.1, 0.014, 0.0015, '#55493F', 0.075, 0, 0.0068);
  box(disc, 0.1, 0.014, 0.0015, '#55493F', -0.075, 0, 0.0068);
  // the pick-up arm over the record
  ball(g, 0.014, brass, 0.2, wy + 0.1, front + 0.03, 8);
  rod(g, [0.2, wy + 0.1, front + 0.03], [0.05, wy + 0.01, front + 0.034], 0.005, 0.005, brass, 6);
  // the arch: coral half sun, an amber and a mint tube, a ring of bulbs
  const sun = cyl(g, 0.165, 0.165, 0.01, glow('#FF9E7A'), 0, archY, front + 0.004, 28);
  sun.rotation.x = Math.PI / 2;
  const arc = (r: number, w: number, colour: string, z: number): void => {
    const pts: V3[] = [];
    for (let i = 0; i <= 12; i++) {
      const a = (i / 12) * Math.PI;
      pts.push([Math.cos(a) * r, archY + Math.sin(a) * r, front + z]);
    }
    tube(g, pts, w, glow(colour), 24);
  };
  arc(0.21, 0.0085, '#FFC98A', 0.006);
  arc(0.255, 0.0085, '#8FD4C8', 0.006);
  const lamps = ['#FFC98A', '#FF9E7A', '#8FD4C8'];
  const bulbs: Mesh[] = [];
  for (let i = 0; i <= 12; i++) {
    const a = (i / 12) * Math.PI;
    bulbs.push(
      moving(ball(g, 0.021, glow(lamps[i % 3] as string), Math.cos(a) * 0.305, archY + Math.sin(a) * 0.305, front + 0.01, 6)),
    );
  }
  // glowing columns beside the window
  for (const s of [-1, 1]) box(g, 0.014, 0.3, 0.012, glow('#FF9E7A'), s * 0.31, wy, front + 0.008);
  // a brass crown on top
  cyl(g, 0.03, 0.045, 0.026, brass, 0, archY + R + 0.008, 0, 12);
  ball(g, 0.026, brass, 0, archY + R + 0.03, 0, 8);
  return {
    group: g,
    animate: (t, motion) => {
      const k = calm(motion);
      disc.rotation.z = -t * 0.55 * k;
      bulbs.forEach((b, i) => b.scale.setScalar(1 + Math.sin(t * 1.0 - i * 0.55) * 0.2 * k));
    },
  };
};

const telescope: ProcBuilder = (ctx) => {
  const g = part('telescope');
  const w = tones(ctx, { main: '#8A5A3B', dark: '#5E3B27', light: '#A97A58' });
  const brass = PAL.brass;
  const brassD = '#9C7A2E';
  const brassL = '#E0C27A';
  const hubY = 0.88;
  // the tripod
  for (let i = 0; i < 3; i++) {
    const a = (i * Math.PI * 2) / 3 + (75 * Math.PI) / 180;
    const dir = new Vector3(Math.cos(a), 0, Math.sin(a));
    const top = new Vector3(dir.x * 0.04, hubY - 0.01, dir.z * 0.04);
    const foot = new Vector3(dir.x * 0.34, 0.017, dir.z * 0.34);
    const along: V3 = [foot.x - top.x, foot.y - top.y, foot.z - top.z];
    rod(g, [top.x, top.y, top.z], [foot.x, foot.y, foot.z], 0.021, 0.0135, w.main, 8);
    ball(g, 0.0175, brassD, foot.x, foot.y, foot.z, 8);
    const cuff = top.clone().lerp(foot, 0.1);
    bandAlong(g, 0.0255, 0.016, brass, [cuff.x, cuff.y, cuff.z], along, 10);
    const mid = top.clone().lerp(foot, 0.52);
    bandAlong(g, 0.021, 0.012, brass, [mid.x, mid.y, mid.z], along, 10);
    // the spreader arm to the middle
    rod(g, [mid.x, mid.y, mid.z], [0, mid.y + 0.045, 0], 0.0055, 0.0055, brassD, 5);
  }
  cyl(g, 0.026, 0.026, 0.034, brass, 0, 0.4714, 0, 10);
  // the head: a plate, a post, a bar and a fork
  cyl(g, 0.062, 0.072, 0.03, brassD, 0, hubY + 0.005, 0, 16);
  cyl(g, 0.064, 0.064, 0.008, brassL, 0, hubY + 0.022, 0, 16);
  cyl(g, 0.022, 0.026, 0.07, brass, 0, hubY + 0.05, 0, 10);
  const el = 0.75;
  const dh = new Vector3(0.707, 0, -0.707);
  const d = new Vector3(dh.x * Math.cos(el), Math.sin(el), dh.z * Math.cos(el)).normalize();
  const dirV: V3 = [d.x, d.y, d.z];
  const a = new Vector3(-dh.z, 0, dh.x);
  const P = new Vector3(0, hubY + 0.2, 0);
  const at = (k: number, v: Vector3 = d): V3 => [P.x + v.x * k, P.y + v.y * k, P.z + v.z * k];
  const yokeY = hubY + 0.085;
  rod(g, [0, hubY + 0.02, 0], [0, yokeY + 0.01, 0], 0.02, 0.02, brass, 8);
  rod(g, [-a.x * 0.085, yokeY, -a.z * 0.085], [a.x * 0.085, yokeY, a.z * 0.085], 0.014, 0.014, brass, 6);
  for (const s of [-1, 1]) {
    const lo: V3 = [s * a.x * 0.085, yokeY, s * a.z * 0.085];
    const hi: V3 = [s * a.x * 0.095, P.y, s * a.z * 0.095];
    rod(g, lo, hi, 0.0135, 0.0135, brass, 8);
    ball(g, 0.017, brassD, lo[0], lo[1], lo[2], 8);
    ball(g, 0.019, brassL, s * a.x * 0.118, P.y, s * a.z * 0.118, 8);
  }
  rod(g, at(-0.1, a), at(0.1, a), 0.0095, 0.0095, brassD, 6);
  // the tube: eyepiece, focuser, barrel with a grip and rings, flared dew shield and lens
  const seg = (k0: number, k1: number, r0: number, r1: number, colour: string, sides = 14): void => {
    rod(g, at(k0), at(k1), r0, r1, colour, sides);
  };
  seg(-0.5, -0.43, 0.012, 0.016, INK, 10);
  seg(-0.43, -0.34, 0.017, 0.024, brassD, 12);
  seg(-0.34, -0.3, 0.036, 0.038, brass, 14);
  seg(-0.3, 0.3, 0.042, 0.042, brass, 16);
  seg(-0.07, 0.09, 0.0438, 0.0438, '#6B4A3A', 16);
  seg(0.3, 0.33, 0.046, 0.046, brassD, 16);
  seg(0.33, 0.58, 0.05, 0.062, brassD, 18);
  for (const k of [-0.3, -0.075, 0.095, 0.3]) bandAlong(g, 0.0465, 0.008, brassL, at(k), dirV, 16);
  bandAlong(g, 0.064, 0.012, brass, at(0.58), dirV, 18);
  const lensAt = at(0.589);
  const lens = cyl(g, 0.057, 0.057, 0.006, '#9FC9D8', lensAt[0], lensAt[1], lensAt[2], 18);
  lens.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), d);
  // the finder scope on two brackets
  const u = new Vector3().crossVectors(a, d);
  if (u.y < 0) u.negate();
  u.normalize();
  const f0 = new Vector3(...at(0.02)).addScaledVector(u, 0.095);
  const f1 = new Vector3(...at(0.24)).addScaledVector(u, 0.095);
  rod(g, [f0.x, f0.y, f0.z], [f1.x, f1.y, f1.z], 0.014, 0.017, INK, 8);
  ball(g, 0.012, brassD, f0.x - d.x * 0.012, f0.y - d.y * 0.012, f0.z - d.z * 0.012, 8);
  for (const k of [0.07, 0.19]) {
    const base = new Vector3(...at(k)).addScaledVector(u, 0.035);
    const head = new Vector3(...at(k)).addScaledVector(u, 0.095);
    rod(g, [base.x, base.y, base.z], [head.x, head.y, head.z], 0.007, 0.007, brass, 6);
    bandAlong(g, 0.0175, 0.008, brass, [head.x, head.y, head.z], dirV, 10);
  }
  return { group: g };
};

export const FEATURE_BUILDERS: Readonly<Record<string, ProcBuilder>> = {
  jukebox,
  telescope,
};
