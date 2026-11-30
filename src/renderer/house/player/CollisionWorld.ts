// The capsule world of the first-person player (Crew House C6)

import { Box3, BufferAttribute, BufferGeometry, DoubleSide, Line3, Ray, Vector3 } from 'three';
import { MeshBVH } from 'three-mesh-bvh';
import {
  levelOfY,
  stairHeightAt,
  type CollisionPlan,
  type LadderSpec,
  type Quad,
  type Solid,
  type StairGround,
} from './collisionPlan';

export const RADIUS = 0.25;
export const HEIGHT = 1.6;
export const CROUCH_HEIGHT = 1.05;
// The highest step the feet walk up without a jump (a stair riser is 0.2, a threshold step 0.1
export const STEP_HEIGHT = 0.3;
// Going down: a drop this small is a step (the feet stay on the ground); more and the player falls.
export const SNAP_DOWN = 0.35;
export const GRAVITY = 18;
export const MAX_STEP = 0.08;
const AIR_LIFT = 0.04;
const STAIR_SIDE = 0.6;
const UP_FACE = 0.7;

export interface Gate {
  id: string;
  solid: Solid;
  closed: boolean;
}

/** A person standing in the world: the capsule does not walk through them */
export interface Body {
  x: number;
  z: number;
  r: number;
  y0: number;
  y1: number;
}

export interface MoveResult {
  // True when the feet are on the ground after the move.
  grounded: boolean;
  blocked: boolean;
  ceiling?: boolean;
}

export interface MoveOptions {
  height?: number;
  grounded?: boolean;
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
const UP = new Vector3(0, 1, 0);

export class CollisionWorld {
  readonly bvh: MeshBVH;
  /** Walls and floors only: what blocks sight (furniture and props do not) */
  readonly sight: MeshBVH;
  readonly stairs: readonly StairGround[];
  readonly ladders: readonly LadderSpec[];
  readonly bounds: CollisionPlan['bounds'];
  readonly gates = new Map<string, Gate>();
  // The people (agents, later friends) as discs, refreshed every frame by whoever knows where they
  // are.
  bodies: readonly Body[] = [];
  props: readonly Body[] = [];
  private readonly segment = new Line3();
  private readonly box = new Box3();
  private readonly geometry: BufferGeometry;
  private readonly sightGeometry: BufferGeometry;
  private readonly solids: readonly Solid[];

