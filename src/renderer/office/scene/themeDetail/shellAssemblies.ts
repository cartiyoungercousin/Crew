import {
  CASING_WIDTH,
  DOOR_HEIGHT,
  WINDOW_WIDTH,
  WINDOW_Y0,
  WINDOW_Y1,
  wallTrim,
  type SideOpening,
} from '../wallTrim';
import { Parts, type Wall } from './parts';
import { WALL_H } from './surfaceStyles';
import type { Layer, LightsStyle, ShellStyle, WindowStyle } from './shellStyles';

export interface WallSpan {
  from: number;
  to: number;
  y0: number;
  y1: number;
}

export interface ShellFacts {
  width: number;
  depth: number;
  baseWidth: number;
  baseDepth: number;
  windows: readonly number[];
  door: { x: number; w: number };
  sideDoors: readonly SideOpening[];
  reserved: { z0: readonly WallSpan[]; x0: readonly WallSpan[] };
  counter: number | null;
  // the floor pieces that stand against the z = 0 wall (their span along it)
  against: readonly { from: number; to: number }[];
}

export const WALL_T = 0.15;
const CAP_TOP = WALL_H + 0.04;
/** The farthest a piece of skirting or rail stands out */
export const TRIM_DEPTH_MAX = 0.095;
/** the thickness of a flat piece on the wall (the user's pictures stand 0.03 from the wall) */
export const FLAT_MAX = 0.035;
export const PANEL_TOP = 0.92;
export const BAND_FROM = 2.58;
export const HANG_ARM_Y = 2.8;
export const HANG_REACH = 0.36;
export const HANG_LOW = 2.2;

const lengthOf = (f: ShellFacts, wall: Wall): number => (wall === 'z0' ? f.width : f.depth);

function layers(
  P: Parts,
  wall: Wall,
  from: number,
  to: number,
  y: number,
  ls: readonly Layer[],
): void {
  let at = y;
  for (const l of ls) {
    P.wallBox(wall, l.m, from, to, at, at + l.h, 0, Math.min(TRIM_DEPTH_MAX, l.d));
    at += l.h;
  }
}

export function trim(P: Parts, f: ShellFacts, S: ShellStyle): void {
  P.zone = 'trim';
  for (const seg of wallTrim(f)) {
    switch (seg.kind) {
      case 'baseboard':
        layers(P, seg.wall, seg.from, seg.to, 0, S.baseboard);
        break;
      case 'rail':
        if (S.rail) layers(P, seg.wall, seg.from, seg.to, seg.y0, S.rail);
        break;
      case 'casing-side': {
        P.zone = 'door';
        P.wallBox(seg.wall, S.casingMat, seg.from, seg.to, seg.y0, seg.y1, 0, seg.depth);
        if (S.casing === 'blocks') {
          // a plinth block at the foot of each post
          P.wallBox(
            seg.wall,
            S.casingMat,
            seg.from - 0.015,
            seg.to + 0.015,
            0,
            0.16,
            0,
            Math.min(TRIM_DEPTH_MAX, seg.depth + 0.012),
          );
        }
        P.zone = 'trim';
        break;
      }
      case 'casing-head': {
        P.zone = 'door';
        P.wallBox(seg.wall, S.casingMat, seg.from, seg.to, seg.y0, seg.y1, 0, seg.depth);
        if (S.casing === 'blocks') {
          // a lip over the head, and a block at each corner
          P.wallBox(
            seg.wall,
            S.casingMat,
            seg.from - 0.03,
            seg.to + 0.03,
            seg.y1,
            seg.y1 + 0.035,
            0,
            Math.min(TRIM_DEPTH_MAX, seg.depth + 0.015),
          );
          for (const [a0, a1] of [
            [seg.from - 0.005, seg.from + CASING_WIDTH + 0.02],
            [seg.to - CASING_WIDTH - 0.02, seg.to + 0.005],
          ] as const)
            P.wallBox(
              seg.wall,
              S.casingMat,
              a0,
              a1,
              DOOR_HEIGHT - 0.01,
              seg.y1,
              0,
              Math.min(TRIM_DEPTH_MAX, seg.depth + 0.012),
            );
        }
        P.zone = 'trim';
        break;
      }
    }
  }
}

/** Run a strip along a wall's inner face */
function strip(P: Parts, f: ShellFacts, m: string, y0: number, y1: number, depth: number): void {
  P.wallBox('x0', m, depth, f.depth, y0, y1, 0, depth);
  P.wallBox('z0', m, 0, f.width, y0, y1, 0, depth);
}

