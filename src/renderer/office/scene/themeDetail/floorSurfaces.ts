// The floors of the room themes, drawn pixel by pixel (pixels.ts)

import {
  cell2,
  ellipse,
  fbm2,
  fieldAt,
  hash2,
  line,
  makeField,
  makePixels,
  mixRgb,
  noise2,
  rect,
  rgb,
  scaleRgb,
  seeded,
  shadeRgb,
  type Pixels,
  type RGB,
} from './pixels';
import { hashText } from '../paintKit';

export type FloorKind = 'planks' | 'tiles' | 'concrete' | 'carpet' | 'marble' | 'flagstone';

export interface FloorSpec {
  kind: FloorKind;
  color: string;
  accent: string;
  metres: number;
  size?: number;
  // ---- boards
  /** Boards across one tile */
  rows?: number;
  grain?: number;
  // Nail heads at the board ends.
  nails?: boolean;
  splatter?: readonly string[];
  // ---- tiles
  tile?: number;
  check?: boolean;
  // Grout colour.
  grout?: string;
  bond?: boolean;
  speckle?: number;
  // ---- concrete
  cloud?: number;
  // ---- carpet
  diamond?: boolean;
  loops?: boolean;
  // ---- marble
  slab?: number;
  inlay?: string;
  // ---- flagstone
  stones?: number;
  moss?: string;
}

export const FLOOR_SIZE = 512;

// Draw one tile of a floor.
export function paintFloor(spec: FloorSpec, seedText: string): Pixels {
  const seed = hashText(`${seedText}|${spec.kind}|${spec.color}|${spec.accent}`) & 0x7fffffff;
  const rand = seeded(seed);
  switch (spec.kind) {
    case 'planks':
      return planks(spec, rand, seed);
    case 'tiles':
      return tiles(spec, rand, seed);
    case 'concrete':
      return concrete(spec, rand, seed);
    case 'carpet':
      return carpet(spec, rand, seed);
    case 'marble':
      return marble(spec, rand, seed);
    case 'flagstone':
      return flagstone(spec, rand, seed);
  }
}

