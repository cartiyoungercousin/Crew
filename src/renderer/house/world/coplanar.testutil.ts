import { Matrix4, Vector3 } from 'three';

export interface Piece {
  // What it is, for the report (a module key).
  name: string;
  v: Float32Array;
  // The paint of each triangle: the same paint in the same plane does not flicker.
  mats: readonly string[];
  matrix: Matrix4;
}

export interface Clash {
  a: string;
  b: string;
  face: string;
  area: number;
  at: { x: number; y: number; z: number };
}

export const PLANE_TOL = 0.0008;
const CELL = 0.03;
const OPEN = 0.3;
const BIN = 0.5;

interface Tri {
  piece: number;
  mat: string;
  d: number;
  u: [number, number, number];
  w: [number, number, number];
}

class Air {
  private readonly bins = new Map<string, number[]>();
  private readonly tris: number[] = [];

  add(p: readonly [Vector3, Vector3, Vector3]): void {
    const at = this.tris.length;
    for (const q of p) this.tris.push(q.x, q.y, q.z);
    const lo = (f: 'x' | 'y' | 'z'): number =>
      Math.floor(Math.min(p[0][f], p[1][f], p[2][f]) / BIN);
    const hi = (f: 'x' | 'y' | 'z'): number =>
      Math.floor(Math.max(p[0][f], p[1][f], p[2][f]) / BIN);
    for (let i = lo('x'); i <= hi('x'); i++)
      for (let j = lo('y'); j <= hi('y'); j++)
        for (let k = lo('z'); k <= hi('z'); k++) {
          const key = `${i},${j},${k}`;
          const list = this.bins.get(key);
          if (list) list.push(at);
          else this.bins.set(key, [at]);
        }
  }

  open(at: Vector3, n: Vector3): boolean {
    const from = at.clone().addScaledVector(n, 0.004);
    const near = new Set<number>();
    const c = (v: number, s: number): number => Math.floor((v + s * OPEN) / BIN);
    for (let i = c(from.x, -1); i <= c(from.x, 1); i++)
      for (let j = c(from.y, -1); j <= c(from.y, 1); j++)
        for (let k = c(from.z, -1); k <= c(from.z, 1); k++)
          for (const t of this.bins.get(`${i},${j},${k}`) ?? []) near.add(t);
    const s1 = Math.abs(n.y) > 0.5 ? new Vector3(1, 0, 0) : new Vector3(0, 1, 0);
    const s2 = new Vector3().crossVectors(n, s1);
    for (const [a, b] of [
      [0, 0],
      [1, 0.3],
      [-1, -0.3],
      [0.3, -1],
      [-0.3, 1],
    ] as const) {
      const d = n.clone().addScaledVector(s1, a).addScaledVector(s2, b).normalize();
      if (![...near].some((t) => this.hits(t, from, d))) return true;
    }
    return false;
  }

  private hits(t: number, o: Vector3, d: Vector3): boolean {
    const v = this.tris;
    const g = (i: number): number => v[t + i] as number;
    const e1x = g(3) - g(0);
    const e1y = g(4) - g(1);
    const e1z = g(5) - g(2);
    const e2x = g(6) - g(0);
    const e2y = g(7) - g(1);
    const e2z = g(8) - g(2);
    const px = d.y * e2z - d.z * e2y;
    const py = d.z * e2x - d.x * e2z;
    const pz = d.x * e2y - d.y * e2x;
    const det = e1x * px + e1y * py + e1z * pz;
    if (Math.abs(det) < 1e-10) return false;
    const tx = o.x - g(0);
    const ty = o.y - g(1);
    const tz = o.z - g(2);
    const u = (tx * px + ty * py + tz * pz) / det;
    if (u < 0 || u > 1) return false;
    const qx = ty * e1z - tz * e1y;
    const qy = tz * e1x - tx * e1z;
    const qz = tx * e1y - ty * e1x;
    const w = (d.x * qx + d.y * qy + d.z * qz) / det;
    if (w < 0 || u + w > 1) return false;
    const k = (e2x * qx + e2y * qy + e2z * qz) / det;
    return k > 0 && k < OPEN;
  }
}