export function cap(P: Parts, f: ShellFacts, S: ShellStyle): void {
  const m = S.capMat;
  P.zone = 'cap';
  // the flat cap the room has always had
  P.box(m, -WALL_T - 0.01, 0.01, WALL_H, CAP_TOP, -WALL_T - 0.01, f.depth);
  P.box(m, 0.01, f.width, WALL_H, CAP_TOP, -WALL_T - 0.01, 0.01);
  P.zone = 'trim';
  switch (S.cap) {
    case 'cove':
      strip(P, f, m, 2.655, WALL_H, 0.035);
      strip(P, f, m, 2.68, WALL_H, 0.06);
      break;
    case 'crown':
      strip(P, f, m, 2.6, 2.64, 0.03);
      strip(P, f, m, 2.635, 2.675, 0.055);
      strip(P, f, m, 2.665, WALL_H, 0.08);
      break;
    case 'steel':
      strip(P, f, m, 2.66, WALL_H, 0.03);
      break;
    case 'scallop': {
      strip(P, f, m, 2.665, WALL_H, 0.02);
      for (const wall of ['x0', 'z0'] as const) {
        const len = lengthOf(f, wall);
        const start = wall === 'x0' ? 0.1 : 0.06;
        for (let a = start + 0.06; a < len - 0.05; a += 0.12)
          P.wallCyl(wall, m, a, 2.64, 0.012, 0.065, 0.065, 0.02, 'd', 14);
      }
      break;
    }
    default:
      break;
  }
}

// Points along a wall at about `spacing`, starting `from`, skipping spans.
function spots(
  len: number,
  from: number,
  to: number,
  spacing: number,
  skip: readonly { from: number; to: number }[] = [],
): number[] {
  const n = Math.max(1, Math.round((to - from) / spacing));
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = from + ((i + 0.5) / n) * (to - from);
    if (a < 0.3 || a > len - 0.3) continue;
    if (skip.some((s) => a > s.from && a < s.to)) continue;
    out.push(Math.round(a * 100) / 100);
  }
  return out;
}

export function above(P: Parts, f: ShellFacts, S: ShellStyle): void {
  if (!S.above) return;
  P.zone = 'above';
  P.tier = 1;
  const m = S.aboveMat;
  for (const wall of ['x0', 'z0'] as const) {
    const len = lengthOf(f, wall);
    const a0 = wall === 'x0' ? -0.4 : -0.4;
    switch (S.above) {
      case 'beam':
        // a timber plate behind the wall top, with ties that cross over it every few metres
        P.wallBox(wall, m, a0, len, 2.5, 2.96, -0.42, -0.15);
        for (const a of spots(len, 0.6, len - 0.4, 1.6))
          P.wallBox(wall, m, a - 0.06, a + 0.06, 2.8, 2.9, -0.42, 0.04);
        break;
      case 'duct':
        P.wallCyl(wall, m, (a0 + len) / 2, 2.86, -0.4, 0.17, 0.17, len - a0, 'a', 18);
        for (let a = 0.8; a < len - 0.4; a += 1.6)
          P.wallCyl(wall, 'iron', a, 2.86, -0.4, 0.185, 0.185, 0.06, 'a', 18);
        // the flat-bar hangers that carry it
        for (let a = 1.6; a < len - 0.4; a += 3.2)
          P.wallBox(wall, 'iron', a - 0.02, a + 0.02, 2.5, 3.04, -0.43, -0.37);
        break;
      case 'pergola': {
        for (let a = 0.5; a < len - 0.2; a += 1.2)
          P.wallBox(wall, m, a - 0.035, a + 0.035, 2.82, 2.9, -0.45, HANG_REACH);
        P.wallBox(wall, m, -0.45, len, 2.9, 2.96, HANG_REACH - 0.07, HANG_REACH);
        P.wallBox(wall, m, -0.45, len, 2.82, 2.9, -0.45, -0.38);
        break;
      }
      case 'log':
        P.wallCyl(wall, m, (a0 + len) / 2, 2.84, -0.36, 0.125, 0.125, len - a0, 'a', 10);
        for (const a of spots(len, 0.6, len - 0.4, 1.8))
          P.wallCyl(wall, m, a, 2.86, -0.02, 0.06, 0.06, 0.8, 'd', 8);
        break;
    }
  }
}

const ROD_REACH = 1.2;
const CURTAIN_TOP = 2.34;

export function windows(P: Parts, f: ShellFacts, S: ShellStyle): void {
  for (const zc of f.windows) {
    P.tier = 0;
    windowAssembly(P, zc, S.window);
  }
}

