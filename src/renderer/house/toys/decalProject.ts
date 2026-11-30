import { Box3, Matrix4, Vector3, type BufferGeometry, type Mesh, type Object3D } from 'three';

export interface ProjectSpec {
  // where the can hit, on the surface (world metres).
  x: number;
  y: number;
  z: number;
  nx: number;
  ny: number;
  nz: number;
  /** metres across */
  size: number;
  spin: number;
}

export const DEPTH_BEHIND = 0.08;
export const DEPTH_FRONT = 0.1;
export const LIFT = 0.004;
/** A triangle is painted when it faces the can at least this much (cosine) */
export const FACING_MIN = 0.35;

export interface Basis {
  x: Vector3;
  y: Vector3;
  z: Vector3;
}

export function decalBasis(spec: ProjectSpec): Basis {
  const z = new Vector3(spec.nx, spec.ny, spec.nz).normalize();
  const x = Math.abs(z.y) > 0.9 ? new Vector3(1, 0, 0) : new Vector3(0, 1, 0).cross(z).normalize();
  const y = new Vector3().crossVectors(z, x).normalize();
  const c = Math.cos(spec.spin);
  const s = Math.sin(spec.spin);
  return {
    x: x.clone().multiplyScalar(c).addScaledVector(y, s),
    y: y.clone().multiplyScalar(c).addScaledVector(x, -s),
    z,
  };
}

// one flat quad on the plane of the hit (the old way): two triangles, uv 0..1.
export function flatQuad(spec: ProjectSpec): { pos: Float32Array; uv: Float32Array } {
  const b = decalBasis(spec);
  const h = spec.size / 2;
  const corner = (u: number, v: number): number[] => [
    spec.x + b.x.x * u * h + b.y.x * v * h + b.z.x * LIFT,
    spec.y + b.x.y * u * h + b.y.y * v * h + b.z.y * LIFT,
    spec.z + b.x.z * u * h + b.y.z * v * h + b.z.z * LIFT,
  ];
  const c = [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)] as [
    number[],
    number[],
    number[],
    number[],
  ];
  const uvs = [0, 0, 1, 0, 1, 1, 0, 1];
  const order = [0, 1, 2, 0, 2, 3];
  const pos: number[] = [];
  const uv: number[] = [];
  for (const i of order) {
    pos.push(...(c[i] as number[]));
    uv.push(uvs[i * 2] as number, uvs[i * 2 + 1] as number);
  }
  return { pos: new Float32Array(pos), uv: new Float32Array(uv) };
}

type P = [number, number, number];

// Clip a convex polygon (in the projector's space) to the half-space n . p <= d
// (Sutherland-Hodgman)
function clip(poly: P[], axis: 0 | 1 | 2, sign: 1 | -1, limit: number): P[] {
  const out: P[] = [];
  const inside = (p: P): boolean => sign * (p[axis] as number) <= limit + 1e-9;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i] as P;
    const b = poly[(i + 1) % poly.length] as P;
    const ia = inside(a);
    const ib = inside(b);
    if (ia) out.push(a);
    if (ia !== ib) {
      const da = sign * (a[axis] as number) - limit;
      const db = sign * (b[axis] as number) - limit;
      const t = da / (da - db);
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]);
    }
  }
  return out;
}

export function projectDecal(
  tris: ArrayLike<number>,
  spec: ProjectSpec,
): { pos: Float32Array; uv: Float32Array } | null {
  const b = decalBasis(spec);
  const h = spec.size / 2;
  const pos: number[] = [];
  const uv: number[] = [];
  const a = new Vector3();
  const bb = new Vector3();
  const c = new Vector3();
  const n = new Vector3();
  const local = (v: Vector3): P => {
    const dx = v.x - spec.x;
    const dy = v.y - spec.y;
    const dz = v.z - spec.z;
    return [
      dx * b.x.x + dy * b.x.y + dz * b.x.z,
      dx * b.y.x + dy * b.y.y + dz * b.y.z,
      dx * b.z.x + dy * b.z.y + dz * b.z.z,
    ];
  };
  for (let o = 0; o + 8 < tris.length; o += 9) {
    a.set(tris[o] as number, tris[o + 1] as number, tris[o + 2] as number);
    bb.set(tris[o + 3] as number, tris[o + 4] as number, tris[o + 5] as number);
    c.set(tris[o + 6] as number, tris[o + 7] as number, tris[o + 8] as number);
    n.crossVectors(bb.clone().sub(a), c.clone().sub(a));
    const len = n.length();
    if (len < 1e-10) continue;
    n.multiplyScalar(1 / len);
    // the triangle must look toward the can, whichever way it was wound
    const facing = n.dot(b.z);
    if (Math.abs(facing) < FACING_MIN) continue;
    if (facing < 0) n.negate();
    let poly: P[] = [local(a), local(bb), local(c)];
    poly = clip(poly, 0, 1, h);
    if (poly.length) poly = clip(poly, 0, -1, h);
    if (poly.length) poly = clip(poly, 1, 1, h);
    if (poly.length) poly = clip(poly, 1, -1, h);
    if (poly.length) poly = clip(poly, 2, 1, DEPTH_FRONT);
    if (poly.length) poly = clip(poly, 2, -1, DEPTH_BEHIND);
    if (poly.length < 3) continue;
    // back to the world, lifted off the triangle's own plane
    const world = poly.map((p) => [
      spec.x + b.x.x * p[0] + b.y.x * p[1] + b.z.x * p[2] + n.x * LIFT,
      spec.y + b.x.y * p[0] + b.y.y * p[1] + b.z.y * p[2] + n.y * LIFT,
      spec.z + b.x.z * p[0] + b.y.z * p[1] + b.z.z * p[2] + n.z * LIFT,
    ]);
    for (let i = 1; i + 1 < poly.length; i++)
      for (const k of [0, i, i + 1]) {
        const w = world[k] as number[];
        const p = poly[k] as P;
        pos.push(w[0] as number, w[1] as number, w[2] as number);
        uv.push(p[0] / spec.size + 0.5, p[1] / spec.size + 0.5);
      }
  }
  if (pos.length === 0) return null;
  return { pos: new Float32Array(pos), uv: new Float32Array(uv) };
}

