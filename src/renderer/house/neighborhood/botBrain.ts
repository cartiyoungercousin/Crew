// The scripted mind of a bot resident (Crew House bot street)

import { REPAIR_BEANS, type Damage, type DamageKind } from '@shared/home/botsDamage';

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

export const BRAIN = {
  walkSpeed: 1.7,
  repairSeconds: 5.5,
  tumbleSeconds: 0.7,
  downSeconds: 1.4,
  getUpSeconds: 0.9,
  stumbleMin: 2.2,
  saySeconds: 1.8,
  /** Seconds before a resident says "Hey!" again */
  heyEvery: 3.5,
  /** how far from a wall the repairer stands */
  standoff: 1.0,
} as const;

export type BrainPhase = 'activity' | 'goto' | 'repair' | 'return' | 'tumble' | 'down' | 'getup';

export interface TripItem {
  id: string;
  kind: DamageKind;
  at: Vec2;
  // The heading to face the damage (radians, 0 = +z).
  face: number;
}

export interface Brain {
  phase: BrainPhase;
  x: number;
  z: number;
  yaw: number;
  t: number;
  home: { x: number; z: number; yaw: number };
  route: Vec2[];
  trip: TripItem[];
  /** Beans (pretend) spent on this trip so far */
  spent: number;
  resume: 'activity' | 'goto' | 'return';
  slide: Vec2;
  say: { text: string; left: number } | null;
  heyIn: number;
  /** 0 standing .. 1 flat on the lawn (the renderer lays the body down by this) */
  fallen: number;
  job: number;
}

export function newBrain(home: { x: number; z: number; yaw: number }): Brain {
  return {
    phase: 'activity',
    x: home.x,
    z: home.z,
    yaw: (home.yaw * Math.PI) / 180,
    t: 0,
    home: { ...home },
    route: [],
    trip: [],
    spent: 0,
    resume: 'activity',
    slide: { x: 0, z: 0 },
    say: null,
    heyIn: 0,
    fallen: 0,
    job: 0,
  };
}

function segCross(a: Vec2, b: Vec2, r: Rect): boolean {
  // does the open segment pass through the rectangle's interior? (slab test, strict)
  let t0 = 0;
  let t1 = 1;
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  for (const [o, d, lo, hi] of [
    [a.x, dx, r.minX, r.maxX],
    [a.z, dz, r.minZ, r.maxZ],
  ] as const) {
    if (Math.abs(d) < 1e-9) {
      if (o <= lo + 1e-6 || o >= hi - 1e-6) return false;
    } else {
      let p = (lo - o) / d;
      let q = (hi - o) / d;
      if (p > q) [p, q] = [q, p];
      t0 = Math.max(t0, p);
      t1 = Math.min(t1, q);
      if (t0 >= t1 - 1e-6) return false;
    }
  }
  return true;
}

export function routeAround(from: Vec2, to: Vec2, rect: Rect, margin = 0.9): Vec2[] {
  const e: Rect = {
    minX: rect.minX - margin,
    maxX: rect.maxX + margin,
    minZ: rect.minZ - margin,
    maxZ: rect.maxZ + margin,
  };
  if (!segCross(from, to, e)) return [to];
  const nodes: Vec2[] = [
    from,
    to,
    { x: e.minX, z: e.minZ },
    { x: e.maxX, z: e.minZ },
    { x: e.maxX, z: e.maxZ },
    { x: e.minX, z: e.maxZ },
  ];
  const dist = (a: Vec2, b: Vec2): number => Math.hypot(a.x - b.x, a.z - b.z);
  const best = nodes.map(() => Infinity);
  const prev = nodes.map(() => -1);
  const done = nodes.map(() => false);
  best[0] = 0;
  for (let k = 0; k < nodes.length; k++) {
    let u = -1;
    for (let i = 0; i < nodes.length; i++)
      if (!done[i] && (u < 0 || (best[i] as number) < (best[u] as number))) u = i;
    if (u < 0 || best[u] === Infinity) break;
    done[u] = true;
    for (let v = 0; v < nodes.length; v++) {
      if (done[v]) continue;
      const a = nodes[u] as Vec2;
      const b = nodes[v] as Vec2;
      if (segCross(a, b, e)) continue;
      const d = (best[u] as number) + dist(a, b);
      if (d < (best[v] as number)) {
        best[v] = d;
        prev[v] = u;
      }
    }
  }
  if (prev[1] === -1) return [to];
  const path: Vec2[] = [];
  for (let v = 1; v !== 0 && v !== -1; v = prev[v] as number) path.unshift(nodes[v] as Vec2);
  return path;
}