function windowAssembly(P: Parts, zc: number, W: WindowStyle): void {
  const w = WINDOW_WIDTH;
  const y0 = WINDOW_Y0;
  const y1 = WINDOW_Y1;
  const a0 = zc - w / 2;
  const a1 = zc + w / 2;
  const m = W.mat;
  P.zone = 'window';
  // ---- the frame: jambs, head and sill rail inside the opening, mullions between the lights
  const j = W.jamb;
  P.wallBox('x0', m, a0, a0 + j, y0, y1, -0.035, 0.035);
  P.wallBox('x0', m, a1 - j, a1, y0, y1, -0.035, 0.035);
  P.wallBox('x0', m, a0, a1, y1 - j, y1, -0.035, 0.035);
  P.wallBox('x0', m, a0, a1, y0, y0 + j, -0.035, 0.035);
  for (let c = 1; c < W.cols; c++) {
    const a = a0 + ((a1 - a0) * c) / W.cols;
    P.wallBox('x0', m, a - W.bar / 2, a + W.bar / 2, y0, y1, -0.025, 0.025);
  }
  for (let r = 1; r < W.rows; r++) {
    const y = y0 + ((y1 - y0) * r) / W.rows;
    P.wallBox('x0', m, a0, a1, y - W.bar / 2, y + W.bar / 2, -0.025, 0.025);
  }
  // ---- the casing round the opening, the head, and the sill
  const cs = W.casing;
  if (cs > 0) {
    P.wallBox('x0', m, a0 - cs, a0, y0, y1 + cs, 0, 0.03);
    P.wallBox('x0', m, a1, a1 + cs, y0, y1 + cs, 0, 0.03);
    P.wallBox('x0', m, a0 - cs, a1 + cs, y1, y1 + cs, 0, 0.034);
    if (W.head === 'lintel')
      P.wallBox('x0', m, a0 - cs - 0.03, a1 + cs + 0.03, y1 + cs, y1 + cs + 0.04, 0, 0.06);
    if (W.head === 'cornice') {
      P.wallBox('x0', m, a0 - cs - 0.02, a1 + cs + 0.02, y1 + cs, y1 + cs + 0.035, 0, 0.05);
      P.wallBox('x0', m, a0 - cs - 0.05, a1 + cs + 0.05, y1 + cs + 0.035, y1 + cs + 0.07, 0, 0.075);
      P.wallBox('x0', m, a0 - cs - 0.03, a1 + cs + 0.03, y1 + cs + 0.07, y1 + cs + 0.1, 0, 0.055);
    }
    P.wallBox('x0', m, a0 - cs - 0.02, a1 + cs + 0.02, y0 - 0.11, y0 - 0.04, 0, 0.035);
  }
  const deep = W.sill !== 'plain';
  const sillM = W.sill === 'stone' ? 'stone' : m;
  P.wallBox(
    'x0',
    sillM,
    a0 - 0.13,
    a1 + 0.13,
    y0 - 0.04,
    y0 + (deep ? 0.012 : 0),
    -0.02,
    deep ? 0.26 : 0.18,
  );
  if (deep) P.wallBox('x0', sillM, a0 - 0.15, a1 + 0.15, y0 - 0.052, y0 - 0.04, 0.0, 0.2);

  // ---- the dressing
  P.tier = 1;
  const hi = Math.min(a1 + ROD_REACH / 2, zc + 1.22);
  const lo = Math.max(a0 - ROD_REACH / 2, zc - 1.22);
  switch (W.dressing) {
    case 'curtains':
    case 'drapes': {
      const panels = W.dressing === 'drapes' ? 4 : 3;
      const fw = W.dressing === 'drapes' ? 0.105 : 0.14;
      for (const dir of [-1, 1]) {
        const edge = zc + dir * (w / 2 + 0.02);
        for (let i = 0; i < panels; i++) {
          const cz = edge + dir * (0.075 + i * fw * 1.03);
          const depth =
            (W.dressing === 'drapes' ? 0.12 : 0.1) +
            (i % 2) * (W.dressing === 'drapes' ? 0.06 : 0.045);
          const cm = i % 2 ? 'curtainLo' : W.cloth;
          P.wallBox('x0', cm, cz - fw / 2, cz + fw / 2, W.hang, CURTAIN_TOP, 0.02, 0.02 + depth);
        }
        if (W.tieback) {
          const outer = edge + dir * (0.075 + (panels - 1) * fw * 1.03 + fw / 2);
          const [t0, t1] = dir < 0 ? [outer, edge] : [edge, outer];
          P.wallBox('x0', 'brass', t0, t1, 1.18, 1.22, 0.015, 0.2);
        }
      }
      break;
    }
    case 'cafe': {
      // a cafe curtain: a rod half way up the glass and a short gathered panel under it
      P.wallCyl('x0', 'brass', zc, 1.58, 0.045, 0.012, 0.012, w + 0.04, 'a', 8);
      const n = 9;
      for (let i = 0; i < n; i++) {
        const a = a0 + ((i + 0.5) / n) * w;
        P.wallBox(
          'x0',
          i % 2 ? 'curtainLo' : W.cloth,
          a - w / n / 2,
          a + w / n / 2,
          y0 + 0.07,
          1.58,
          0.03,
          0.065 + (i % 2) * 0.035,
        );
      }
      break;
    }
    case 'roller': {
      const bottom = y1 - W.drop * (y1 - y0);
      P.wallBox('x0', W.cloth, a0 + W.jamb, a1 - W.jamb, bottom, y1 - W.jamb, 0.0, 0.03);
      P.wallBox('x0', 'trimLo', a0 + W.jamb, a1 - W.jamb, bottom - 0.035, bottom, 0.0, 0.04);
      P.wallBall('x0', 'trimLo', zc, bottom - 0.08, 0.025, 0.012, 0.03, 0.012);
      P.wallBox('x0', 'trimLo', a0, a1, y1 - W.jamb, y1 + 0.05, 0, 0.07);
      break;
    }
    case 'shutters': {
      for (const dir of [-1, 1]) {
        const e = dir < 0 ? a0 : a1;
        const [t0, t1] = dir < 0 ? [e - 0.42, e - 0.0] : [e + 0.0, e + 0.42];
        P.wallBox('x0', W.cloth, t0, t1, y0, y0 + 0.05, 0.0, 0.045);
        P.wallBox('x0', W.cloth, t0, t1, y1 - 0.05, y1, 0.0, 0.045);
        P.wallBox('x0', W.cloth, t0, t0 + 0.05, y0, y1, 0.0, 0.045);
        P.wallBox('x0', W.cloth, t1 - 0.05, t1, y0, y1, 0.0, 0.045);
        for (let y = y0 + 0.07; y < y1 - 0.08; y += 0.075)
          P.wallBox('x0', 'woodDark', t0 + 0.05, t1 - 0.05, y, y + 0.038, 0.0, 0.042, { rz: 0.0 });
      }
      break;
    }
    default:
      break;
  }
  if (W.rod && (W.dressing === 'curtains' || W.dressing === 'drapes')) {
    P.wallCyl('x0', W.rod, (lo + hi) / 2, CURTAIN_TOP + 0.03, 0.06, 0.016, 0.016, hi - lo, 'a', 8);
    for (const a of [lo, hi])
      P.wallBall('x0', W.rod, a, CURTAIN_TOP + 0.03, 0.06, 0.03, 0.03, 0.03);
  }
  // ---- the valance over the dressing
  const vlo = Math.max(a0 - 0.5, zc - 1.22);
  const vhi = Math.min(a1 + 0.5, zc + 1.22);
  if (W.valance === 'box') P.wallBox('x0', W.cloth, vlo, vhi, 2.18, 2.37, 0.02, 0.16);
  if (W.valance === 'scallop') {
    P.wallBox('x0', W.cloth, vlo, vhi, 2.24, 2.37, 0.02, 0.14);
    const n = Math.floor((vhi - vlo) / 0.14);
    for (let i = 0; i < n; i++) {
      const a = vlo + ((i + 0.5) / n) * (vhi - vlo);
      P.wallCyl('x0', i % 2 ? 'curtainLo' : W.cloth, a, 2.24, 0.08, 0.075, 0.075, 0.12, 'd', 12);
    }
  }
  if (W.valance === 'swag') {
    P.wallBox('x0', W.cloth, vlo, vhi, 2.27, 2.38, 0.02, 0.15);
    const n = 4;
    for (let i = 0; i < n; i++) {
      const a = vlo + ((i + 0.5) / n) * (vhi - vlo);
      P.wallBall(
        'x0',
        i % 2 ? 'curtainLo' : W.cloth,
        a,
        2.2,
        0.085,
        ((vhi - vlo) / n) * 0.55,
        0.085,
        0.075,
      );
      P.wallBall('x0', 'brass', vlo + (i / n) * (vhi - vlo), 2.12, 0.1, 0.018, 0.04, 0.018);
    }
    P.wallBall('x0', 'brass', vhi, 2.12, 0.1, 0.018, 0.04, 0.018);
  }
  // ---- what stands on the sill and hangs about the window
  P.tier = 2;
  for (const extra of W.extras) {
    switch (extra) {
      case 'herbs':
        for (let i = 0; i < 4; i++) {
          const a = zc - 0.58 + i * 0.14;
          P.wallCyl('x0', 'terracotta', a, y0 + 0.04, 0.12, 0.042, 0.03, 0.08, 'y', 8);
          P.wallBall(
            'x0',
            i % 2 ? 'leaf' : 'leafLight',
            a,
            y0 + 0.11,
            0.12,
            0.05,
            0.05 + (i % 2) * 0.02,
            0.05,
          );
        }
        break;
      case 'jars': {
        const cols = ['bloom', 'leafLight', 'bloomGold', 'terracotta', 'steel', 'bloom'];
        for (let i = 0; i < 6; i++) {
          const a = zc - 0.62 + i * 0.11;
          P.wallCyl('x0', cols[i]!, a, y0 + 0.05, 0.14, 0.03, 0.03, 0.09, 'y', 8);
          P.wallCyl('x0', 'woodDark', a + 0.008, y0 + 0.15, 0.14, 0.006, 0.006, 0.12, 'y', 5);
          P.wallBall(
            'x0',
            i % 2 ? 'terracotta' : 'iron',
            a + 0.008,
            y0 + 0.215,
            0.14,
            0.012,
            0.025,
            0.012,
          );
        }
        break;
      }
      case 'cushion':
        P.wallBox('x0', 'cushion', zc - 0.66, zc + 0.12, y0 + 0.012, y0 + 0.085, 0.03, 0.24);
        P.wallBall('x0', 'cushion', zc - 0.62, y0 + 0.16, 0.12, 0.09, 0.09, 0.05);
        break;
      case 'flowers': {
        P.wallBox('x0', 'woodDark', zc - 0.58, zc + 0.12, y0 + 0.012, y0 + 0.1, 0.05, 0.19);
        for (let i = 0; i < 9; i++) {
          const a = zc - 0.55 + i * 0.075;
          P.wallBall('x0', 'leaf', a, y0 + 0.14, 0.12, 0.045, 0.05, 0.045);
          if (i % 2 === 0)
            P.wallBall(
              'x0',
              i % 4 === 0 ? 'bloom' : 'bloomGold',
              a + 0.01,
              y0 + 0.2,
              0.13,
              0.025,
              0.025,
              0.025,
            );
        }
        break;
      }
      case 'ivy': {
        for (const dir of [-1, 1]) {
          const a = (dir < 0 ? a0 - cs - 0.03 : a1 + cs + 0.03) - (cs > 0 ? 0 : 0.0);
          for (let y = 0.98; y < 2.3; y += 0.085) {
            const k = Math.round(y * 100);
            P.wallBall(
              'x0',
              k % 2 ? 'leaf' : 'leafLight',
              a + dir * ((k % 7) * 0.006),
              y,
              0.045,
              0.05,
              0.034,
              0.02,
            );
          }
          // a strand that trails down the wall under the sill
          for (let y = 0.9; y > 0.58; y -= 0.07)
            P.wallBall('x0', 'leaf', a + dir * 0.02, y, 0.04, 0.035, 0.028, 0.018);
        }
        break;
      }
      case 'hanging':
        for (const dir of [-1, 1]) {
          const a = zc + dir * 0.4;
          P.wallCyl('x0', 'cream', a, 2.13, 0.2, 0.004, 0.004, 0.42, 'y', 4);
          P.wallCyl('x0', 'terracotta', a, 1.9, 0.2, 0.065, 0.04, 0.09, 'y', 8);
          P.wallBall('x0', 'leaf', a, 1.84, 0.2, 0.11, 0.08, 0.11);
          P.wallBall('x0', 'leafLight', a + dir * 0.05, 1.8, 0.23, 0.07, 0.06, 0.07);
          for (let i = 0; i < 3; i++)
            P.wallBall('x0', 'leaf', a + dir * 0.09, 1.7 - i * 0.07, 0.2, 0.035, 0.04, 0.035);
        }
        break;
    }
  }
}