function planks(spec: FloorSpec, rand: () => number, seed: number): Pixels {
  const S = spec.size ?? FLOOR_SIZE;
  const rows = spec.rows ?? 8;
  const board = S / rows;
  const pxm = S / spec.metres;
  const grain = spec.grain ?? 0.7;
  const baseC = rgb(spec.color);
  const accC = rgb(spec.accent);
  const p = makePixels(S, S, scaleRgb(baseC, 0.5));
  for (let row = 0; row < rows; row++) {
    const y0 = Math.round(row * board);
    const y1 = Math.round((row + 1) * board);
    // the joints of this row
    const lens: number[] = [];
    let total = 0;
    while (total < S * 0.98) {
      const len = (0.85 + rand() * 0.75) * pxm;
      lens.push(len);
      total += len;
    }
    const scale = S / total;
    let x = -((row * 0.37 + rand() * 0.6) % 1) * S * 0.5;
    for (let b = 0; b < lens.length; b++) {
      const len = lens[b]! * scale;
      const x0 = x;
      const x1 = x + len;
      x = x1;
      const pick = mixRgb(baseC, accC, rand());
      const tone = 1 + (rand() - 0.5) * 0.15;
      const warm = (rand() - 0.5) * 0.7;
      const colour: RGB = [
        pick[0] * tone + warm * 7,
        pick[1] * tone + warm * 2,
        pick[2] * tone - warm * 5,
      ];
      const ps = (row * 31 + b * 7 + seed) & 0xffff;
      const seam = shadeRgb(baseC, -0.62);
      for (let py = y0; py < y1; py++) {
        const v = (py - y0) / (y1 - y0);
        for (let px = Math.floor(x0); px < Math.ceil(x1); px++) {
          const u = px - x0;
          // rings run along the board and wander with the noise
          const warp = fbm2(u / (pxm * 0.9), v * 1.8 + ps * 0.13, ps, 2);
          const ring = 0.5 + 0.5 * Math.sin((v * 5.2 + warp * 4.2) * Math.PI * 2);
          const fibre = noise2(u * 0.07, py * 1.1, ps + 5);
          const k = 1 + (ring - 0.5) * 0.14 * grain + (fibre - 0.5) * 0.1 * grain;
          // the board's long edges: a dark seam and a lit lip
          const e = Math.min(py - y0, y1 - 1 - py);
          let c: RGB = [colour[0] * k, colour[1] * k, colour[2] * k];
          if (py - y0 < 1.2) c = mixRgb(c, seam, 0.6);
          else if (y1 - 1 - py < 1.2) c = mixRgb(c, shadeRgb(c, 0.22), 0.7);
          else if (e < 2.4) c = shadeRgb(c, py - y0 < 2.4 ? 0.07 : -0.05);
          // the end joint
          const eu = Math.min(px - x0, x1 - 1 - px);
          if (eu < 1.1) c = mixRgb(c, seam, 0.55);
          else if (eu < 2.2) c = shadeRgb(c, -0.05);
          const xi = ((px % S) + S) % S;
          const i = (py * S + xi) * 4;
          p.data[i] = c[0];
          p.data[i + 1] = c[1];
          p.data[i + 2] = c[2];
        }
      }
      // a knot now and then, and nails at the ends
      if (rand() < 0.1) {
        const kx = x0 + (0.2 + rand() * 0.6) * len;
        const ky = y0 + (0.3 + rand() * 0.4) * (y1 - y0);
        const r = (y1 - y0) * (0.1 + rand() * 0.07);
        const dark = shadeRgb(colour, -0.5);
        ellipse(p, kx, ky, r * 2.6, r * 1.3, 0, dark, 0.08);
        ellipse(p, kx, ky, r * 1.8, r * 0.95, 0, dark, 0.14);
        ellipse(p, kx, ky, r, r * 0.55, 0, dark, 0.45);
      }
      if (spec.nails) {
        const nail = shadeRgb(baseC, -0.55);
        for (const nx of [x0 + 5, x1 - 5]) {
          ellipse(p, nx, (y0 + y1) / 2, 1.1, 1.1, 0, nail, 0.7, 0.7);
          ellipse(p, nx - 0.3, (y0 + y1) / 2 - 0.3, 0.5, 0.5, 0, [255, 245, 220], 0.25, 0.5);
        }
      }
    }
  }
  if (spec.splatter && spec.splatter.length > 0) {
    // an artist's floor: a few dabs and drips, sparse so the tile never looks like a pattern
    for (let i = 0; i < 9; i++) {
      const c = rgb(spec.splatter[Math.floor(rand() * spec.splatter.length)] ?? '#C9604A');
      const x = rand() * S;
      const y = rand() * S;
      const r = 2.5 + rand() * 6;
      ellipse(p, x, y, r * (1 + rand() * 0.5), r, rand() * 3, c, 0.55, 1.2);
      ellipse(p, x - r * 0.3, y - r * 0.3, r * 0.4, r * 0.3, 0, shadeRgb(c, 0.4), 0.35, 1);
      for (let d = 0; d < 6; d++) {
        const a = rand() * 6.283;
        const dist = r * (1.4 + rand() * 3.6);
        ellipse(
          p,
          x + Math.cos(a) * dist,
          y + Math.sin(a) * dist,
          0.6 + rand() * 1.4,
          0.6 + rand() * 1.1,
          0,
          c,
          0.5,
          0.8,
        );
      }
      if (rand() < 0.4) line(p, x, y, x + (rand() - 0.5) * 6, y + 6 + rand() * 14, 1.1, c, 0.35);
    }
  }
  return p;
}

