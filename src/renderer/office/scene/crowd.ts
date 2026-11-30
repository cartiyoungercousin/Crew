import type { NavGrid, Vec2 } from './navGrid';
import { Pathfinder, type PathResult } from './pathfinding';

export type WalkState = 'idle' | 'walking' | 'running' | 'arrived';

export interface CrowdOptions {
  walkSpeed?: number;
  runSpeed?: number;
  walkDistance?: number;
  runDistance?: number;
  acceleration?: number;
  deceleration?: number;
  /** Radians/s. Default 10. */
  turnRate?: number;
  maxSubstep?: number;
  // Walker radius used when add() does not give one. Defaults to the grid's agent radius.
  defaultRadius?: number;
}

export interface AddWalkerOptions {
  radius?: number;
  // Higher wins right of way. Ties go to whoever was added first. Default 0.
  priority?: number;
  yaw?: number;
}

export interface PlanOptions {
  // change the walker's priority from now on.
  priority?: number;
  brisk?: boolean;
  leisurely?: boolean;
}

// What the renderer reads each frame. The objects are live: copy values if you keep them.
export interface WalkerState {
  readonly id: string;
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly speed: number;
  readonly state: WalkState;
  readonly waiting: boolean;
  // True only in the step() call during which the walker arrived.
  readonly justArrived: boolean;
  readonly remaining: number;
  readonly radius: number;
  readonly priority: number;
}

const TWO_PI = Math.PI * 2;
const AVOID_RANGE = 0.7;
const MIN_END_SPEED = 0.35;
const RUN_ON = 2.0;
const RUN_OFF = 1.7;
const ARRIVE_EPS = 1e-4;
const MAX_STEER = 2.5;
const REPLAN_WAIT = 0.9;
const REPLAN_COOLDOWN = 1.0;
const YIELD_WAIT = 1.6;
const YIELD_ESCALATE = 1.5;
const YIELD_COOLDOWN = 1.0;
/** A yield walk that makes no progress for this long is abandoned */
const YIELD_STALL = 2.5;
/** A yielder waits at least this long in its pocket, at most HOLD_MAX */
const HOLD_MIN = 0.8;
const HOLD_MAX = 4.0;
// Walkers further than this from the one they yielded to count as clear of it.
const HOLD_CLEAR = 0.7;
const POCKET_HOPS = 36;
const POCKET_MARGINS = [0.1, -0.1, -0.22];
const MAX_YIELDS = 8;
const GIVE_UP_WAIT = 14;
const ANCHOR_RADIUS = 0.5;
const ASIDE_WAIT = 1.0;
const ASIDE_COOLDOWN = 2.0;
const ASIDE_SPEED = 1.0;
const NUDGE_SPEED = 0.8;

function shortestAngle(from: number, to: number): number {
  let d = (to - from) % TWO_PI;
  if (d > Math.PI) d -= TWO_PI;
  if (d <= -Math.PI) d += TWO_PI;
  return d;
}

function turnToward(current: number, target: number, maxStep: number): number {
  const d = shortestAngle(current, target);
  return Math.abs(d) <= maxStep ? target : current + Math.sign(d) * maxStep;
}

export function cruiseSpeed(distance: number, opts: CrowdOptions = {}): number {
  const walk = opts.walkSpeed ?? 1.4;
  const run = opts.runSpeed ?? 3.0;
  const d0 = opts.walkDistance ?? 3;
  const d1 = opts.runDistance ?? 10;
  if (distance <= d0) return walk;
  if (distance >= d1) return run;
  return walk + ((run - walk) * (distance - d0)) / (d1 - d0);
}

