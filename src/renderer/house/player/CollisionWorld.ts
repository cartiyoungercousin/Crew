import { Box3, BufferAttribute, BufferGeometry, DoubleSide, Line3, Ray, Vector3 } from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import {
  levelOfY,
  stairHeightAt,
  type CollisionPlan,
  type Quad,
  type Solid,
  type StairGround,
} from './collisionPlan';

export const RADIUS = 0.25;
export const HEIGHT = 1.6;
export const STEP_HEIGHT = 0.15;
export const SNAP_DOWN = 0.3;
export const GRAVITY = 14;
const UP_FACE = 0.7;

export interface Gate {
  id: string;
  solid: Solid;
  closed: boolean;
}

export interface Body {
  x: number;
  z: number;
  r: number;
  y0: number;
  y1: number;
}

export interface MoveResult {
  grounded: boolean;
  blocked: boolean;
}

export interface RayHit {
  distance: number;
  point: Vector3;
}

function pushBox(pos: number[], idx: number[], s: Solid): void {
  const c = Math.cos(s.yaw);
  const sn = Math.sin(s.yaw);
  const corner = (lx: number, y: number, lz: number): number[] => [
    s.x + lx * c + lz * sn,
    y,
    s.z - lx * sn + lz * c,
  ];
  const { hx, hz, y0, y1 } = s;
  const base = pos.length / 3;
  const quad = (a: number[], b: number[], c2: number[], d: number[]): void => {
    const i = pos.length / 3;
    pos.push(...a, ...b, ...c2, ...d);
    idx.push(i, i + 1, i + 2, i, i + 2, i + 3);
  };
  void base;
  // +x, -x, +y, -y, +z, -z (each counter-clockwise seen from outside)
  quad(corner(hx, y0, -hz), corner(hx, y1, -hz), corner(hx, y1, hz), corner(hx, y0, hz));
  quad(corner(-hx, y0, hz), corner(-hx, y1, hz), corner(-hx, y1, -hz), corner(-hx, y0, -hz));
  quad(corner(-hx, y1, -hz), corner(-hx, y1, hz), corner(hx, y1, hz), corner(hx, y1, -hz));
  quad(corner(-hx, y0, hz), corner(-hx, y0, -hz), corner(hx, y0, -hz), corner(hx, y0, hz));
  quad(corner(hx, y0, hz), corner(hx, y1, hz), corner(-hx, y1, hz), corner(-hx, y0, hz));
  quad(corner(-hx, y0, -hz), corner(-hx, y1, -hz), corner(hx, y1, -hz), corner(hx, y0, -hz));
}

function pushQuad(pos: number[], idx: number[], q: Quad): void {
  const i = pos.length / 3;
  pos.push(q.minX, q.y, q.minZ, q.minX, q.y, q.maxZ, q.maxX, q.y, q.maxZ, q.maxX, q.y, q.minZ);
  idx.push(i, i + 1, i + 2, i, i + 2, i + 3);
}

const SIGHT_TAGS: ReadonlySet<Solid['tag']> = new Set(['wall', 'guard', 'shaft', 'rail', 'step']);

export function collisionGeometry(
  plan: Pick<CollisionPlan, 'solids' | 'quads'>,
  sight = false,
): BufferGeometry {
  const pos: number[] = [];
  const idx: number[] = [];
  for (const s of plan.solids) if (!sight || SIGHT_TAGS.has(s.tag)) pushBox(pos, idx, s);
  for (const q of plan.quads) if (!sight || q.tag !== 'terrain') pushQuad(pos, idx, q);
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setIndex(new BufferAttribute(new Uint32Array(idx), 1));
  return g;
}

const _tri = new Vector3();
const _cap = new Vector3();
const _n = new Vector3();
const _ray = new Ray();
const DOWN = new Vector3(0, -1, 0);