export function pushOutOfRect(p: Vec2, rect: Rect, margin = 0.5): Vec2 {
  const e = {
    minX: rect.minX - margin,
    maxX: rect.maxX + margin,
    minZ: rect.minZ - margin,
    maxZ: rect.maxZ + margin,
  };
  if (p.x <= e.minX || p.x >= e.maxX || p.z <= e.minZ || p.z >= e.maxZ) return p;
  const l = p.x - e.minX;
  const r = e.maxX - p.x;
  const t = p.z - e.minZ;
  const b = e.maxZ - p.z;
  const m = Math.min(l, r, t, b);
  if (m === l) return { x: e.minX, z: p.z };
  if (m === r) return { x: e.maxX, z: p.z };
  if (m === t) return { x: p.x, z: e.minZ };
  return { x: p.x, z: e.maxZ };
}

/** Where a repairer stands for a piece of damage, and the way it faces */
export function standoffFor(d: Pick<Damage, 'x' | 'z' | 'nx' | 'ny' | 'nz'>): {
  at: Vec2;
  face: number;
} {
  if (d.ny > 0.5) return { at: { x: d.x, z: d.z - 0.95 }, face: 0 };
  const len = Math.hypot(d.nx, d.nz) || 1;
  const nx = d.nx / len;
  const nz = d.nz / len;
  return {
    at: { x: d.x + nx * BRAIN.standoff, z: d.z + nz * BRAIN.standoff },
    face: Math.atan2(-nx, -nz),
  };
}

export function tripItems(list: readonly Damage[]): TripItem[] {
  return list.map((d) => {
    const s = standoffFor(d);
    return { id: d.id, kind: d.kind, at: s.at, face: s.face };
  });
}

export interface BrainInput {
  dt: number;
  /** The house's footprint to walk round (null: nothing in the way) */
  footprint: Rect | null;
  lot: Rect;
  startTrip: readonly TripItem[] | null;
  hit: { dx: number; dz: number; mag: number } | null;
  // A spray hissed close by: a "Hey!".
  poke: boolean;
}

export interface BrainOutput {
  state: Brain;
  // Damage whose repair job finished this step: remove it.
  repaired: string[];
  tripEnded: { beans: number } | null;
  cue: 'thump' | null;
}

function turn(from: number, to: number, maxStep: number): number {
  let d = (to - from) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return Math.abs(d) <= maxStep ? to : from + Math.sign(d) * maxStep;
}

function walk(s: Brain, to: Vec2, dt: number): number {
  const dx = to.x - s.x;
  const dz = to.z - s.z;
  const d = Math.hypot(dx, dz);
  if (d > 1e-6) s.yaw = turn(s.yaw, Math.atan2(dx, dz), dt * 8);
  const step = Math.min(d, BRAIN.walkSpeed * dt);
  if (d > 1e-6) {
    s.x += (dx / d) * step;
    s.z += (dz / d) * step;
  }
  return d - step;
}

function clampTo(p: Vec2, lot: Rect): Vec2 {
  return {
    x: Math.max(lot.minX + 0.4, Math.min(lot.maxX - 0.4, p.x)),
    z: Math.max(lot.minZ + 0.4, Math.min(lot.maxZ - 0.4, p.z)),
  };
}