class Walker implements WalkerState {
  x = 0;
  z = 0;
  yaw = 0;
  speed = 0;
  state: WalkState = 'idle';
  waiting = false;
  justArrived = false;
  remaining = 0;
  keepArrivedFlag = false;
  running = false;
  // Route
  route: Vec2[] | null = null;
  next = 1;
  // suffix[i] = length of the route from waypoint i to its end.
  suffix: number[] = [];
  target: Vec2 = { x: 0, z: 0 };
  cruise = 0;
  // Bookkeeping for avoidance.
  stallTime = 0;
  bestRemaining = Infinity;
  deviated = false;
  lastReplan = -Infinity;
  blocker: Walker | null = null;
  blockedAt = -Infinity;
  // Yielding (deadlock resolution): walking back to a pocket, then waiting in it.
  yielding = false;
  holding = false;
  holdFor: Walker | null = null;
  holdUntil = 0;
  holdMax = 0;
  lastYield = -Infinity;
  yieldCount = 0;
  anchorX = 0;
  anchorZ = 0;
  anchorTime = 0;
  /** Standing walkers only: a short slide out of somebody's way (waypoints and progress) */
  aside: Vec2[] | null = null;
  asideIdx = 0;
  asideBlocked = 0;
  lastAside = -Infinity;
  pinned = false;

  constructor(
    readonly id: string,
    readonly index: number,
    readonly radius: number,
    public priority: number,
  ) {}
}

export class Crowd {
  time = 0;
  private readonly opts: Required<CrowdOptions>;
  private readonly pathfinder: Pathfinder;
  private readonly walkers = new Map<string, Walker>();
  private list: Walker[] = [];
  private order: Walker[] = [];
  private orderDirty = true;
  private nextIndex = 0;
  private readonly costs: Float32Array;
  private readonly danger: Float32Array;
  private readonly keepOut: Uint8Array;
  // Counters for tests and diagnostics.
  readonly stats = { yields: 0, asides: 0, gaveUp: 0 };

  constructor(
    readonly grid: NavGrid,
    opts: CrowdOptions = {},
  ) {
    this.opts = {
      walkSpeed: opts.walkSpeed ?? 1.4,
      runSpeed: opts.runSpeed ?? 3.0,
      walkDistance: opts.walkDistance ?? 3,
      runDistance: opts.runDistance ?? 10,
      acceleration: opts.acceleration ?? 5,
      deceleration: opts.deceleration ?? 6,
      turnRate: opts.turnRate ?? 10,
      maxSubstep: opts.maxSubstep ?? 1 / 30,
      defaultRadius: opts.defaultRadius ?? grid.agentRadius,
    };
    this.pathfinder = new Pathfinder(grid);
    this.costs = new Float32Array(grid.cols * grid.rows);
    this.danger = new Float32Array(grid.cols * grid.rows);
    this.keepOut = new Uint8Array(grid.cols * grid.rows);
  }

  // Add a walker standing at `pos`. Adding an existing id throws.
  add(id: string, pos: Vec2, opts: AddWalkerOptions = {}): WalkerState {
    if (this.walkers.has(id)) throw new Error(`Crowd: walker "${id}" already exists`);
    const w = new Walker(
      id,
      this.nextIndex++,
      opts.radius ?? this.opts.defaultRadius,
      opts.priority ?? 0,
    );
    w.x = pos.x;
    w.z = pos.z;
    w.yaw = opts.yaw ?? 0;
    this.walkers.set(id, w);
    this.list.push(w);
    this.orderDirty = true;
    return w;
  }

  remove(id: string): void {
    const w = this.walkers.get(id);
    if (!w) return;
    this.walkers.delete(id);
    this.list = this.list.filter((o) => o !== w);
    this.orderDirty = true;
  }

  has(id: string): boolean {
    return this.walkers.has(id);
  }

  get(id: string): WalkerState | undefined {
    return this.walkers.get(id);
  }

  all(): readonly WalkerState[] {
    return this.list;
  }

  teleport(id: string, pos: Vec2, yaw?: number): void {
    const w = this.require(id);
    w.x = pos.x;
    w.z = pos.z;
    if (yaw !== undefined) w.yaw = yaw;
    w.aside = null;
    this.stop(w, 'idle');
  }

  setPriority(id: string, priority: number): void {
    this.require(id).priority = priority;
    this.orderDirty = true;
  }

  setPinned(id: string, pinned: boolean): void {
    this.require(id).pinned = pinned;
  }

