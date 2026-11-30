// What the center of the screen points at (Crew House C6)

export type InteractKind =
  | 'agent'
  | 'approval'
  | 'seat'
  | 'bed'
  | 'station'
  | 'door'
  | 'elevatorCall'
  | 'elevatorPanel'
  | 'upgrade'
  | 'board'
  | 'mailbox'
  | 'lamp'
  | 'record'
  | 'fixture'
  | 'ball'
  | 'gadget'
  | 'gate';

export type Shape =
  | { kind: 'cyl'; x: number; z: number; r: number; y0: number; y1: number }
  | {
      kind: 'box';
      x: number;
      z: number;
      hx: number;
      hz: number;
      yaw: number;
      y0: number;
      y1: number;
    };

export interface Target {
  id: string;
  kind: InteractKind;
  label: string;
  shape: Shape;
  priority: number;
  ref: string | number;
  reach?: number;
}

export const REACH = 2.5;
// An aim a little off still counts: shapes are grown by this much.
const AIM_SLACK = 0.12;

export interface Ray {
  ox: number;
  oy: number;
  oz: number;
  dx: number;
  dy: number;
  dz: number;
}

/** distance along the ray to a vertical cylinder (a person), or null */
function rayCylinder(r: Ray, s: Extract<Shape, { kind: 'cyl' }>): number | null {
  const rad = s.r + AIM_SLACK;
  const px = r.ox - s.x;
  const pz = r.oz - s.z;
  const a = r.dx * r.dx + r.dz * r.dz;
  let t0: number;
  let t1: number;
  if (a < 1e-9) {
    // looking straight up or down: inside the circle or never
    if (px * px + pz * pz > rad * rad) return null;
    t0 = 0;
    t1 = Infinity;
  } else {
    const b = 2 * (px * r.dx + pz * r.dz);
    const c = px * px + pz * pz - rad * rad;
    const disc = b * b - 4 * a * c;
    if (disc < 0) return null;
    const sq = Math.sqrt(disc);
    t0 = (-b - sq) / (2 * a);
    t1 = (-b + sq) / (2 * a);
  }
  // clip to the height range
  if (Math.abs(r.dy) < 1e-9) {
    if (r.oy < s.y0 - AIM_SLACK || r.oy > s.y1 + AIM_SLACK) return null;
  } else {
    const ya = (s.y0 - AIM_SLACK - r.oy) / r.dy;
    const yb = (s.y1 + AIM_SLACK - r.oy) / r.dy;
    t0 = Math.max(t0, Math.min(ya, yb));
    t1 = Math.min(t1, Math.max(ya, yb));
  }
  if (t1 < Math.max(t0, 0)) return null;
  return Math.max(t0, 0);
}

function rayBox(r: Ray, s: Extract<Shape, { kind: 'box' }>): number | null {
  const c = Math.cos(s.yaw);
  const sn = Math.sin(s.yaw);
  const ox = r.ox - s.x;
  const oz = r.oz - s.z;
  const lox = ox * c - oz * sn;
  const loz = ox * sn + oz * c;
  const ldx = r.dx * c - r.dz * sn;
  const ldz = r.dx * sn + r.dz * c;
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
  if (!slab(lox, ldx, -s.hx - AIM_SLACK, s.hx + AIM_SLACK)) return null;
  if (!slab(loz, ldz, -s.hz - AIM_SLACK, s.hz + AIM_SLACK)) return null;
  if (!slab(r.oy, r.dy, s.y0 - AIM_SLACK, s.y1 + AIM_SLACK)) return null;
  return t0;
}

export function rayShapeDistance(ray: Ray, shape: Shape): number | null {
  return shape.kind === 'cyl' ? rayCylinder(ray, shape) : rayBox(ray, shape);
}

export interface Picked {
  target: Target;
  distance: number;
}

export function pickTarget(
  ray: Ray,
  targets: readonly Target[],
  blocked: (distance: number) => boolean = () => false,
  reach = REACH,
): Picked | null {
  let best: Picked | null = null;
  let bestScore = Infinity;
  for (const target of targets) {
    const d = rayShapeDistance(ray, target.shape);
    if (d === null || d > (target.reach ?? reach)) continue;
    if (blocked(d)) continue;
    const score = d - target.priority * 0.2;
    if (score < bestScore) {
      bestScore = score;
      best = { target, distance: d };
    }
  }
  return best;
}

// The prompt the HUD draws: the key and what it does.
export function promptOf(target: Target): { key: string; text: string } {
  return { key: 'E', text: target.label };
}

export function agentLabel(name: string, waiting: boolean): string {
  return waiting ? 'Allow / Deny' : `Talk to ${name}`;
}

export interface SpotLike {
  index: number;
  kind: 'work' | 'station' | 'bed' | 'sofa';
  at: { x: number; z: number };
  activity?: string;
}

export function spotLabel(spot: SpotLike): { kind: InteractKind; label: string } {
  if (spot.kind === 'bed') return { kind: 'bed', label: 'Lie down' };
  if (spot.kind === 'station') {
    const what: Record<string, string> = {
      pool: 'Play pool',
      pingpong: 'Play ping-pong',
      arcade: 'Play arcade',
      console: 'Play console',
      reading: 'Read',
      basketball: 'Shoot hoops',
      garden: 'Tend the garden',
      swim: 'Swim',
      sunbathe: 'Sunbathe',
    };
    return { kind: 'station', label: what[spot.activity ?? ''] ?? 'Use' };
  }
  return { kind: 'seat', label: 'Sit' };
}

// Of the free spots of one item, the one nearest the point being looked at.
export function nearestSpot<T extends SpotLike>(
  spots: readonly T[],
  free: (spot: T) => boolean,
  x: number,
  z: number,
): T | null {
  let best: T | null = null;
  let bestD = Infinity;
  for (const s of spots) {
    if (!free(s)) continue;
    const d = Math.hypot(s.at.x - x, s.at.z - z);
    if (d < bestD) {
      bestD = d;
      best = s;
    }
  }
  return best;
}