function tiles(spec: FloorSpec, rand: () => number, seed: number): Pixels {
  const S = spec.size ?? FLOOR_SIZE;
  const n = Math.max(2, Math.round(spec.metres / (spec.tile ?? 0.6)));
  const tp = S / n;
  const groutPx = Math.max(1.4, tp * 0.035);
  const baseC = rgb(spec.color);
  const accC = rgb(spec.accent);
  const groutC = rgb(spec.grout ?? spec.accent);
  const speck = spec.speckle ?? 0.35;
  const p = makePixels(S, S, groutC);
  const tone: number[] = [];
  const tint: number[] = [];
  for (let i = 0; i < n * n; i++) {
    tone.push((rand() - 0.5) * (spec.check ? 0.05 : 0.07));
    tint.push(rand());
  }
  for (let y = 0; y < S; y++) {
    const row = Math.floor(y / tp);
    const shift = spec.bond && row % 2 === 1 ? tp / 2 : 0;
    for (let x = 0; x < S; x++) {
      const xs = x + shift;
      const col = Math.floor(xs / tp) % n;
      const u = xs % tp;
      const v = y % tp;
      const de = Math.min(u, v, tp - u, tp - v);
      const i = (y * S + x) * 4;
      const wob = noise2(x * 0.09, y * 0.09, seed + 3, 0, 0);
      let c: RGB;
      if (de < groutPx) {
        // the grout: a shade apart, a little dirtier toward the middle of the joint
        const g = 1 + (hash2(x, y, seed + 9) - 0.5) * 0.06 - (wob - 0.5) * 0.05;
        c = scaleRgb(groutC, g);
      } else {
        const id = row * n + col;
        const base = spec.check
          ? (row + col) % 2 === 0
            ? baseC
            : accC
          : mixRgb(baseC, accC, tint[id]! * 0.35);
        let k = 1 + tone[id]! + (noise2((x / S) * 9, (y / S) * 9, seed + 1, 9, 9) - 0.5) * 0.06;
        // fine speckle (a stone or a fired clay tile)
        const h = hash2(x, y, seed + 21);
        if (h < 0.03 * speck) k *= 0.9;
        else if (h > 1 - 0.03 * speck) k *= 1.07;
        // a rounded edge: lit on the top and left, shaded on the bottom and right
        let lit = 0;
        if (Math.min(u, v) - groutPx < 1.6) lit = 0.07;
        if (Math.min(tp - u, tp - v) - groutPx < 1.6) lit = -0.07;
        c = scaleRgb(base, k + lit);
      }
      p.data[i] = c[0];
      p.data[i + 1] = c[1];
      p.data[i + 2] = c[2];
    }
  }
  // a hint of wear: a few scuffs, lighter, along the traffic of the room
  for (let i = 0; i < 26; i++) {
    const x = rand() * S;
    const y = rand() * S;
    ellipse(
      p,
      x,
      y,
      6 + rand() * 12,
      1.4 + rand() * 2.2,
      rand() * 3.14,
      [255, 250, 240],
      0.06 + rand() * 0.05,
      3,
    );
  }
  return p;
}

function concrete(spec: FloorSpec, rand: () => number, seed: number): Pixels {
  const S = spec.size ?? FLOOR_SIZE;
  const baseC = rgb(spec.color);
  const jointC = rgb(spec.accent);
  const cloud = spec.cloud ?? 0.7;
  const p = makePixels(S, S, baseC);
  const half = S / 2;
  const bigF = makeField(128, (u, v) => fbm2(u * 3, v * 3, seed, 4, 3, 3));
  const midF = makeField(224, (u, v) => fbm2(u * 14, v * 14, seed + 11, 3, 14, 14));
  // trowel passes: soft, long streaks
  const t2F = makeField(128, (u, v) => noise2(u * 4, v * 22, seed + 41, 4, 22));
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const fx = x / S;
      const fy = y / S;
      const big = fieldAt(bigF, fx, fy);
      const mid = fieldAt(midF, fx, fy);
      const t2 = fieldAt(t2F, fx, fy);
      const g = hash2(x, y, seed + 5);
      let k =
        1 + (big - 0.5) * 0.2 * cloud + (mid - 0.5) * 0.08 + (t2 - 0.5) * 0.035 + (g - 0.5) * 0.03;
      if (g < 0.006)
        k *= 0.82; // pores
      else if (g > 0.992) k *= 1.1;
      // a polished floor catches a soft sheen across the large noise
      k += Math.max(0, big - 0.58) * 0.14;
      let c: RGB = [baseC[0] * k, baseC[1] * k, baseC[2] * k];
      // saw-cut joints: at the tile edge and across the middle, a soft dark line with a lit lip
      const jx = Math.min(Math.abs(x - half), x, S - 1 - x);
      const jy = Math.min(Math.abs(y - half), y, S - 1 - y);
      const j = Math.min(jx, jy);
      if (j < 0.9) c = mixRgb(c, jointC, 0.75);
      else if (j < 1.9) c = mixRgb(c, jointC, 0.28);
      const i = (y * S + x) * 4;
      p.data[i] = c[0];
      p.data[i + 1] = c[1];
      p.data[i + 2] = c[2];
    }
  // an old patch or two where the slab was cut and filled
  for (let i = 0; i < 3; i++) {
    const x = rand() * S;
    const y = rand() * S;
    ellipse(
      p,
      x,
      y,
      30 + rand() * 40,
      14 + rand() * 20,
      rand() * 3,
      shadeRgb(baseC, -0.14),
      0.07,
      14,
    );
  }
  return p;
}