  cancel(id: string): void {
    this.stop(this.require(id), 'idle');
  }

  plan(id: string, to: Vec2, opts: PlanOptions = {}): PathResult {
    const w = this.require(id);
    if (opts.priority !== undefined) this.setPriority(id, opts.priority);
    w.target = { x: to.x, z: to.z };
    const result = this.route(w);
    if (!result.found || result.waypoints.length < 2 || result.length < 1e-3) {
      // Nowhere to go (already there, or boxed in): report arrival without walking
      const end = result.waypoints[result.waypoints.length - 1];
      if (result.found && result.reachedTarget) {
        this.settle(w, end);
      }
      this.stop(w, 'arrived');
      w.justArrived = true;
      w.keepArrivedFlag = true;
      return result;
    }
    w.cruise = cruiseSpeed(
      result.length,
      opts.brisk
        ? { ...this.opts, walkDistance: 1.0, runDistance: 5 }
        : opts.leisurely
          ? { ...this.opts, walkDistance: Infinity }
          : this.opts,
    );
    w.state = 'walking';
    w.running = false;
    w.stallTime = 0;
    w.waiting = false;
    w.lastReplan = this.time;
    w.yielding = false;
    w.holding = false;
    w.aside = null;
    w.yieldCount = 0;
    this.anchor(w);
    return result;
  }

  preview(id: string, to: Vec2): PathResult {
    const w = this.require(id);
    return this.pathfinder.find({ x: w.x, z: w.z }, to, { cost: this.buildCosts(w) });
  }

  private route(w: Walker): PathResult {
    const result = this.pathfinder.find({ x: w.x, z: w.z }, w.target, { cost: this.buildCosts(w) });
    this.setRoute(w, result.waypoints);
    return result;
  }

  private anchor(w: Walker): void {
    w.anchorX = w.x;
    w.anchorZ = w.z;
    w.anchorTime = this.time;
  }

  private jam(w: Walker): number {
    if (Math.hypot(w.x - w.anchorX, w.z - w.anchorZ) > ANCHOR_RADIUS) this.anchor(w);
    return Math.max(w.stallTime, this.time - w.anchorTime);
  }

  private setRoute(w: Walker, waypoints: Vec2[]): void {
    w.route = waypoints;
    w.next = 1;
    const sfx = new Array<number>(waypoints.length).fill(0);
    for (let i = waypoints.length - 2; i >= 0; i--) {
      const a = waypoints[i];
      const b = waypoints[i + 1];
      sfx[i] = sfx[i + 1] + Math.hypot(b.x - a.x, b.z - a.z);
    }
    w.suffix = sfx;
    w.remaining = sfx[0];
    w.bestRemaining = sfx[0];
    w.deviated = false;
  }

  private buildCosts(self: Walker): Float32Array {
    const { grid, costs } = this;
    costs.fill(0);
    const cs = grid.cellSize;
    const stamp = (x: number, z: number, radiusCells: number, value: number): void => {
      const c0 = Math.floor(x / cs);
      const r0 = Math.floor(z / cs);
      for (let r = r0 - radiusCells; r <= r0 + radiusCells; r++) {
        for (let c = c0 - radiusCells; c <= c0 + radiusCells; c++) {
          if (!grid.inBounds(c, r)) continue;
          const i = grid.cellIndex(c, r);
          if (costs[i] < value) costs[i] = value;
        }
      }
    };
    for (const o of this.list) {
      if (o === self) continue;
      const rc = Math.max(1, Math.ceil((self.radius + o.radius + 0.1) / cs));
      const moving = o.route !== null && !o.holding && o.state !== 'arrived' && o.state !== 'idle';
      stamp(o.x, o.z, rc, moving ? 5 : 8);
      if (moving && o.route) {
        // Walk the next ~6 cells of the other walker's route and reserve them
        let px = o.x;
        let pz = o.z;
        let budget = 6 * cs;
        for (let i = o.next; i < o.route.length && budget > 0; i++) {
          const q = o.route[i];
          const seg = Math.hypot(q.x - px, q.z - pz);
          if (seg < 1e-9) continue;
          const n = Math.max(1, Math.ceil(Math.min(seg, budget) / cs));
          for (let k = 1; k <= n; k++) {
            const t = Math.min(seg, budget) / seg / n;
            stamp(px + (q.x - px) * t * k, pz + (q.z - pz) * t * k, 1, 2);
          }
          budget -= seg;
          px = q.x;
          pz = q.z;
        }
      }
    }
    return costs;
  }