export class CollisionWorld {
  readonly bvh: MeshBVH;
  readonly sight: MeshBVH;
  readonly stairs: readonly StairGround[];
  readonly bounds: CollisionPlan['bounds'];
  readonly gates = new Map<string, Gate>();
  bodies: readonly Body[] = [];
  private readonly segment = new Line3();
  private readonly box = new Box3();
  private readonly geometry: BufferGeometry;
  private readonly sightGeometry: BufferGeometry;

  constructor(plan: CollisionPlan) {
    this.geometry = collisionGeometry(plan);
    this.bvh = new MeshBVH(this.geometry);
    this.sightGeometry = collisionGeometry(plan, true);
    this.sight = new MeshBVH(this.sightGeometry);
    this.stairs = plan.stairs;
    this.bounds = plan.bounds;
  }

  dispose(): void {
    this.geometry.dispose();
    this.sightGeometry.dispose();
    this.gates.clear();
  }

  addGate(id: string, solid: Solid, closed = true): void {
    this.gates.set(id, { id, solid, closed });
  }

  setGate(id: string, closed: boolean): void {
    const g = this.gates.get(id);
    if (g) g.closed = closed;
  }

  move(feet: Vector3, dx: number, dz: number, dt: number, vy: { v: number }): MoveResult {
    let x = feet.x + dx;
    let z = feet.z + dz;
    let blocked = false;
    const y = feet.y;
    // Capsule segment from the lifted bottom sphere's centre to the top sphere's centre
    this.segment.start.set(x, y + STEP_HEIGHT + RADIUS, z);
    this.segment.end.set(x, y + HEIGHT - RADIUS, z);
    for (let iter = 0; iter < 4; iter++) {
      let pushed = false;
      this.box.makeEmpty();
      this.box.expandByPoint(this.segment.start).expandByPoint(this.segment.end);
      this.box.min.addScalar(-RADIUS);
      this.box.max.addScalar(RADIUS);
      this.bvh.shapecast({
        intersectsBounds: (b) => b.intersectsBox(this.box),
        intersectsTriangle: (tri) => {
          tri.getNormal(_n);
          if (Math.abs(_n.y) > UP_FACE) return false;
          const d = tri.closestPointToSegment(this.segment, _tri, _cap);
          if (d >= RADIUS) return false;
          _cap.sub(_tri);
          _cap.y = 0;
          const len = _cap.length();
          if (len < 1e-6) return false;
          _cap.multiplyScalar((RADIUS - d) / len);
          this.segment.start.add(_cap);
          this.segment.end.add(_cap);
          pushed = true;
          return false;
        },
      });
      const p = this.pushFromGates(this.segment.start.x, this.segment.start.z, y);
      if (p) {
        this.segment.start.x += p.x;
        this.segment.start.z += p.z;
        this.segment.end.x += p.x;
        this.segment.end.z += p.z;
        pushed = true;
      }
      if (!pushed) break;
      blocked = true;
    }
    x = this.segment.start.x;
    z = this.segment.start.z;
    const b = this.bounds;
    x = Math.min(b.maxX - RADIUS, Math.max(b.minX + RADIUS, x));
    z = Math.min(b.maxZ - RADIUS, Math.max(b.minZ + RADIUS, z));
    feet.x = x;
    feet.z = z;
    return { grounded: this.settle(feet, dt, vy), blocked };
  }

  /** Put the feet on the ground under them (or let them fall) */
  settle(feet: Vector3, dt: number, vy: { v: number }): boolean {
    const ground = this.groundHeight(feet.x, feet.z, feet.y);
    if (ground !== null && ground >= feet.y - SNAP_DOWN && vy.v <= 0.01) {
      feet.y = ground;
      vy.v = 0;
      return true;
    }
    vy.v -= GRAVITY * dt;
    feet.y += vy.v * dt;
    if (ground !== null && feet.y <= ground) {
      feet.y = ground;
      vy.v = 0;
      return true;
    }
    return false;
  }