export function coplanarClashes(pieces: readonly Piece[], withSelf = false): Clash[] {
  const faces = new Map<string, Tri[]>();
  const air = new Air();
  const p = [new Vector3(), new Vector3(), new Vector3()] as const;
  const e1 = new Vector3();
  const e2 = new Vector3();
  const n = new Vector3();
  const c = (q: Vector3, a: number): number => q.getComponent(a);
  pieces.forEach((piece, i) => {
    for (let t = 0; t < piece.v.length; t += 9) {
      for (let k = 0; k < 3; k++)
        p[k as 0 | 1 | 2].fromArray(piece.v, t + k * 3).applyMatrix4(piece.matrix);
      n.crossVectors(e1.subVectors(p[1], p[0]), e2.subVectors(p[2], p[0]));
      const len = n.length();
      if (len < 1e-6) continue;
      air.add(p);
      n.divideScalar(len);
      const axis = [n.x, n.y, n.z].findIndex((v) => Math.abs(v) > 0.9999);
      if (axis < 0) continue;
      const ua = (axis + 1) % 3;
      const wa = (axis + 2) % 3;
      const key = `${c(n, axis) > 0 ? '+' : '-'}${'xyz'[axis]}`;
      let list = faces.get(key);
      if (!list) faces.set(key, (list = []));
      list.push({
        piece: i,
        mat: piece.mats[t / 9] ?? '',
        d: (c(p[0], axis) + c(p[1], axis) + c(p[2], axis)) / 3,
        u: [c(p[0], ua), c(p[1], ua), c(p[2], ua)],
        w: [c(p[0], wa), c(p[1], wa), c(p[2], wa)],
      });
    }
  });
  const out = new Map<string, Clash>();
  const spot = new Vector3();
  for (const [face, tris] of faces) {
    tris.sort((a, b) => a.d - b.d);
    const axis = 'xyz'.indexOf(face[1] as string);
    n.set(0, 0, 0).setComponent(axis, face[0] === '+' ? 1 : -1);
    // groups of triangles within the tolerance of their neighbour
    let start = 0;
    for (let i = 1; i <= tris.length; i++) {
      if (i < tris.length && tris[i]!.d - tris[i - 1]!.d < PLANE_TOL) continue;
      const group = tris.slice(start, i);
      start = i;
      if (new Set(group.map((t) => t.mat)).size < 2) continue;
      if (!withSelf && new Set(group.map((t) => t.piece)).size < 2) continue;
      const cells = new Map<string, Tri[]>();
      for (const t of group) {
        const [u0, u1] = [Math.min(...t.u), Math.max(...t.u)];
        const [w0, w1] = [Math.min(...t.w), Math.max(...t.w)];
        const area = (t.u[1] - t.u[0]) * (t.w[2] - t.w[0]) - (t.u[2] - t.u[0]) * (t.w[1] - t.w[0]);
        for (let a = Math.floor(u0 / CELL); a <= u1 / CELL; a++)
          for (let b = Math.floor(w0 / CELL); b <= w1 / CELL; b++) {
            const u = (a + 0.5) * CELL;
            const w = (b + 0.5) * CELL;
            let inside = true;
            for (let k = 0; k < 3 && inside; k++) {
              const m = (k + 1) % 3;
              const side =
                (t.u[m]! - t.u[k]!) * (w - t.w[k]!) - (t.w[m]! - t.w[k]!) * (u - t.u[k]!);
              inside = side * area > 1e-9;
            }
            if (!inside) continue;
            const key = `${a},${b}`;
            const owners = cells.get(key);
            if (owners) owners.push(t);
            else cells.set(key, [t]);
          }
      }
      for (const [key, owners] of cells) {
        const first = owners[0] as Tri;
        const other = owners.find(
          (o) => o.mat !== first.mat && (withSelf ? o !== first : o.piece !== first.piece),
        );
        if (!other) continue;
        const [a, b] = key.split(',').map(Number) as [number, number];
        spot.setComponent(axis, first.d);
        spot.setComponent((axis + 1) % 3, (a + 0.5) * CELL);
        spot.setComponent((axis + 2) % 3, (b + 0.5) * CELL);
        if (!air.open(spot, n)) continue;
        const label = (t: Tri): string => `${pieces[t.piece]!.name}:${t.mat}`;
        const names = [label(first), label(other)].sort() as [string, string];
        const id = `${names[0]}|${names[1]}|${face}`;
        const hit = out.get(id);
        if (hit) hit.area += CELL * CELL;
        else
          out.set(id, {
            a: names[0],
            b: names[1],
            face,
            area: CELL * CELL,
            at: { x: spot.x, y: spot.y, z: spot.z },
          });
      }
    }
  }
  return [...out.values()].sort((a, b) => b.area - a.area);
}

const FINE = 0.01;

export function selfOverlap(v: Float32Array): number {
  const owner = new Map<string, number>();
  let cells = 0;
  const p = [new Vector3(), new Vector3(), new Vector3()] as const;
  const n = new Vector3();
  const e = new Vector3();
  for (let t = 0; t < v.length; t += 9) {
    p.forEach((q, k) => q.fromArray(v, t + k * 3));
    n.subVectors(p[1], p[0]).cross(e.subVectors(p[2], p[0]));
    if (n.length() < 1e-7) continue;
    n.normalize();
    const axis = [n.x, n.y, n.z].findIndex((c) => Math.abs(c) > 0.9999);
    if (axis < 0 || (n.y < -0.9 && p[0].y < 0.1)) continue;
    const U = p.map((q) => q.getComponent((axis + 1) % 3));
    const W = p.map((q) => q.getComponent((axis + 2) % 3));
    const area = (U[1]! - U[0]!) * (W[2]! - W[0]!) - (U[2]! - U[0]!) * (W[1]! - W[0]!);
    const plane = `${n.getComponent(axis) > 0 ? '+' : '-'}${axis}${Math.round(p[0].getComponent(axis) / 0.0004)}`;
    for (let a = Math.floor(Math.min(...U) / FINE); a <= Math.max(...U) / FINE; a++)
      for (let b = Math.floor(Math.min(...W) / FINE); b <= Math.max(...W) / FINE; b++) {
        const u = (a + 0.5) * FINE;
        const w = (b + 0.5) * FINE;
        const inside = [0, 1, 2].every((k) => {
          const m = (k + 1) % 3;
          return ((U[m]! - U[k]!) * (w - W[k]!) - (W[m]! - W[k]!) * (u - U[k]!)) * area > 1e-10;
        });
        if (!inside) continue;
        const key = `${plane},${a},${b}`;
        if (owner.has(key)) cells++;
        else owner.set(key, t);
      }
  }
  return cells * FINE * FINE;
}