  step(dt: number): readonly WalkerState[] {
    for (const w of this.list) {
      if (w.keepArrivedFlag) w.keepArrivedFlag = false;
      else w.justArrived = false;
    }
    if (dt > 0) {
      const n = Math.max(1, Math.ceil(dt / this.opts.maxSubstep - 1e-9));
      const h = dt / n;
      for (let i = 0; i < n; i++) this.substep(h);
    }
    return this.list;
  }

  private substep(dt: number): void {
    this.time += dt;
    if (this.orderDirty) {
      this.order = [...this.list].sort((a, b) => b.priority - a.priority || a.index - b.index);
      this.orderDirty = false;
    }
    // Highest priority first
    for (const w of this.order) {
      if (w.aside) this.slideAside(w, dt);
      else if (w.route && (w.state === 'walking' || w.state === 'running')) this.advance(w, dt);
    }
  }

  private advance(w: Walker, dt: number): void {
    if (w.holding) {
      this.hold(w, dt);
      return;
    }
    const route = w.route!;
    const o = this.opts;
    // Standing on a seat (inside furniture's inflated footprint) or stepping onto one
    const offGrid = !this.grid.isWalkable({ x: w.x, z: w.z });

    // Skip waypoints we are already on.
    while (
      w.next < route.length - 1 &&
      Math.hypot(route[w.next].x - w.x, route[w.next].z - w.z) <= ARRIVE_EPS
    ) {
      w.next++;
    }
    const goal = route[w.next];
    const free = offGrid || !this.grid.isWalkable(goal);
    const gx = goal.x - w.x;
    const gz = goal.z - w.z;
    const dist = Math.hypot(gx, gz);
    const last = w.next === route.length - 1;
    const dx = dist > 1e-9 ? gx / dist : 0;
    const dz = dist > 1e-9 ? gz / dist : 0;
    w.remaining = dist + w.suffix[w.next];

    // Local avoidance: steer sideways, slow down near people.
    let steer = 0;
    let slow = 1;
    if (!free && dist > 1e-9) {
      const rx0 = dz; // "right-hand" side of the heading
      const rz0 = -dx;
      for (const b of this.list) {
        if (b === w) continue;
        const bx = b.x - w.x;
        const bz = b.z - w.z;
        const d = Math.hypot(bx, bz);
        const sumR = w.radius + b.radius;
        if (d > sumR + AVOID_RANGE) continue;
        if (bx * dx + bz * dz < 0.2 * d) continue;
        const bMoving = b.route !== null && !b.waiting && b.speed > 0.05;
        const outranks =
          b.priority > w.priority || (b.priority === w.priority && b.index < w.index);
        const weight = !bMoving || outranks ? 1 : 0.3;
        const closeness = Math.min(1, Math.max(0, (sumR + AVOID_RANGE - d) / AVOID_RANGE));
        const side = bx * rx0 + bz * rz0 > 0.03 ? -1 : 1; // pass on the side away from them
        steer += side * closeness * weight * 1.5;
        if (weight === 1 && bx * dx + bz * dz > 0) {
          slow = Math.min(slow, Math.max(0.25, (d - sumR) / 0.35));
        }
      }
    }
    steer = Math.max(-MAX_STEER, Math.min(MAX_STEER, steer));
    let vx = dx + steer * dz;
    let vz = dz - steer * dx;
    const vl = Math.hypot(vx, vz) || 1;
    vx /= vl;
    vz /= vl;

    // speed profile: accelerate to cruise, brake so we stop at the end of the route.
    const brake = Math.max(MIN_END_SPEED, Math.sqrt(2 * o.deceleration * w.remaining));
    const target = Math.min(w.cruise, brake) * slow;
    if (w.speed < target) w.speed = Math.min(target, w.speed + o.acceleration * dt);
    else w.speed = Math.max(target, w.speed - 2 * o.deceleration * dt);

    // Slow while still turning toward the heading, so characters do not slide sideways
    const heading = Math.atan2(vx, vz);
    const facing = Math.max(0.25, Math.cos(shortestAngle(w.yaw, heading)));
    let step = w.speed * dt * facing;
    // close enough to land on the waypoint this substep: snap onto it (no overshoot, no zigzag)
    const landing = step >= dist - 1e-9;
    if (landing) step = dist;

    // Candidate moves, best first
    const candidates: [number, number][] = [];
    if (landing) {
      candidates.push([w.x + gx, w.z + gz]);
    } else {
      candidates.push([w.x + vx * step, w.z + vz * step]);
      if (steer !== 0) {
        let mxv = dx - steer * dz;
        let mzv = dz + steer * dx;
        const ml = Math.hypot(mxv, mzv) || 1;
        mxv /= ml;
        mzv /= ml;
        candidates.push([w.x + mxv * step, w.z + mzv * step]);
        candidates.push([w.x + dx * step, w.z + dz * step]);
      }
    }
    let nx = w.x;
    let nz = w.z;
    let blocked = true;
    let blocker: Walker | null = null;
    for (const [cx, cz] of candidates) {
      if (!landing && !free && !this.grid.isWalkable({ x: cx, z: cz })) continue;
      const hit = this.violator(w, cx, cz);
      if (!hit) {
        nx = cx;
        nz = cz;
        blocked = false;
        break;
      }
      blocker ??= hit;
      if (landing) continue;
      // Slide: keep only the part of the move that does not push toward the blocker.
      let nxv = hit.x - w.x;
      let nzv = hit.z - w.z;
      const nl = Math.hypot(nxv, nzv) || 1;
      nxv /= nl;
      nzv /= nl;
      const mvx = cx - w.x;
      const mvz = cz - w.z;
      const along = mvx * nxv + mvz * nzv;
      const px = w.x + mvx - along * nxv;
      const pz = w.z + mvz - along * nzv;
      if (
        Math.hypot(px - w.x, pz - w.z) > 1e-9 &&
        (free || this.grid.isWalkable({ x: px, z: pz })) &&
        !this.violator(w, px, pz)
      ) {
        nx = px;
        nz = pz;
        blocked = false;
        break;
      }
    }
    if (blocked) w.speed = 0;
    if (blocker && blocker.route === null && w.stallTime > 0.5) this.nudge(blocker, w, dt);

    const mx = nx - w.x;
    const mz = nz - w.z;
    const moved = Math.hypot(mx, mz);
    if (moved > 1e-9) w.yaw = turnToward(w.yaw, Math.atan2(mx, mz), o.turnRate * dt);
    else if (blocked && dist > 1e-9) w.yaw = turnToward(w.yaw, Math.atan2(dx, dz), o.turnRate * dt);
    w.x = nx;
    w.z = nz;
    w.deviated = w.deviated || Math.abs(steer) > 0.05;
    if (blocker) {
      w.blocker = blocker;
      w.blockedAt = this.time;
    }

    // Waiting bookkeeping and recovery
    w.waiting = blocked || moved < 0.05 * dt;
    if (w.remaining < w.bestRemaining - 0.02) {
      w.bestRemaining = w.remaining;
      w.stallTime = 0;
    } else {
      w.stallTime += dt;
    }
    if (
      blocker &&
      !w.yielding &&
      w.remaining < 1.0 &&
      w.stallTime > 0.4 &&
      (blocker.route === null || blocker.priority > w.priority || w.stallTime > 1.2)
    ) {
      // Someone is standing at (or next to) our destination: stop short and call it arrived
      this.stop(w, 'arrived');
      w.justArrived = true;
      return;
    }
    if (w.yielding) {
      if (w.stallTime > YIELD_STALL) {
        // The way back is blocked as well: forget the pocket and plan the real trip again
        this.replan(w);
        return;
      }
    } else {
      const jam = this.jam(w);
      if (jam > GIVE_UP_WAIT || w.yieldCount >= MAX_YIELDS) {
        // Unreachable in practice: end the trip where it stands rather than ever pass through
        // anyone
        this.stats.gaveUp++;
        this.stop(w, 'arrived');
        w.justArrived = true;
        return;
      }
      const b = w.blocker;
      if (
        b &&
        b.route === null &&
        !b.aside &&
        !b.pinned &&
        !offGrid &&
        jam > ASIDE_WAIT &&
        this.time - w.blockedAt < 0.5 &&
        this.time - b.lastAside > ASIDE_COOLDOWN
      ) {
        this.stepAside(b);
      }
      if (this.shouldYield(w, offGrid, jam) && this.startYield(w)) return;
      if (w.stallTime > REPLAN_WAIT && this.time - w.lastReplan > REPLAN_COOLDOWN) {
        this.replan(w);
        return;
      }
    }

    // reached the waypoint?
    if (Math.hypot(goal.x - w.x, goal.z - w.z) <= ARRIVE_EPS) {
      if (last && w.yielding) {
        // Reached the pocket: wait here until whoever we made way for has passed
        this.settle(w, goal);
        w.yielding = false;
        w.holding = true;
        w.holdUntil = this.time + HOLD_MIN;
        w.holdMax = this.time + HOLD_MAX;
        w.speed = 0;
        w.waiting = true;
        return;
      }
      if (last) {
        this.settle(w, goal);
        this.stop(w, 'arrived');
        w.justArrived = true;
        return;
      }
      w.next++;
    } else if (w.deviated) {
      if (!this.grid.hasLineOfSight({ x: w.x, z: w.z }, goal)) {
        // we swerved around someone and can no longer see the next waypoint: plan again
        if (this.time - w.lastReplan > 0.25) this.replan(w);
        return;
      }
      if (steer === 0) w.deviated = false;
    }

    // Gait: hysteresis so the animation does not flicker around the threshold.
    w.running = w.running ? w.speed > RUN_OFF : w.speed > RUN_ON;
    w.state = w.running ? 'running' : 'walking';
  }