const _m = new Matrix4();
const _v = new Vector3();
const _box = new Box3();
const CELL = 3;
// A triangle wider than this (a lawn, a road) is not wall: it is left out of the index.
const BIG = 10;

interface Grid {
  sig: string;
  /** World triangles, nine numbers each */
  tris: Float32Array;
  cells: Map<number, number[]>;
}

const cellKey = (ix: number, iz: number): number => (ix + 2048) * 4096 + (iz + 2048);

function signature(root: Object3D): string {
  let meshes = 0;
  let verts = 0;
  let inst = 0;
  root.traverse((o) => {
    const m = o as Mesh & { isInstancedMesh?: boolean; count?: number };
    if (!m.isMesh) return;
    meshes++;
    verts += m.geometry.getAttribute('position')?.count ?? 0;
    if (m.isInstancedMesh) inst += m.count ?? 0;
  });
  return `${meshes}:${verts}:${inst}`;
}

function buildGrid(root: Object3D): Grid {
  root.updateWorldMatrix(true, true);
  const out: number[] = [];
  const addMesh = (geo: BufferGeometry, matrix: Matrix4): void => {
    const position = geo.getAttribute('position');
    if (!position) return;
    const index = geo.index;
    const count = index ? index.count : position.count;
    for (let i = 0; i + 2 < count; i += 3) {
      for (let k = 0; k < 3; k++) {
        _v.fromBufferAttribute(position, index ? index.getX(i + k) : i + k).applyMatrix4(matrix);
        out.push(_v.x, _v.y, _v.z);
      }
    }
  };
  // (every mesh shown or not
  root.traverse((o) => {
    const mesh = o as Mesh & { isInstancedMesh?: boolean; count?: number };
    if (!mesh.isMesh || mesh.userData.noDecal) return;
    if (mesh.isInstancedMesh) {
      const inst = mesh as unknown as { getMatrixAt(i: number, m: Matrix4): void; count: number };
      for (let i = 0; i < inst.count; i++) {
        inst.getMatrixAt(i, _m);
        _m.premultiply(mesh.matrixWorld);
        addMesh(mesh.geometry, _m);
      }
    } else addMesh(mesh.geometry, mesh.matrixWorld);
  });
  const tris = new Float32Array(out);
  const cells = new Map<number, number[]>();
  for (let t = 0; t * 9 < tris.length; t++) {
    const o = t * 9;
    let x0 = Infinity;
    let x1 = -Infinity;
    let z0 = Infinity;
    let z1 = -Infinity;
    for (let k = 0; k < 3; k++) {
      const x = tris[o + k * 3] as number;
      const z = tris[o + k * 3 + 2] as number;
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      z0 = Math.min(z0, z);
      z1 = Math.max(z1, z);
    }
    if (x1 - x0 > BIG || z1 - z0 > BIG) continue;
    for (let ix = Math.floor(x0 / CELL); ix <= Math.floor(x1 / CELL); ix++)
      for (let iz = Math.floor(z0 / CELL); iz <= Math.floor(z1 / CELL); iz++) {
        const key = cellKey(ix, iz);
        const list = cells.get(key);
        if (list) list.push(t);
        else cells.set(key, [t]);
      }
  }
  void _box;
  return { sig: signature(root), tris, cells };
}

const grids = new WeakMap<Object3D, Grid>();

export function collectTriangles(
  roots: readonly Object3D[],
  at: { x: number; y: number; z: number },
  radius: number,
  limit = 4000,
): Float32Array {
  const out: number[] = [];
  const seen = new Set<number>();
  for (const root of roots) {
    let g = grids.get(root);
    if (!g || g.sig !== signature(root)) {
      g = buildGrid(root);
      grids.set(root, g);
    }
    seen.clear();
    for (
      let ix = Math.floor((at.x - radius) / CELL);
      ix <= Math.floor((at.x + radius) / CELL);
      ix++
    )
      for (
        let iz = Math.floor((at.z - radius) / CELL);
        iz <= Math.floor((at.z + radius) / CELL);
        iz++
      ) {
        for (const t of g.cells.get(cellKey(ix, iz)) ?? []) {
          if (seen.has(t)) continue;
          seen.add(t);
          const o = t * 9;
          let lo = Infinity;
          let hi = -Infinity;
          for (let k = 0; k < 3; k++) {
            const y = g.tris[o + k * 3 + 1] as number;
            lo = Math.min(lo, y);
            hi = Math.max(hi, y);
          }
          if (hi < at.y - radius || lo > at.y + radius) continue;
          for (let k = 0; k < 9; k++) out.push(g.tris[o + k] as number);
          if (out.length >= limit * 9) return new Float32Array(out);
        }
      }
  }
  return new Float32Array(out);
}