export function stepBrain(prev: Brain, input: BrainInput): BrainOutput {
  const s: Brain = { ...prev, route: [...prev.route], trip: [...prev.trip] };
  const { dt } = input;
  const out: BrainOutput = { state: s, repaired: [], tripEnded: null, cue: null };
  s.t += dt;
  s.heyIn = Math.max(0, s.heyIn - dt);
  if (s.say) {
    s.say = { ...s.say, left: s.say.left - dt };
    if (s.say.left <= 0) s.say = null;
  }
  const speak = (text: string): void => {
    s.say = { text, left: BRAIN.saySeconds };
  };

  // a blast: knocked over, whatever it was doing (a repair trip carries on afterwards)
  const standing = s.phase !== 'tumble' && s.phase !== 'down' && s.phase !== 'getup';
  if (input.hit && input.hit.mag >= BRAIN.stumbleMin && standing) {
    s.resume = s.phase === 'repair' ? 'goto' : (s.phase as 'activity' | 'goto' | 'return');
    s.phase = 'tumble';
    s.t = 0;
    s.slide = { x: input.hit.dx * input.hit.mag * 0.32, z: input.hit.dz * input.hit.mag * 0.32 };
    s.yaw = Math.atan2(-input.hit.dx, -input.hit.dz);
    speak('Whoa!');
    out.cue = 'thump';
    return out;
  }
  if ((input.poke || (input.hit && input.hit.mag > 0.4)) && standing && s.heyIn <= 0) {
    speak('Hey!');
    s.heyIn = BRAIN.heyEvery;
  }

  const route = (to: Vec2): void => {
    s.route = input.footprint ? routeAround({ x: s.x, z: s.z }, to, input.footprint) : [to];
  };

  switch (s.phase) {
    case 'activity': {
      s.fallen = 0;
      if (input.startTrip && input.startTrip.length > 0) {
        s.trip = [...input.startTrip];
        s.spent = 0;
        s.phase = 'goto';
        s.t = 0;
        route((s.trip[0] as TripItem).at);
      }
      break;
    }
    case 'goto': {
      const item = s.trip[0];
      if (!item) {
        s.phase = 'return';
        route({ x: s.home.x, z: s.home.z });
        break;
      }
      if (s.route.length === 0) route(item.at);
      const next = s.route[0] as Vec2;
      if (walk(s, next, dt) <= 0.02) s.route.shift();
      if (s.route.length === 0) {
        s.phase = 'repair';
        s.t = 0;
        s.job = 0;
        s.yaw = item.face;
      }
      break;
    }
    case 'repair': {
      const item = s.trip[0];
      if (!item) {
        s.phase = 'return';
        route({ x: s.home.x, z: s.home.z });
        break;
      }
      const len = BRAIN.repairSeconds;
      s.yaw = turn(s.yaw, item.face, dt * 6);
      s.job = Math.min(1, s.t / len);
      if (s.t >= len) {
        out.repaired.push(item.id);
        s.spent += REPAIR_BEANS[item.kind];
        s.trip.shift();
        s.job = 0;
        s.t = 0;
        const more = s.trip[0];
        if (more) {
          s.phase = 'goto';
          route(more.at);
        } else {
          s.phase = 'return';
          out.tripEnded = { beans: s.spent };
          route({ x: s.home.x, z: s.home.z });
        }
      }
      break;
    }
    case 'return': {
      if (s.route.length === 0) route({ x: s.home.x, z: s.home.z });
      const next = s.route[0] as Vec2;
      if (walk(s, next, dt) <= 0.02) s.route.shift();
      if (s.route.length === 0) {
        s.phase = 'activity';
        s.t = 0;
        s.yaw = turn(s.yaw, (s.home.yaw * Math.PI) / 180, 10);
        s.x = s.home.x;
        s.z = s.home.z;
      } else if (input.startTrip && input.startTrip.length > 0) {
        // new damage while walking home: turn round
        s.trip = [...input.startTrip];
        s.spent = 0;
        s.phase = 'goto';
        s.t = 0;
        route((s.trip[0] as TripItem).at);
      }
      break;
    }
    case 'tumble': {
      const k = Math.min(1, s.t / BRAIN.tumbleSeconds);
      s.fallen = Math.min(1, k * 2.2);
      const decay = Math.max(0, 1 - k);
      let p: Vec2 = { x: s.x + s.slide.x * decay * dt, z: s.z + s.slide.z * decay * dt };
      if (input.footprint) p = pushOutOfRect(p, input.footprint, 0.35);
      p = clampTo(p, input.lot);
      s.x = p.x;
      s.z = p.z;
      if (s.t >= BRAIN.tumbleSeconds) {
        s.phase = 'down';
        s.t = 0;
        s.fallen = 1;
      }
      break;
    }
    case 'down': {
      s.fallen = 1;
      if (s.t >= BRAIN.downSeconds) {
        s.phase = 'getup';
        s.t = 0;
      }
      break;
    }
    case 'getup': {
      s.fallen = Math.max(0, 1 - s.t / BRAIN.getUpSeconds);
      if (s.t >= BRAIN.getUpSeconds) {
        s.fallen = 0;
        s.t = 0;
        s.route = [];
        if (s.resume === 'activity') {
          // walk back to the job, so nobody carries on from where they landed
          s.phase = 'return';
          route({ x: s.home.x, z: s.home.z });
        } else {
          s.phase = s.resume;
          if (s.phase === 'goto' && !s.trip[0]) s.phase = 'return';
        }
      }
      break;
    }
  }
  return out;
}