  // waiting in a pocket for the walker we yielded to to pass; then plan the real trip again.
  private hold(w: Walker, dt: number): void {
    w.speed = Math.max(0, w.speed - 2 * this.opts.deceleration * dt);
    w.waiting = true;
    const f = w.holdFor;
    const clear =
      !f ||
      !this.walkers.has(f.id) ||
      f.route === null ||
      Math.hypot(f.x - w.x, f.z - w.z) > w.radius + f.radius + HOLD_CLEAR;
    if ((this.time >= w.holdUntil && clear) || this.time >= w.holdMax) {
      this.anchor(w);
      this.replan(w);
    }
  }

  private shouldYield(w: Walker, offGrid: boolean, jam: number): boolean {
    const b = w.blocker;
    if (offGrid || !b || this.time - w.blockedAt > 0.5) return false;
    if (jam < YIELD_WAIT || this.time - w.lastYield < YIELD_COOLDOWN) return false;
    if (b.holding || b.route === null) {
      // Standing still: the nudge had its chance, now go around / back off.
      return jam > YIELD_WAIT + 1;
    }
    const outranked = b.priority > w.priority || (b.priority === w.priority && b.index < w.index);
    return outranked || jam > YIELD_WAIT + YIELD_ESCALATE;
  }

  private stepAside(b: Walker): void {
    b.lastAside = this.time;
    if (!this.grid.isWalkable({ x: b.x, z: b.z })) return; // a seated walker stays on its chair
    for (const margin of POCKET_MARGINS) {
      const pocket = this.findPocket(b, margin);
      if (!pocket) continue;
      const r = this.pathfinder.find({ x: b.x, z: b.z }, pocket, { cost: this.danger });
      if (r.found && r.waypoints.length >= 2 && r.length >= 1e-3) {
        b.aside = r.waypoints;
        b.asideIdx = 1;
        b.asideBlocked = 0;
        this.stats.asides++;
        return;
      }
    }
  }