/** Where the hung lights go along a wall */
function lightSpots(f: ShellFacts, wall: Wall, spacing: number): number[] {
  const len = wall === 'x0' ? f.baseDepth : f.baseWidth;
  if (wall === 'x0') {
    const out = f.windows.filter((w) => w < len - 0.3);
    // between and beyond the windows, at the same spacing
    for (let z = 0.8; z < len - 0.6; z += spacing)
      if (f.windows.every((w) => Math.abs(w - z) > spacing * 0.7))
        out.push(Math.round(z * 100) / 100);
    return out.sort((a, b) => a - b);
  }
  return spots(len, f.door.x + 1.7, len - 0.7, spacing);
}

function arm(P: Parts, wall: Wall, a: number, mat: string): void {
  P.wallCyl(
    wall,
    mat,
    a,
    HANG_ARM_Y,
    (HANG_REACH - 0.17) / 2,
    0.011,
    0.011,
    HANG_REACH + 0.17,
    'd',
    6,
  );
}

export function lights(P: Parts, f: ShellFacts, S: ShellStyle): void {
  P.zone = 'hanging';
  for (const L of S.lights) {
    // strings of little bulbs and flags are the fine detail; a pendant or a strip of light is the
    // dressing
    P.tier = L.kind === 'string' || L.kind === 'bunting' ? 2 : 1;
    lightKind(P, f, L);
  }
}