function carpet(spec: FloorSpec, rand: () => number, seed: number): Pixels {
  const S = spec.size ?? 256;
  const baseC = rgb(spec.color);
  const accC = rgb(spec.accent);
  const p = makePixels(S, S, baseC);
  const lattice = Math.max(2, Math.round(spec.metres / 0.35));
  const patchF = makeField(64, (u, v) => fbm2(u * 6, v * 6, seed + 6, 3, 6, 6));
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const fx = x / S;
      const fy = y / S;
      const g = hash2(x, y, seed + 2);
      const tuft = noise2(fx * 64, fy * 64, seed + 4, 64, 64);
      const patch = fieldAt(patchF, fx, fy);
      let k: number;
      let base: RGB = baseC;
      if (spec.loops) {
        // berber: dense little loops, each lit on its upper side, a few flecks of the second colour
        const c = cell2(fx * 54, fy * 54, seed + 8, 54, 54, 0.9);
        const ring = 1 - Math.abs(c.d1 - 0.3) * 2.2;
        k = 0.92 + Math.max(0, ring) * 0.13 + (g - 0.5) * 0.04 + (patch - 0.5) * 0.05;
        if (c.id > 0.93) base = mixRgb(baseC, accC, 0.45);
      } else {
        k = 1 + (g - 0.5) * 0.12 + (tuft - 0.5) * 0.1 + (patch - 0.5) * 0.07;
        // the pile lies a little one way: a faint streaking along x
        k += (noise2(fx * 26, fy * 140, seed + 12, 26, 140) - 0.5) * 0.035;
      }
      let c: RGB = [base[0] * k, base[1] * k, base[2] * k];
      if (spec.diamond) {
        // a faint lattice of diamonds, drawn as the distance to the nearest diagonal
        const d = S / lattice;
        const a = Math.abs(((x + y) % d) - d / 2);
        const b = Math.abs(((((x - y) % d) + d) % d) - d / 2);
        const m = Math.min(a, b);
        if (m < d * 0.5 - d * 0.47) c = mixRgb(c, accC, 0.24);
        else if (m < d * 0.5 - d * 0.44) c = mixRgb(c, accC, 0.09);
      }
      const i = (y * S + x) * 4;
      p.data[i] = c[0];
      p.data[i + 1] = c[1];
      p.data[i + 2] = c[2];
    }
  void rand;
  return p;
}

/** A thin line where `s` is a whole number: (1 - |sin(s pi)|) to a power */
function thin(s: number, power: number): number {
  const a = 1 - Math.abs(Math.sin(s * Math.PI));
  return a < 0.5 ? 0 : Math.pow(a, power);
}