  private slideAside(w: Walker, dt: number): void {
    const path = w.aside!;
    const goal = path[w.asideIdx];
    const gx = goal.x - w.x;
    const gz = goal.z - w.z;
    const dist = Math.hypot(gx, gz);
    const step = Math.min(dist, ASIDE_SPEED * dt);
    const nx = dist > 1e-9 ? w.x + (gx / dist) * step : w.x;
    const nz = dist > 1e-9 ? w.z + (gz / dist) * step : w.z;
    if (dist > 1e-9 && this.violator(w, nx, nz)) {
      w.asideBlocked += dt;
      if (w.asideBlocked > 1.0) w.aside = null;
      return;
    }
    w.x = nx;
    w.z = nz;
    if (dist - step <= 1e-9 && ++w.asideIdx >= path.length) w.aside = null;
  }

  private startYield(w: Walker): boolean {
    w.lastYield = this.time;
    const b = w.blocker;
    // Walkers jammed shoulder to shoulder leave no cell centre 0.1 clear of everybody
    let result: PathResult | null = null;
    for (const margin of POCKET_MARGINS) {
      const pocket = this.findPocket(w, margin);
      if (!pocket) continue;
      const r = this.pathfinder.find({ x: w.x, z: w.z }, pocket, { cost: this.danger });
      if (r.found && r.waypoints.length >= 2 && r.length >= 1e-3) {
        result = r;
        break;
      }
    }
    if (!result) return false;
    this.setRoute(w, result.waypoints);
    w.cruise = Math.min(w.cruise, this.opts.walkSpeed);
    w.yielding = true;
    w.holdFor = b;
    w.stallTime = 0;
    w.yieldCount++;
    this.anchor(w);
    this.stats.yields++;
    return true;
  }