function lightKind(P: Parts, f: ShellFacts, L: LightsStyle): void {
  const cord = L.cord ?? 'iron';
  switch (L.kind) {
    case 'pendant':
    case 'globe':
    case 'edison':
    case 'lantern':
      for (const wall of ['x0', 'z0'] as const)
        for (const a of lightSpots(f, wall, L.spacing ?? 3)) pendant(P, wall, a, L, cord);
      break;
    case 'linear':
      for (const wall of ['x0', 'z0'] as const) {
        const centres =
          wall === 'x0'
            ? f.windows.filter((w) => w < f.baseDepth - 0.3)
            : spots(f.baseWidth, f.door.x + 2.2, f.baseWidth - 1.2, 5);
        for (const a of centres) {
          const d = HANG_REACH - 0.06;
          P.wallBox(wall, 'bulb', a - 0.65, a + 0.65, 2.3, 2.345, d - 0.03, d + 0.03);
          P.wallBox(wall, cord, a - 0.67, a - 0.63, 2.3, 2.37, d - 0.035, d + 0.035);
          P.wallBox(wall, cord, a + 0.63, a + 0.67, 2.3, 2.37, d - 0.035, d + 0.035);
          for (const e of [a - 0.6, a + 0.6])
            P.wallCyl(wall, cord, e, 2.58, d, 0.004, 0.004, 0.46, 'y', 4);
          arm(P, wall, a - 0.6, cord);
          arm(P, wall, a + 0.6, cord);
          glowAt(P, wall, a, d, 1.1);
        }
      }
      break;
    case 'led':
      for (const wall of ['x0', 'z0'] as const) {
        const len = lengthOf(f, wall);
        P.wallBox(wall, 'iron', wall === 'x0' ? 0.05 : 0.0, len, 2.595, 2.625, 0, 0.03);
        P.wallBox(wall, 'bulb', wall === 'x0' ? 0.05 : 0.0, len, 2.6, 2.62, 0.03, 0.036);
      }
      break;
    case 'string':
      for (const wall of ['x0', 'z0'] as const)
        stringLights(P, wall, lengthOf(f, wall), L.spacing ?? 0.22);
      break;
    case 'bunting':
      for (const wall of ['x0', 'z0'] as const)
        bunting(P, wall, lengthOf(f, wall), L.spacing ?? 0.3);
      break;
    case 'pipe':
      for (const wall of ['x0', 'z0'] as const) {
        const len = lengthOf(f, wall);
        const from = wall === 'x0' ? 0.12 : 0.05;
        P.wallCyl(wall, 'copper', (from + len) / 2, 2.625, 0.034, 0.022, 0.022, len - from, 'a', 8);
        for (let a = from + 0.8; a < len; a += 1.1)
          P.wallBox(wall, 'iron', a - 0.018, a + 0.018, 2.595, 2.655, 0, 0.034);
      }
      break;
  }
}