function marble(spec: FloorSpec, rand: () => number, seed: number): Pixels {
  const S = spec.size ?? FLOOR_SIZE;
  const slabM = spec.slab ?? spec.metres / 2;
  const n = Math.max(1, Math.round(spec.metres / slabM));
  const sp = S / n;
  const baseC = rgb(spec.color);
  const veinC = rgb(spec.accent);
  const brass = spec.inlay ? rgb(spec.inlay) : null;
  const p = makePixels(S, S, baseC);
  for (let sy = 0; sy < n; sy++)
    for (let sx = 0; sx < n; sx++) {
      const ss = seed + (sy * 7 + sx) * 101;
      const ox = rand() * 40;
      const oy = rand() * 40;
      const flip = rand() < 0.5;
      // the veins' wander and the cloud in the stone, sampled on a grid over the slab
      const turbF = makeField(128, (u, v) => fbm2(u * 3.1 + ox, v * 3.1 + oy, ss, 4));
      const warpF = makeField(128, (u, v) => fbm2(u * 5 + oy, v * 5 + ox, ss + 9, 3));
      const cloudF = makeField(64, (u, v) => fbm2(u * 2.2 + ox, v * 2.2, ss + 5, 3));
      const x0 = Math.round(sx * sp);
      const x1 = Math.round((sx + 1) * sp);
      const y0 = Math.round(sy * sp);
      const y1 = Math.round((sy + 1) * sp);
      const tone = 1 + (rand() - 0.5) * 0.045;
      // each slab is cut from a different part of the block
      const ang = 0.3 + rand() * 0.95;
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      for (let y = y0; y < y1; y++)
        for (let x = x0; x < x1; x++) {
          let u = (x - x0) / sp;
          let v = (y - y0) / sp;
          if (flip) [u, v] = [v, u];
          const turb = fieldAt(turbF, u, v);
          const t = u * ca + v * sa;
          const s1 = t * 2.7 + (turb - 0.5) * 2.5;
          const s2 = t * 5.6 + (fieldAt(warpF, u, v) - 0.5) * 2.2;
          const s3 = (u * sa - v * ca) * 3.6 + (turb - 0.5) * 2.2;
          const vein = thin(s1, 20) * 0.8 + thin(s2, 30) * 0.5 + thin(s3, 36) * 0.34;
          const cloudy = fieldAt(cloudF, u, v);
          // a polished slab: brighter in the middle, a hint darker at the rim
          const cx = (x - x0) / sp - 0.5;
          const cy = (y - y0) / sp - 0.5;
          const gloss = 1.035 - (cx * cx + cy * cy) * 0.16;
          const k = tone * gloss * (1 + (cloudy - 0.5) * 0.07);
          const mixV = Math.min(0.9, vein);
          const col: RGB = [
            (baseC[0] + (veinC[0] - baseC[0]) * mixV) * k,
            (baseC[1] + (veinC[1] - baseC[1]) * mixV) * k,
            (baseC[2] + (veinC[2] - baseC[2]) * mixV) * k,
          ];
          const i = (y * S + x) * 4;
          p.data[i] = col[0];
          p.data[i + 1] = col[1];
          p.data[i + 2] = col[2];
        }
      // the seam between slabs (a hair of dark, and a lit chamfer inside it)
      rect(p, x0, y0, x1, y0 + 1.1, veinC, 0.55);
      rect(p, x0, y0, x0 + 1.1, y1, veinC, 0.55);
      rect(p, x0, y0 + 1.1, x1, y0 + 2.4, [255, 255, 255], 0.12);
      rect(p, x0 + 1.1, y0, x0 + 2.4, y1, [255, 255, 255], 0.12);
    }
  if (brass) {
    // brass inlay in the seams, with a small diamond where four slabs meet
    const hi = shadeRgb(brass, 0.45);
    const lo = shadeRgb(brass, -0.35);
    for (let k = 0; k < n; k++) {
      const at = k * sp;
      rect(p, 0, at - 1.25, S, at + 1.25, lo, 1);
      rect(p, 0, at - 0.8, S, at + 0.8, brass, 1);
      rect(p, 0, at - 0.8, S, at - 0.3, hi, 0.8);
      rect(p, at - 1.25, 0, at + 1.25, S, lo, 1);
      rect(p, at - 0.8, 0, at + 0.8, S, brass, 1);
      rect(p, at - 0.8, 0, at - 0.3, S, hi, 0.8);
    }
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const cx = i * sp;
        const cy = j * sp;
        for (let d = -7; d <= 7; d++) {
          const w = 7 - Math.abs(d);
          rect(p, cx - w, cy + d, cx + w, cy + d + 1, brass, 1);
        }
        for (let d = -4; d <= 4; d++) {
          const w = 4 - Math.abs(d);
          rect(p, cx - w, cy + d, cx + w, cy + d + 1, hi, 0.75);
        }
      }
  }
  return p;
}