  constructor(plan: CollisionPlan) {
    this.solids = plan.solids;
    this.geometry = collisionGeometry(plan);
    this.bvh = new MeshBVH(this.geometry);
    this.sightGeometry = collisionGeometry(plan, true);
    this.sight = new MeshBVH(this.sightGeometry);
    this.stairs = plan.stairs;
    this.ladders = plan.ladders ?? [];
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

  removeGate(id: string): void {
    this.gates.delete(id);
  }

  move(
    feet: Vector3,
    dx: number,
    dz: number,
    dt: number,
    vy: { v: number },
    opts: MoveOptions = {},
  ): MoveResult {
    const height = opts.height ?? HEIGHT;
    let grounded = opts.grounded ?? vy.v <= 0.01;
    const dist = Math.hypot(dx, dz);
    const n = Math.min(64, Math.max(1, Math.ceil(dist / MAX_STEP), Math.ceil(dt * 60 - 1e-6)));
    const sx = dx / n;
    const sz = dz / n;
    const h = dt / n;
    let blocked = false;
    let ceiling = false;
    for (let i = 0; i < n; i++) {
      if (this.slide(feet, sx, sz, grounded ? STEP_HEIGHT : AIR_LIFT, height)) blocked = true;
      const r = this.vertical(feet, h, vy, grounded, height);
      grounded = r.grounded;
      if (r.ceiling) ceiling = true;
    }
    return { grounded, blocked, ceiling };
  }

  private slide(feet: Vector3, dx: number, dz: number, lift: number, height: number): boolean {
    const y = feet.y;
    const start = y + lift + RADIUS;
    this.segment.start.set(feet.x + dx, start, feet.z + dz);
    this.segment.end.set(feet.x + dx, Math.max(start, y + height - RADIUS), feet.z + dz);
    let blocked = false;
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
      const p = this.pushFromGates(this.segment.start.x, this.segment.start.z, y, lift, height);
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
    const b = this.bounds;
    feet.x = Math.min(b.maxX - RADIUS, Math.max(b.minX + RADIUS, this.segment.start.x));
    feet.z = Math.min(b.maxZ - RADIUS, Math.max(b.minZ + RADIUS, this.segment.start.z));
    return blocked;
  }

  /** One vertical sub-step */
  private vertical(
    feet: Vector3,
    h: number,
    vy: { v: number },
    wasGrounded: boolean,
    height: number,
  ): { grounded: boolean; ceiling: boolean } {
    if (wasGrounded && vy.v <= 0.01) {
      const g = this.groundHeight(feet.x, feet.z, feet.y);
      if (g !== null && g >= feet.y - SNAP_DOWN) {
        feet.y = g;
        vy.v = 0;
        return { grounded: true, ceiling: false };
      }
      // walked off an edge: from here the feet fall
    }
    vy.v -= GRAVITY * h;
    const y0 = feet.y;
    let y1 = y0 + vy.v * h;
    let ceiling = false;
    if (vy.v > 0) {
      const room = this.headroom(feet.x, feet.z, y0 + height - 0.05, y1 - y0 + 0.05);
      if (room !== null) {
        y1 = y0 + Math.max(0, room - 0.05);
        vy.v = 0;
        ceiling = true;
      }
    }
    // the first surface under where the feet were (a fast fall never passes a floor)
    const g = this.groundHeight(feet.x, feet.z, y0, AIR_LIFT);
    if (vy.v <= 0 && g !== null && y1 <= g) {
      feet.y = g;
      vy.v = 0;
      return { grounded: true, ceiling };
    }
    feet.y = y1;
    return { grounded: false, ceiling };
  }

  private headroom(x: number, z: number, y: number, far: number): number | null {
    _ray.origin.set(x, y, z);
    _ray.direction.copy(UP);
    const hit = this.bvh.raycastFirst(_ray, DoubleSide, 0, far);
    return hit ? hit.distance : null;
  }

  /** Put the feet on the ground under them (or let them fall), as a walker that has not jumped */
  settle(feet: Vector3, dt: number, vy: { v: number }): boolean {
    return this.vertical(feet, dt, vy, vy.v <= 0.01, HEIGHT).grounded;
  }

  groundHeight(x: number, z: number, feetY: number, reach = STEP_HEIGHT): number | null {
    _ray.origin.set(x, feetY + reach + 0.01, z);
    _ray.direction.copy(DOWN);
    const hit = this.bvh.raycastFirst(_ray);
    let best: number | null = hit ? hit.point.y : null;
    const top = feetY + reach + 0.01;
    for (const s of this.stairs) {
      let h = stairHeightAt(s, x, z, top, feetY);
      if (h === null && reach >= STEP_HEIGHT) h = stairHeightAt(s, x, z, feetY + STAIR_SIDE, feetY);
      if (h === null) continue;
      if (best === null || h > best) best = h;
    }
    // a car that can move is a gate: somebody who jumps onto it stands on it
    for (const g of this.gates.values()) {
      const s = g.solid;
      if (s.tag !== 'furniture' || s.y1 > top || (best !== null && s.y1 <= best)) continue;
      const c = Math.cos(s.yaw);
      const n = Math.sin(s.yaw);
      const dx = x - s.x;
      const dz = z - s.z;
      if (Math.abs(dx * c - dz * n) <= s.hx && Math.abs(dx * n + dz * c) <= s.hz) best = s.y1;
    }
    return best;
  }

  /** The level of a height */
  levelOf(y: number): number {
    return levelOfY(y);
  }

  overlaps(x: number, y: number, z: number, height = HEIGHT, lift = STEP_HEIGHT): boolean {
    const seg = new Line3(
      new Vector3(x, y + lift + RADIUS, z),
      new Vector3(x, Math.max(y + lift + RADIUS, y + height - RADIUS), z),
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
    return (
      hit ||
      this.insideSolid(x, z, y + lift, y + height) ||
      this.pushFromGates(x, z, y, lift, height) !== null
    );
  }

  private insideSolid(x: number, z: number, y0: number, y1: number): boolean {
    return this.solids.some((s) => {
      if (s.y1 <= y0 || s.y0 >= y1) return false;
      const c = Math.cos(s.yaw);
      const n = Math.sin(s.yaw);
      const dx = x - s.x;
      const dz = z - s.z;
      return Math.abs(dx * c - dz * n) < s.hx && Math.abs(dx * n + dz * c) < s.hz;
    });
  }

  canStand(x: number, y: number, z: number): boolean {
    if (this.headroom(x, z, y + 0.5, HEIGHT - 0.5) !== null) return false;
    return !this.overlaps(x, y, z, HEIGHT);
  }

  /** The nearest free standing spot to (x, z) at `feetY`, searched in rings (or null) */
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

  private pushFromGates(
    x: number,
    z: number,
    y: number,
    lift = STEP_HEIGHT,
    height = HEIGHT,
  ): { x: number; z: number } | null {
    let sumX = 0;
    let sumZ = 0;
    let pushed = false;
    for (const list of [this.bodies, this.props])
      for (const b of list) {
        if (y + height < b.y0 || y + lift > b.y1) continue;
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
      if (y + height < s.y0 || y + lift > s.y1) continue;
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

  raycast(
    origin: Vector3,
    dir: Vector3,
    far: number,
    sightOnly = false,
    // A gate the ray passes through (the car somebody is getting out of).
    ignore: string | null = null,
  ): RayHit | null {
    _ray.origin.copy(origin);
    _ray.direction.copy(dir).normalize();
    const hit = (sightOnly ? this.sight : this.bvh).raycastFirst(_ray, DoubleSide, 0, far);
    let best: RayHit | null = hit ? { distance: hit.distance, point: hit.point.clone() } : null;
    for (const g of this.gates.values()) {
      if (!g.closed || g.id === ignore) continue;
      // (a car that moves is a gate too, and hides nothing: you look over it, and the camera does
      // not jump at it)
      if (sightOnly && !SIGHT_TAGS.has(g.solid.tag)) continue;
      const d = rayBoxDistance(origin, _ray.direction, g.solid);
      if (d !== null && d <= far && (best === null || d < best.distance)) {
        best = { distance: d, point: origin.clone().addScaledVector(_ray.direction, d) };
      }
    }
    return best;
  }

  /** Is the straight line between two points free of walls? */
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