function glowAt(P: Parts, wall: Wall, a: number, d: number, r: number): void {
  P.glow({
    x: wall === 'x0' ? d : a,
    z: wall === 'x0' ? a : d,
    rx: r * 1.25,
    rz: r * 1.25,
    strength: 0.9,
  });
}

function pendant(P: Parts, wall: Wall, a: number, L: LightsStyle, cord: string): void {
  const d = HANG_REACH - 0.06;
  arm(P, wall, a, cord);
  const shade = L.shade ?? 'trim';
  switch (L.kind) {
    case 'pendant': {
      P.wallCyl(wall, cord, a, 2.52, d, 0.004, 0.004, 0.55, 'y', 4);
      P.wallCyl(wall, shade, a, 2.31, d, 0.05, 0.2, 0.2, 'y', 14);
      // the rim glows (the camera looks down on the shade and never sees inside it)
      P.wallCyl(wall, 'bulb', a, 2.235, d, 0.2, 0.205, 0.04, 'y', 14);
      P.wallBall(wall, 'bulb', a, 2.2, d, 0.045, 0.045, 0.045);
      break;
    }
    case 'globe':
      P.wallCyl(wall, cord, a, 2.6, d, 0.004, 0.004, 0.4, 'y', 4);
      P.wallCyl(wall, 'brass', a, 2.42, d, 0.03, 0.05, 0.05, 'y', 8);
      P.wallBall(wall, 'glow:opal', a, 2.3, d, 0.15, 0.15, 0.15);
      break;
    case 'edison':
      P.wallCyl(wall, cord, a, 2.55, d, 0.004, 0.004, 0.5, 'y', 4);
      P.wallCyl(wall, cord, a, 2.3, d, 0.02, 0.02, 0.07, 'y', 6);
      P.wallBall(wall, 'bulb', a, 2.22, d, 0.055, 0.075, 0.055);
      break;
    case 'lantern':
      P.wallCyl(wall, 'cream', a, 2.58, d, 0.005, 0.005, 0.5, 'y', 4);
      P.wallCyl(wall, cord, a, 2.37, d, 0.1, 0.1, 0.025, 'y', 6);
      P.wallCyl(wall, 'glow:bloomGold', a, 2.25, d, 0.078, 0.078, 0.2, 'y', 6);
      P.wallCyl(wall, cord, a, 2.135, d, 0.07, 0.07, 0.025, 'y', 6);
      break;
    default:
      break;
  }
  glowAt(P, wall, a, d, 1.0);
}

