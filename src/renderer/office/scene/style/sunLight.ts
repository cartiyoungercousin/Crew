// The geometry and the numbers of the light that comes in through the windows.

export type KeyOffset = readonly [number, number, number];
export type Vec3 = readonly [number, number, number];

export interface WindowRect {
  z0: number;
  z1: number;
  y0: number;
  y1: number;
}

// The sun may never be nearer the horizon than this (a ray would land at infinity).
const MIN_SUN_HEIGHT = 0.5;

export function sunShift(key: KeyOffset): { sx: number; sz: number } {
  const dy = Math.max(MIN_SUN_HEIGHT, key[1]);
  return { sx: -key[0] / dy, sz: -key[2] / dy };
}

export function floorPoint(key: KeyOffset, z: number, h: number): { x: number; z: number } {
  const { sx, sz } = sunShift(key);
  return { x: sx * h, z: z + sz * h };
}

export function patchCorners(key: KeyOffset, win: WindowRect): [number, number][] {
  const near0 = floorPoint(key, win.z0, win.y0);
  const near1 = floorPoint(key, win.z1, win.y0);
  const far1 = floorPoint(key, win.z1, win.y1);
  const far0 = floorPoint(key, win.z0, win.y1);
  return [
    [near0.x, near0.z],
    [near1.x, near1.z],
    [far1.x, far1.z],
    [far0.x, far0.z],
  ];
}

// How long (in x) and how wide (in z) the patch is: the size the tests and the mote volume care
// about.
export function patchExtent(
  key: KeyOffset,
  win: WindowRect,
): { x0: number; x1: number; depth: number } {
  const c = patchCorners(key, win);
  const xs = c.map((p) => p[0]);
  return { x0: Math.min(...xs), x1: Math.max(...xs), depth: Math.max(...xs) - Math.min(...xs) };
}

export function beamPoint(key: KeyOffset, win: WindowRect, a: number, b: number, s: number): Vec3 {
  const z = win.z0 + (win.z1 - win.z0) * a;
  const h = win.y0 + (win.y1 - win.y0) * b;
  const { sx, sz } = sunShift(key);
  return [sx * h * s, h * (1 - s), z + sz * h * s];
}

export interface BeamFace {
  corners: Vec3[];
  uv: [number, number][];
}

export function beamFaces(key: KeyOffset, win: WindowRect): BeamFace[] {
  const p = (a: number, b: number, s: number): Vec3 => beamPoint(key, win, a, b, s);
  const uv: [number, number][] = [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ];
  return [
    // the sill face and the lintel face: u across the window
    { corners: [p(0, 0, 0), p(1, 0, 0), p(1, 0, 1), p(0, 0, 1)], uv },
    { corners: [p(0, 1, 0), p(1, 1, 0), p(1, 1, 1), p(0, 1, 1)], uv },
    // the two sides: u up the window
    { corners: [p(0, 0, 0), p(0, 1, 0), p(0, 1, 1), p(0, 0, 1)], uv },
    { corners: [p(1, 0, 0), p(1, 1, 0), p(1, 1, 1), p(1, 0, 1)], uv },
  ];
}

const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));
export function smoothstep(a: number, b: number, x: number): number {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
}

export function patchIntensity(u: number, v: number): number {
  const soft = 0.035 + 0.075 * v;
  const edge =
    smoothstep(0, soft, u) *
    smoothstep(0, soft, 1 - u) *
    smoothstep(0, soft * 0.8, v) *
    smoothstep(0, soft * 1.6, 1 - v);
  const bar = 0.022 + 0.02 * v;
  const barSoft = 0.02 + 0.05 * v;
  const vertical = smoothstep(bar, bar + barSoft, Math.abs(u - 0.5));
  const horizontal = smoothstep(bar, bar + barSoft, Math.abs(v - 0.5));
  const panes = 1 - 0.8 * (1 - Math.min(vertical, horizontal));
  const thin = 1 - 0.28 * v;
  return clamp01(edge * panes * thin);
}

export function beamIntensity(u: number, v: number): number {
  const across = smoothstep(0, 0.35, u) * smoothstep(0, 0.35, 1 - u);
  const along = Math.pow(1 - clamp01(v), 1.3) * smoothstep(0.02, 0.42, v) * 1.6;
  return clamp01(across * along);
}

export const MOTE_COUNT = 14;

// A deterministic 0..1 value for (index, salt): a small integer hash, so the motes need no stored
// random state.
export function hash01(i: number, salt: number): number {
  let h = (Math.imul(i + 1, 0x9e3779b1) ^ Math.imul(salt + 1, 0x85ebca6b)) >>> 0;
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d) >>> 0;
  h ^= h >>> 12;
  h = Math.imul(h, 0x297a2d39) >>> 0;
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

export interface MoteState {
  a: number;
  b: number;
  s: number;
  alpha: number;
}

export function moteState(i: number, count: number, t: number, share: number, seed = 0): MoteState {
  const h = i + seed * 37;
  const speed = 1 / (40 + 50 * hash01(h, 1));
  const s = (hash01(h, 2) + t * speed) % 1;
  const phase = hash01(h, 3) * Math.PI * 2;
  const a = clamp01(0.08 + 0.84 * hash01(h, 4) + 0.04 * Math.sin(t * 0.37 + phase));
  const b = clamp01(0.08 + 0.84 * hash01(h, 5) + 0.05 * Math.sin(t * 0.29 + phase * 1.7));
  const life = Math.pow(Math.sin(Math.PI * s), 1.3);
  const twinkle = 0.65 + 0.35 * Math.sin(t * (0.9 + 0.7 * hash01(h, 6)) + phase);
  const shown = clamp01(share * count - i);
  return { a, b, s, alpha: life * twinkle * shown };
}