  private findPocket(w: Walker, margin: number): Vec2 | null {
    const { grid, danger, keepOut } = this;
    const cs = grid.cellSize;
    danger.fill(0);
    keepOut.fill(0);
    const stampDisc = (x: number, z: number, r: number, apply: (i: number) => void): void => {
      const c0 = Math.floor((x - r) / cs);
      const c1 = Math.floor((x + r) / cs);
      const r0 = Math.floor((z - r) / cs);
      const r1 = Math.floor((z + r) / cs);
      for (let row = r0; row <= r1; row++) {
        for (let col = c0; col <= c1; col++) {
          if (!grid.inBounds(col, row)) continue;
          const dx = (col + 0.5) * cs - x;
          const dz = (row + 0.5) * cs - z;
          if (dx * dx + dz * dz <= r * r) apply(grid.cellIndex(col, row));
        }
      }
    };
    for (const o of this.list) {
      if (o === w) continue;
      const sumR = w.radius + o.radius;
      stampDisc(o.x, o.z, sumR + margin, (i) => (danger[i] = Infinity));
      stampDisc(o.x, o.z, sumR + 0.45, (i) => (keepOut[i] = 1));
      if (o.route !== null && !o.holding && (o.state === 'walking' || o.state === 'running')) {
        // the next ~10 cells of its route are its lane (the first few are off limits to cross)
        let px = o.x;
        let pz = o.z;
        let budget = 10 * cs;
        let walked = 0;
        for (let i = o.next; i < o.route.length && budget > 0; i++) {
          const q = o.route[i];
          const seg = Math.hypot(q.x - px, q.z - pz);
          if (seg < 1e-9) continue;
          const take = Math.min(seg, budget);
          const n = Math.max(1, Math.ceil(take / (cs / 2)));
          for (let k = 1; k <= n; k++) {
            const t = ((take / seg) * k) / n;
            const sx = px + (q.x - px) * t;
            const sz = pz + (q.z - pz) * t;
            stampDisc(sx, sz, sumR + 0.3, (j) => (keepOut[j] = 1));
            if (walked + (take * k) / n < 3 * cs) {
              stampDisc(sx, sz, sumR + Math.min(0, margin), (j) => (danger[j] = Infinity));
            }
          }
          walked += take;
          budget -= seg;
          px = q.x;
          pz = q.z;
        }
      }
    }
    const start = grid.nearestWalkableCell({ x: w.x, z: w.z });
    if (!start) return null;
    const cols = grid.cols;
    const startIdx = grid.cellIndex(start.col, start.row);
    const hops = new Map<number, number>([[startIdx, 0]]);
    const queue: number[] = [startIdx];
    for (let head = 0; head < queue.length; head++) {
      const cur = queue[head];
      const h = hops.get(cur)!;
      const col = cur % cols;
      const row = (cur - col) / cols;
      if (h >= 2 && keepOut[cur] === 0) return grid.indexToWorld(cur);
      if (h >= POCKET_HOPS) continue;
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          if (dr === 0 && dc === 0) continue;
          const nc = col + dc;
          const nr = row + dr;
          if (!grid.isWalkableCell(nc, nr)) continue;
          const ni = grid.cellIndex(nc, nr);
          if (hops.has(ni) || danger[ni] === Infinity) continue;
          if (dr !== 0 && dc !== 0) {
            // No corner cutting, same rule as the pathfinder
            const a = grid.cellIndex(nc, row);
            const b = grid.cellIndex(col, nr);
            if (!grid.isWalkableCell(nc, row) || !grid.isWalkableCell(col, nr)) continue;
            if (danger[a] === Infinity || danger[b] === Infinity) continue;
          }
          hops.set(ni, h + 1);
          queue.push(ni);
        }
      }
    }
    return null;
  }

  /** excuse me: ease a standing walker away from the one that needs to get past (at most ~0.8 u/s) */
  private nudge(idle: Walker, from: Walker, dt: number): void {
    let ax = idle.x - from.x;
    let az = idle.z - from.z;
    const al = Math.hypot(ax, az) || 1;
    ax /= al;
    az /= al;
    // A walker sitting on a seat is already off the grid, so it may step through blocked cells
    const off = !this.grid.isWalkable(idle);
    // Try straight away first, then to either side
    for (const [ux, uz] of [
      [ax, az],
      [az, -ax],
      [-az, ax],
    ]) {
      const nx = idle.x + ux * NUDGE_SPEED * dt;
      const nz = idle.z + uz * NUDGE_SPEED * dt;
      if ((!off && !this.grid.isWalkable({ x: nx, z: nz })) || this.violator(idle, nx, nz))
        continue;
      idle.x = nx;
      idle.z = nz;
      return;
    }
  }

  private violator(w: Walker, x: number, z: number): Walker | null {
    for (const b of this.list) {
      if (b === w) continue;
      const dNew = Math.hypot(b.x - x, b.z - z);
      if (dNew < w.radius + b.radius - 1e-6 && dNew < Math.hypot(b.x - w.x, b.z - w.z) - 1e-9) {
        return b;
      }
    }
    return null;
  }

  private settle(w: Walker, p: Vec2): void {
    if (this.violator(w, p.x, p.z)) return;
    w.x = p.x;
    w.z = p.z;
  }

  private replan(w: Walker): void {
    w.lastReplan = this.time;
    w.yielding = false;
    w.holding = false;
    const cruise = w.cruise;
    const result = this.route(w);
    if (result.waypoints.length < 2 || result.length < 1e-3) {
      const end = result.waypoints[result.waypoints.length - 1];
      this.settle(w, end);
      this.stop(w, 'arrived');
      w.justArrived = true;
      return;
    }
    w.cruise = cruise;
  }

  private stop(w: Walker, state: 'idle' | 'arrived'): void {
    w.route = null;
    w.suffix = [];
    w.speed = 0;
    w.state = state;
    w.running = false;
    w.waiting = false;
    w.stallTime = 0;
    w.remaining = 0;
    w.justArrived = false;
    w.yielding = false;
    w.holding = false;
    w.blocker = null;
  }

  private require(id: string): Walker {
    const w = this.walkers.get(id);
    if (!w) throw new Error(`Crowd: unknown walker "${id}"`);
    return w;
  }
}
