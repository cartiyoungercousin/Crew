// rays for the street toys (Crew House): what the spray can's stencil lands on

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export type SolidTag = 'wall' | 'garage' | 'fence' | 'car' | 'owner' | 'prop';

export interface HitSolid {
  x: number;
  z: number;
  hx: number;
  hz: number;
  yaw: number;
  y0: number;
  y1: number;
  tag: SolidTag;
  /** The bot house it belongs to (null for the user's house and the street) */
  house: string | null;
}

export interface Hit {
  // distance along the ray.
  t: number;
  point: Vec3;
  // Outward unit normal in world space.
  normal: Vec3;
  kind: 'solid' | 'ground' | 'target';
  solid?: HitSolid;
  targetId?: string;
}

export interface Target {
  id: string;
  x: number;
  z: number;
  y0: number;
  y1: number;
  r: number;
}

export function rayBox(o: Vec3, d: Vec3, maxT: number, s: HitSolid): Hit | null {
  const c = Math.cos(s.yaw);
  const sn = Math.sin(s.yaw);
  // to the box's frame: rotate by -yaw about y
  const ox = o.x - s.x;
  const oz = o.z - s.z;
  const lox = ox * c - oz * sn;
  const loz = ox * sn + oz * c;
  const ldx = d.x * c - d.z * sn;
  const ldz = d.x * sn + d.z * c;
  let t0 = 0;
  let t1 = maxT;
  let axis = -1;
  let sign = 0;
  const slab = (origin: number, dir: number, lo: number, hi: number, ax: number): boolean => {
    if (Math.abs(dir) < 1e-9) return origin >= lo && origin <= hi;
    let a = (lo - origin) / dir;
    let b = (hi - origin) / dir;
    let sa = -1;
    if (a > b) {
      [a, b] = [b, a];
      sa = 1;
    }
    if (a > t0) {
      t0 = a;
      axis = ax;
      sign = sa;
    }
    t1 = Math.min(t1, b);
    return t0 <= t1;
  };
  if (!slab(lox, ldx, -s.hx, s.hx, 0)) return null;
  if (!slab(o.y, d.y, s.y0, s.y1, 1)) return null;
  if (!slab(loz, ldz, -s.hz, s.hz, 2)) return null;
  if (axis < 0 || t0 > maxT) return null; // started inside the box: no face to hit
  // the normal in the box frame, then back to the world
  const ln = { x: axis === 0 ? sign : 0, y: axis === 1 ? sign : 0, z: axis === 2 ? sign : 0 };
  const nx = ln.x * c + ln.z * sn;
  const nz = -ln.x * sn + ln.z * c;
  return {
    t: t0,
    point: { x: o.x + d.x * t0, y: o.y + d.y * t0, z: o.z + d.z * t0 },
    normal: { x: nx, y: ln.y, z: nz },
    kind: 'solid',
    solid: s,
  };
}

export function rayGround(o: Vec3, d: Vec3, maxT: number, groundY: number): Hit | null {
  if (d.y >= -1e-9 || o.y < groundY) return null;
  const t = (groundY - o.y) / d.y;
  if (t < 0 || t > maxT) return null;
  return {
    t,
    point: { x: o.x + d.x * t, y: groundY, z: o.z + d.z * t },
    normal: { x: 0, y: 1, z: 0 },
    kind: 'ground',
  };
}

export function rayTarget(o: Vec3, d: Vec3, maxT: number, tg: Target): Hit | null {
  const px = o.x - tg.x;
  const pz = o.z - tg.z;
  const a = d.x * d.x + d.z * d.z;
  let t0: number;
  let t1: number;
  if (a < 1e-9) {
    if (px * px + pz * pz > tg.r * tg.r) return null;
    t0 = 0;
    t1 = maxT;
  } else {
    const b = 2 * (px * d.x + pz * d.z);
    const cc = px * px + pz * pz - tg.r * tg.r;
    const disc = b * b - 4 * a * cc;
    if (disc < 0) return null;
    const sq = Math.sqrt(disc);
    t0 = (-b - sq) / (2 * a);
    t1 = (-b + sq) / (2 * a);
  }
  if (Math.abs(d.y) < 1e-9) {
    if (o.y < tg.y0 || o.y > tg.y1) return null;
  } else {
    const ya = (tg.y0 - o.y) / d.y;
    const yb = (tg.y1 - o.y) / d.y;
    t0 = Math.max(t0, Math.min(ya, yb));
    t1 = Math.min(t1, Math.max(ya, yb));
  }
  if (t1 < Math.max(t0, 0) || t0 > maxT) return null;
  const t = Math.max(t0, 0);
  const point = { x: o.x + d.x * t, y: o.y + d.y * t, z: o.z + d.z * t };
  const nx = point.x - tg.x;
  const nz = point.z - tg.z;
  const len = Math.hypot(nx, nz) || 1;
  return {
    t,
    point,
    normal: { x: nx / len, y: 0, z: nz / len },
    kind: 'target',
    targetId: tg.id,
  };
}

export interface World {
  solids: readonly HitSolid[];
  targets?: readonly Target[];
  groundY: number;
}

export function castRay(o: Vec3, d: Vec3, maxT: number, w: World): Hit | null {
  let best: Hit | null = null;
  const consider = (h: Hit | null): void => {
    if (!h) return;
    if (!best || h.t < best.t - 1e-6 || (Math.abs(h.t - best.t) <= 1e-6 && rank(h) > rank(best)))
      best = h;
  };
  for (const s of w.solids) consider(rayBox(o, d, maxT, s));
  consider(rayGround(o, d, maxT, w.groundY));
  for (const t of w.targets ?? []) consider(rayTarget(o, d, maxT, t));
  return best;
}

function rank(h: Hit): number {
  return h.kind === 'solid' && h.solid?.tag === 'garage' ? 2 : h.kind === 'target' ? 3 : 1;
}

/** A wall a spray can paint */
export function sprayable(h: Hit | null): h is Hit & { solid: HitSolid } {
  if (!h || h.kind !== 'solid' || !h.solid) return false;
  if (h.solid.house === null) return false;
  if (h.solid.tag !== 'wall' && h.solid.tag !== 'garage' && h.solid.tag !== 'fence') return false;
  return Math.abs(h.normal.y) < 0.3;
}