/** A string of bulbs along a wall in swags under the top: a hair of wire and a bulb every `step` */
function stringLights(P: Parts, wall: Wall, len: number, step: number): void {
  const from = wall === 'x0' ? 0.15 : 0.1;
  const swag = 1.4;
  const n = Math.max(1, Math.round((len - from - 0.2) / swag));
  const seg = (len - from - 0.2) / n;
  let prev: [number, number] | null = null;
  for (let s = 0; s < n; s++) {
    const count = Math.max(4, Math.round(seg / step));
    for (let i = 0; i <= count; i++) {
      const u = i / count;
      const a = from + s * seg + u * seg;
      const y = 2.665 - 0.085 * 4 * u * (1 - u);
      if (prev) {
        const da = a - prev[0];
        const dy = y - prev[1];
        const l = Math.hypot(da, dy);
        const mid: [number, number] = [(a + prev[0]) / 2, (y + prev[1]) / 2];
        const ang = Math.atan2(dy, da);
        if (wall === 'z0')
          P.box(
            'dark',
            mid[0] - l / 2,
            mid[0] + l / 2,
            mid[1] - 0.003,
            mid[1] + 0.003,
            0.014,
            0.02,
            { rz: ang },
          );
        else
          P.box(
            'dark',
            0.014,
            0.02,
            mid[1] - 0.003,
            mid[1] + 0.003,
            mid[0] - l / 2,
            mid[0] + l / 2,
            { rx: -ang },
          );
      }
      prev = [a, y];
      if (i > 0 && i < count && i % 1 === 0)
        P.wallBall(wall, 'bulb', a, y - 0.025, 0.026, 0.016, 0.02, 0.016);
    }
    prev = null;
  }
}

function bunting(P: Parts, wall: Wall, len: number, step: number): void {
  const from = wall === 'x0' ? 0.2 : 0.15;
  const cols = ['curtain', 'cream', 'bloomGold', 'leafLight', 'bloom'];
  // the line, then a flag every `step`: a flat triangle, apex down, hung just under it
  P.wallBox(wall, 'trimLo', from, len - 0.15, 2.665, 2.675, 0.012, 0.016);
  let i = 0;
  for (let a = from + 0.1; a < len - 0.25; a += step) {
    P.wallCyl(wall, cols[i % cols.length]!, a, 2.605, 0.02, 0.075, 0.075, 0.01, 'd', 3, Math.PI);
    i++;
  }
}

export function freeSpan(
  f: ShellFacts,
  wall: Wall,
  y0: number,
  y1: number,
  min: number,
  from = 0.4,
  to?: number,
  options: { first?: boolean; low?: boolean } = {},
): [number, number] | null {
  const len = lengthOf(f, wall);
  const hi = Math.min(to ?? len - 0.4, len - 0.4);
  const boxes = [
    ...[...f.reserved[wall]]
      .filter((b) => b.y1 > y0 && b.y0 < y1)
      .map((b) => [b.from, b.to] as const),
    // a low piece is not hidden behind the floor pieces that stand against the wall
    ...(options.low && wall === 'z0' ? f.against.map((b) => [b.from, b.to] as const) : []),
  ].sort((a, b) => a[0] - b[0]);
  let best: [number, number] | null = null;
  let at = from;
  const take = (a: number, b: number): void => {
    if (b - a >= min && (!best || (!options.first && b - a > best[1] - best[0]))) best = [a, b];
  };
  for (const [a, b] of boxes) {
    if (a > at) take(at, Math.min(a, hi));
    at = Math.max(at, b);
    if (at >= hi) break;
  }
  if (at < hi) take(at, hi);
  return best;
}