  groundHeight(x: number, z: number, feetY: number): number | null {
    _ray.origin.set(x, feetY + STEP_HEIGHT + 0.01, z);
    _ray.direction.copy(DOWN);
    const hit = this.bvh.raycastFirst(_ray);
    let best: number | null = hit ? hit.point.y : null;
    for (const s of this.stairs) {
      const h = stairHeightAt(s, x, z);
      if (h === null || h > feetY + STEP_HEIGHT + 0.01) continue;
      if (best === null || h > best) best = h;
    }
    return best;
  }

  levelOf(y: number): number {
    return levelOfY(y);
  }

  // Does a standing capsule at these feet overlap a wall or furniture? (no sliding, only a yes or
  // no)
  overlaps(x: number, y: number, z: number): boolean {
    const seg = new Line3(
      new Vector3(x, y + STEP_HEIGHT + RADIUS, z),
      new Vector3(x, y + HEIGHT - RADIUS, z),
    );
    const box = new Box3().expandByPoint(seg.start).expandByPoint(seg.end);
    box.min.addScalar(-RADIUS);
    box.max.addScalar(RADIUS);
    let hit = false;
    this.bvh.shapecast({
      intersectsBounds: (b) => !hit && b.intersectsBox(box),
      intersectsTriangle: (tri) => {
        tri.getNormal(_n);
        if (Math.abs(_n.y) > UP_FACE) return false;
        if (tri.closestPointToSegment(seg, _tri, _cap) < RADIUS - 0.01) hit = true;
        return hit;
      },
    });
    return hit || this.pushFromGates(x, z, y) !== null;
  }

