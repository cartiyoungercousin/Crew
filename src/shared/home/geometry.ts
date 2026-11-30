// Floor-plan geometry shared by the home schemas (Crew Home, H0).

export interface Vec2 {
  x: number;
  z: number;
}

export interface Rect {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export const GRID = 0.25;
/** Rotations in build mode are multiples of this many degrees (R = 90, Shift+R = 15) */
export const ROTATION_STEP_DEG = 15;
export const DOOR_CLEARANCE = 0.9;
export const MIN_DOOR_WIDTH = 0.9;
export const WALL_THICKNESS = 0.15;

const EPS = 1e-6;

export function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

export function onGrid(v: number, step = GRID): boolean {
  return Math.abs(v / step - Math.round(v / step)) < 1e-6;
}

export function snap(v: number, step = GRID): number {
  return Math.round(v / step) * step;
}

export function rectWidth(r: Rect): number {
  return r.maxX - r.minX;
}

export function rectDepth(r: Rect): number {
  return r.maxZ - r.minZ;
}

export function rectArea(r: Rect): number {
  return rectWidth(r) * rectDepth(r);
}

export function isValidRect(r: Rect): boolean {
  return (
    isFiniteNumber(r.minX) &&
    isFiniteNumber(r.maxX) &&
    isFiniteNumber(r.minZ) &&
    isFiniteNumber(r.maxZ) &&
    r.maxX > r.minX &&
    r.maxZ > r.minZ
  );
}

/** true when the interiors of two rectangles intersect (touching edges do not count) */
export function rectsOverlap(a: Rect, b: Rect, eps = 1e-9): boolean {
  return (
    a.minX < b.maxX - eps && a.maxX > b.minX + eps && a.minZ < b.maxZ - eps && a.maxZ > b.minZ + eps
  );
}

export function rectContains(outer: Rect, inner: Rect): boolean {
  return (
    inner.minX >= outer.minX - EPS &&
    inner.maxX <= outer.maxX + EPS &&
    inner.minZ >= outer.minZ - EPS &&
    inner.maxZ <= outer.maxZ + EPS
  );
}

export function pointInRect(p: Vec2, r: Rect): boolean {
  return p.x >= r.minX && p.x < r.maxX && p.z >= r.minZ && p.z < r.maxZ;
}

export function rotateY(x: number, z: number, yaw: number): Vec2 {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return { x: x * c + z * s, z: -x * s + z * c };
}

export function rectAround(cx: number, cz: number, w: number, d: number, yaw = 0): Rect {
  const hw = w / 2;
  const hd = d / 2;
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const [x, z] of [
    [-hw, -hd],
    [hw, -hd],
    [hw, hd],
    [-hw, hd],
  ] as const) {
    const p = rotateY(x, z, yaw);
    minX = Math.min(minX, cx + p.x);
    maxX = Math.max(maxX, cx + p.x);
    minZ = Math.min(minZ, cz + p.z);
    maxZ = Math.max(maxZ, cz + p.z);
  }
  const s = (v: number): number => Math.round(v * 1e9) / 1e9;
  return { minX: s(minX), maxX: s(maxX), minZ: s(minZ), maxZ: s(maxZ) };
}

export function degToYaw(deg: number): number {
  return (deg * Math.PI) / 180;
}

/** A validation problem: `path` points at the field ("rooms[2].rect"), `message` is for people */
export interface Issue {
  path: string;
  message: string;
}

export type Validated<T> = { ok: true; value: T } | { ok: false; issues: Issue[] };

export class IssueList {
  readonly issues: Issue[] = [];
  add(path: string, message: string): void {
    this.issues.push({ path, message });
  }
  get empty(): boolean {
    return this.issues.length === 0;
  }
  result<T>(value: T): Validated<T> {
    return this.empty ? { ok: true, value } : { ok: false, issues: this.issues };
  }
}

export function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

// ids used across the home data: lower camel/kebab/snake, 1..64 characters, never a path.
export const ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/;

export function isId(v: unknown): v is string {
  return typeof v === 'string' && ID_PATTERN.test(v);
}

export function rectCoveredByUnion(r: Rect, cover: readonly Rect[]): boolean {
  const xs = new Set<number>([r.minX, r.maxX]);
  const zs = new Set<number>([r.minZ, r.maxZ]);
  for (const c of cover) {
    for (const x of [c.minX, c.maxX]) if (x > r.minX && x < r.maxX) xs.add(x);
    for (const z of [c.minZ, c.maxZ]) if (z > r.minZ && z < r.maxZ) zs.add(z);
  }
  const xl = [...xs].sort((a, b) => a - b);
  const zl = [...zs].sort((a, b) => a - b);
  for (let i = 0; i + 1 < xl.length; i++) {
    const cx = (xl[i] + xl[i + 1]) / 2;
    for (let j = 0; j + 1 < zl.length; j++) {
      const cz = (zl[j] + zl[j + 1]) / 2;
      if (!cover.some((c) => cx > c.minX && cx < c.maxX && cz > c.minZ && cz < c.maxZ))
        return false;
    }
  }
  return true;
}