export function wallPieces(P: Parts, f: ShellFacts, S: ShellStyle): void {
  P.zone = 'relief';
  P.tier = 1;
  if (S.menu && f.counter !== null) {
    // over the espresso bar, above the corkboard (which tops out at 2.0 m): the cafe's chalkboard
    // menu
    const clear = f.reserved.z0.every(
      (b) =>
        b.y1 <= 2.06 || b.y0 >= 2.6 || b.to <= f.counter! - 0.65 || b.from >= f.counter! + 0.65,
    );
    if (clear) P.sign('menu', 'z0', f.counter, 2.31, 1.1, 0.5);
  }
  if (S.ladder) {
    P.wallBox('z0', 'brass', 0.5, f.width - 0.3, 2.53, 2.55, 0, 0.022);
    const span = freeSpan(f, 'z0', PANEL_TOP, 2.55, 0.82, 2.3, f.width - 0.6, { first: true });
    if (span) {
      const c = (span[0] + span[1]) / 2;
      P.wallBox('z0', 'wood', c - 0.26, c - 0.22, 0.96, 2.52, 0, 0.03);
      P.wallBox('z0', 'wood', c + 0.22, c + 0.26, 0.96, 2.52, 0, 0.03);
      for (let y = 1.1; y < 2.5; y += 0.3)
        P.wallBox('z0', 'wood', c - 0.22, c + 0.22, y, y + 0.03, 0, 0.026);
      P.wallBox('z0', 'brass', c - 0.28, c - 0.2, 2.5, 2.56, 0, 0.034);
      P.wallBox('z0', 'brass', c + 0.2, c + 0.28, 2.5, 2.56, 0, 0.034);
    }
  }
  if (S.catDoor) {
    const span = freeSpan(f, 'z0', 0.08, 0.6, 0.6, 3.2, f.width - 1.0, { first: true, low: true });
    if (span) {
      const c = span[0] + 0.5 * Math.min(1.4, span[1] - span[0]);
      P.zone = 'panel';
      // a little arched door in the panelling, a warm light behind it, and paw prints leading to it
      P.wallBox('z0', 'wood', c - 0.15, c + 0.15, 0.1, 0.34, 0.05, 0.07);
      P.wallCyl('z0', 'wood', c, 0.34, 0.05, 0.15, 0.15, 0.02, 'd', 16);
      P.wallBox('z0', 'dark', c - 0.115, c + 0.115, 0.115, 0.34, 0.07, 0.075);
      P.wallCyl('z0', 'dark', c, 0.34, 0.07, 0.115, 0.115, 0.005, 'd', 16);
      P.wallBox('z0', 'bulb', c - 0.1, c + 0.1, 0.115, 0.135, 0.075, 0.08);
      P.zone = 'floor';
      for (let i = 0; i < 3; i++) {
        const x = c - 0.55 + i * 0.3 + (i % 2) * 0.04;
        const z = 0.6 + (i % 2) * 0.12;
        P.wallCyl('z0', 'pawDark', x, 0.004, z, 0.03, 0.03, 0.004, 'y', 10);
        for (const k of [-1.5, -0.5, 0.5, 1.5])
          P.wallCyl(
            'z0',
            'pawDark',
            x + k * 0.026,
            0.004,
            z + 0.04 + Math.abs(k) * -0.008,
            0.013,
            0.013,
            0.004,
            'y',
            8,
          );
      }
    }
  }
}

export function floorBorder(P: Parts, f: ShellFacts, S: ShellStyle): void {
  const B = S.floorBorder;
  if (!B) return;
  P.zone = 'floor';
  P.tier = 1;
  const y0 = 0.002;
  const y1 = 0.007;
  // along the z = 0 wall, then the x = 0 wall from where that one ends
  P.box(B.m, 0, f.width, y0, y1, B.inset, B.inset + B.w);
  P.box(B.m, B.inset, B.inset + B.w, y0, y1, B.inset + B.w, f.depth);
  // the other two sides of a border drawn away from the walls
  if (B.inset > 0) {
    P.box(B.m, B.inset, f.width - B.inset, y0, y1, f.depth - B.inset - B.w, f.depth - B.inset);
    P.box(
      B.m,
      f.width - B.inset - B.w,
      f.width - B.inset,
      y0,
      y1,
      B.inset + B.w,
      f.depth - B.inset - B.w,
    );
  }
}

export function buildShell(P: Parts, f: ShellFacts, S: ShellStyle): void {
  trim(P, f, S);
  cap(P, f, S);
  P.tier = 0;
  above(P, f, S);
  P.tier = 0;
  windows(P, f, S);
  P.tier = 0;
  lights(P, f, S);
  P.tier = 0;
  wallPieces(P, f, S);
  P.tier = 0;
  floorBorder(P, f, S);
  P.tier = 0;
}