  nearestFree(
    x: number,
    z: number,
    feetY: number,
    maxRadius = 1.6,
  ): { x: number; z: number } | null {
    if (!this.overlaps(x, feetY, z)) return { x, z };
    for (let r = 0.25; r <= maxRadius; r += 0.25) {
      const n = Math.max(8, Math.round((r * 2 * Math.PI) / 0.25));
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        const px = x + Math.cos(a) * r;
        const pz = z + Math.sin(a) * r;
        if (this.groundHeight(px, pz, feetY) === null) continue;
        if (!this.overlaps(px, feetY, pz)) return { x: px, z: pz };
      }
    }
    return null;
  }

  /** A closed gate pushes the capsule out of its box (circle against an oriented rectangle), or null */
  private pushFromGates(x: number, z: number, y: number): { x: number; z: number } | null {
    let sumX = 0;
    let sumZ = 0;
    let pushed = false;
    for (const b of this.bodies) {
      if (y + HEIGHT < b.y0 || y + STEP_HEIGHT > b.y1) continue;
      const dx = x + sumX - b.x;
      const dz = z + sumZ - b.z;
      const d = Math.hypot(dx, dz);
      const reach = RADIUS + b.r;
      if (d >= reach) continue;
      const k = d < 1e-6 ? 0 : (reach - d) / d;
      sumX += d < 1e-6 ? reach : dx * k;
      sumZ += d < 1e-6 ? 0 : dz * k;
      pushed = true;
    }
    for (const g of this.gates.values()) {
      if (!g.closed) continue;
      const s = g.solid;
      if (y + HEIGHT < s.y0 || y + STEP_HEIGHT > s.y1) continue;
      const c = Math.cos(s.yaw);
      const sn = Math.sin(s.yaw);
      const px = x + sumX - s.x;
      const pz = z + sumZ - s.z;
      // into the box's frame: rotate by -yaw
      const lx = px * c - pz * sn;
      const lz = px * sn + pz * c;
      const cx = Math.max(-s.hx, Math.min(s.hx, lx));
      const cz = Math.max(-s.hz, Math.min(s.hz, lz));
      let ox = lx - cx;
      let oz = lz - cz;
      let d = Math.hypot(ox, oz);
      if (d >= RADIUS) continue;
      if (d < 1e-6) {
        // the centre is inside: leave by the nearest face
        const px2 = s.hx - Math.abs(lx);
        const pz2 = s.hz - Math.abs(lz);
        if (px2 < pz2) {
          ox = Math.sign(lx || 1);
          oz = 0;
          d = -px2;
        } else {
          ox = 0;
          oz = Math.sign(lz || 1);
          d = -pz2;
        }
      } else {
        ox /= d;
        oz /= d;
      }
      const push = RADIUS - d;
      const wx = (ox * c + oz * sn) * push;
      const wz = (-ox * sn + oz * c) * push;
      sumX += wx;
      sumZ += wz;
      pushed = true;
    }
    return pushed ? { x: sumX, z: sumZ } : null;
  }

  raycastNormal(
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dy: number,
    dz: number,
    far: number,
  ): { t: number; nx: number; ny: number; nz: number } | null {
    _ray.origin.set(ox, oy, oz);
    _ray.direction.set(dx, dy, dz).normalize();
    const hit = this.bvh.raycastFirst(_ray, DoubleSide, 0, far);
    let best: { t: number; nx: number; ny: number; nz: number } | null = null;
    if (hit) {
      const n = hit.face?.normal ?? _n.set(0, 1, 0);
      // a face seen from behind (two-sided proxies): the normal faces the ray
      const s =
        n.x * _ray.direction.x + n.y * _ray.direction.y + n.z * _ray.direction.z > 0 ? -1 : 1;
      best = { t: hit.distance, nx: n.x * s, ny: n.y * s, nz: n.z * s };
    }
    for (const g of this.gates.values()) {
      if (!g.closed) continue;
      const d = rayBoxDistance(_ray.origin, _ray.direction, g.solid);
      if (d !== null && d <= far && (best === null || d < best.t)) {
        const h = Math.hypot(_ray.direction.x, _ray.direction.z) || 1;
        best = { t: d, nx: -_ray.direction.x / h, ny: 0, nz: -_ray.direction.z / h };
      }
    }
    return best;
  }

  raycast(origin: Vector3, dir: Vector3, far: number, sightOnly = false): RayHit | null {
    _ray.origin.copy(origin);
    _ray.direction.copy(dir).normalize();
    const hit = (sightOnly ? this.sight : this.bvh).raycastFirst(_ray, DoubleSide, 0, far);
    let best: RayHit | null = hit ? { distance: hit.distance, point: hit.point.clone() } : null;
    for (const g of this.gates.values()) {
      if (!g.closed) continue;
      const d = rayBoxDistance(origin, _ray.direction, g.solid);
      if (d !== null && d <= far && (best === null || d < best.distance)) {
        best = { distance: d, point: origin.clone().addScaledVector(_ray.direction, d) };
      }
    }
    return best;
  }

  // Is the straight line between two points free of walls?
  lineOfSight(a: Vector3, b: Vector3): boolean {
    const dir = new Vector3().subVectors(b, a);
    const len = dir.length();
    if (len < 1e-6) return true;
    dir.divideScalar(len);
    return this.raycast(a, dir, len - 0.05, true) === null;
  }
}

export function rayBoxDistance(origin: Vector3, dir: Vector3, s: Solid): number | null {
  const c = Math.cos(s.yaw);
  const sn = Math.sin(s.yaw);
  const ox = origin.x - s.x;
  const oz = origin.z - s.z;
  const lox = ox * c - oz * sn;
  const loz = ox * sn + oz * c;
  const ldx = dir.x * c - dir.z * sn;
  const ldz = dir.x * sn + dir.z * c;
  let t0 = 0;
  let t1 = Infinity;
  const slab = (o: number, d: number, lo: number, hi: number): boolean => {
    if (Math.abs(d) < 1e-9) return o >= lo && o <= hi;
    let a = (lo - o) / d;
    let b = (hi - o) / d;
    if (a > b) [a, b] = [b, a];
    t0 = Math.max(t0, a);
    t1 = Math.min(t1, b);
    return t0 <= t1;
  };
  if (!slab(lox, ldx, -s.hx, s.hx)) return null;
  if (!slab(loz, ldz, -s.hz, s.hz)) return null;
  if (!slab(origin.y, dir.y, s.y0, s.y1)) return null;
  return t0;
}