function cuts(rand: () => number, n: number, S: number, spread = 0.6): number[] {
  const parts: number[] = [];
  let total = 0;
  for (let i = 0; i < n; i++) {
    const v = 1 - spread / 2 + rand() * spread;
    parts.push(v);
    total += v;
  }
  const out = [0];
  let at = 0;
  for (const v of parts) {
    at += (v / total) * S;
    out.push(at);
  }
  out[out.length - 1] = S;
  return out;
}

const upperBound = (arr: readonly number[], v: number): number => {
  let i = 0;
  while (i < arr.length - 2 && v >= arr[i + 1]!) i++;
  return i;
};

// Hand-cut flagstones laid in rows (random ashlar)
function flagstone(spec: FloorSpec, rand: () => number, seed: number): Pixels {
  const S = spec.size ?? FLOOR_SIZE;
  const N = spec.stones ?? 4;
  const baseC = rgb(spec.color);
  const mortarC = rgb(spec.accent);
  const mossC = spec.moss ? rgb(spec.moss) : null;
  const p = makePixels(S, S, mortarC);
  const px = S / spec.metres;
  const rowCuts = cuts(rand, N + 1, S, 0.7);
  const stoneCuts: number[][] = [];
  const shifts: number[] = [];
  for (let r = 0; r < rowCuts.length - 1; r++) {
    stoneCuts.push(cuts(rand, 2 + Math.floor(rand() * 2) + (N > 3 ? 1 : 0), S, 0.85));
    shifts.push(rand() * S);
  }
  const joint = px * 0.02;
  const round = px * 0.07;
  const warpX = makeField(128, (u, v) => fbm2(u * 6, v * 6, seed + 1, 3, 6, 6));
  const warpY = makeField(128, (u, v) => fbm2(u * 6, v * 6, seed + 2, 3, 6, 6));
  const mottF = makeField(128, (u, v) => fbm2(u * 7, v * 7, seed + 3, 3, 7, 7));
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      // the edges wander: the lookup is done on a slightly warped position
      const wx = x + (fieldAt(warpX, x / S, y / S) - 0.5) * S * 0.04;
      const wy = y + (fieldAt(warpY, x / S, y / S) - 0.5) * S * 0.04;
      const yy = ((wy % S) + S) % S;
      const r = upperBound(rowCuts, yy);
      const cs = stoneCuts[r]!;
      const xx = (((wx - shifts[r]!) % S) + S) % S;
      const s = upperBound(cs, xx);
      const ex = Math.min(xx - cs[s]!, cs[s + 1]! - xx);
      const ey = Math.min(yy - rowCuts[r]!, rowCuts[r + 1]! - yy);
      let edge = Math.min(ex, ey);
      if (ex < round && ey < round) edge = round - Math.hypot(round - ex, round - ey); // rounded corners
      const id = hash2(r, s, seed + 5);
      const mott = fieldAt(mottF, x / S, y / S);
      const g = hash2(x, y, seed + 6);
      let col: RGB;
      if (edge < joint) {
        // the joint: a darker, sandy mortar, a little green where moss gets in
        let m: RGB = scaleRgb(mortarC, 0.92 + (g - 0.5) * 0.1);
        if (mossC) m = mixRgb(m, mossC, Math.max(0, mott - 0.46) * 1.3);
        col = m;
      } else {
        const tone = 1 + (id - 0.5) * 0.12 + (mott - 0.5) * 0.09 + (g - 0.5) * 0.03;
        const shade = Math.min(1, (edge - joint) / (px * 0.05));
        const k = tone * (0.9 + 0.1 * shade);
        const lean = (id - 0.5) * 6; // each stone leans a little warm or cool
        col = [baseC[0] * k + lean, baseC[1] * k + lean * 0.3, baseC[2] * k - lean];
        if (g < 0.012) col = scaleRgb(col, 0.88);
        if (mossC && edge < px * 0.05 && mott > 0.66) col = mixRgb(col, mossC, 0.12);
      }
      const i = (y * S + x) * 4;
      p.data[i] = col[0];
      p.data[i + 1] = col[1];
      p.data[i + 2] = col[2];
    }
  return p;
}
