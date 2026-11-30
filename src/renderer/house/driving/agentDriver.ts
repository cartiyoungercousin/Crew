// An agent's hands and feet at the wheel (Crew House driving)

import { boxContact, discContact, steerLimit, MAX_STEER, MAX_STEER_BIKE } from './carMotion';
import type { Box, CarInput, CarState, Disc } from './carMotion';
import type { CarSpec } from './carSpecs';
import { planUndo, type Leg, type Route } from './agentRoute';

/** What may stand in the road */
export interface InTheRoad {
  people: readonly Disc[];
  moving(): Iterable<Box>;
}

const SOON = [0.45, 0.9] as const;
export function soonAt(who: Disc, vx: number, vz: number, out: readonly [Disc, Disc]): void {
  for (const [i, t] of SOON.entries()) {
    const d = out[i] as Disc;
    d.x = who.x + vx * t;
    d.z = who.z + vz * t;
    d.r = who.r;
    d.y0 = who.y0;
    d.y1 = who.y1;
  }
}

const PACE = { car: 6.6, bike: 4.6 };
const BRISK = 1.45;
const BRAKE = 3;
const GAP = 1.9;
const BESIDE = 1.5;
// The road ahead is looked at this often (s).
const LOOK = 0.08;
const SHIFT = 0.45;
const TRY = 0.4;

export class AgentDriver {
  private brisk = false;
  private turned = false;
  private tryIn = 0;
  /** seconds it has stood for something in its way */
  waited = 0;
  /** Who or what it stands for */
  held: 'person' | 'thing' | null = null;
  done = false;
  leg = 0;
  private i = 0;
  private pause = 0;
  private look = 0;
  private most = 99;
  private readonly input: Required<CarInput> = {
    throttle: 0,
    steer: 0,
    handbrake: false,
    hold: true,
  };
  private readonly wide: { hx: number; hz: number };
  private readonly at = { x: 0, z: 0, yaw: 0 };

  constructor(
    private route: Route,
    private readonly spec: CarSpec,
    // A way to turn round and go home from here (agentRoute.ts planBack), or null while there is
    // none
    private readonly back: (s: CarState) => Route | null = () => null,
  ) {
    this.wide = { hx: spec.hx + 0.22, hz: spec.hz + 0.1 };
  }

  callHome(): void {
    if (this.brisk) return;
    this.brisk = true;
    if (this.onStreet) return;
    this.reroute(planUndo(this.route, this.leg, this.i));
  }

  get calledHome(): boolean {
    return this.brisk;
  }

  private reroute(route: Route): void {
    this.turned = true;
    this.pause = route.legs[0]?.reverse === this.now?.reverse ? 0 : SHIFT;
    this.route = route;
    this.leg = 0;
    this.i = 0;
    this.look = 0;
  }

  /** Has it left the drive and does it go along the street? */
  get onStreet(): boolean {
    const { leg, s } = this.route.street;
    return this.leg > leg || (this.leg === leg && (this.now?.s[this.i] ?? 0) >= s);
  }

  private get now(): Leg | undefined {
    return this.route.legs[this.leg];
  }

  step(s: CarState, road: InTheRoad, dt: number): CarInput {
    const input = this.input;
    input.hold = true;
    input.throttle = 0;
    input.steer = 0;
    if (this.brisk && !this.turned && (this.tryIn -= dt) <= 0) {
      this.tryIn = TRY;
      const way = this.back(s);
      if (way) this.reroute(way);
    }
    const leg = this.now;
    if (!leg) {
      this.done = true;
      return input;
    }
    if (this.pause > 0) {
      this.pause -= dt;
      return input;
    }
    const half = this.spec.wheelbase / 2;
    const sin = Math.sin(s.yaw);
    const cos = Math.cos(s.yaw);
    const x = s.x - sin * half;
    const z = s.z - cos * half;
    const n = leg.s.length;
    // how far along it is: the nearest point, never back
    const away = (i: number): number => (leg.x[i]! - x) ** 2 + (leg.z[i]! - z) ** 2;
    while (this.i < n - 1 && away(this.i + 1) <= away(this.i)) this.i++;
    const way = leg.reverse ? -1 : 1;
    const heading = leg.yaw[n - 1]!;
    const left =
      this.i >= n - 3
        ? ((leg.x[n - 1]! - x) * Math.sin(heading) + (leg.z[n - 1]! - z) * Math.cos(heading)) * way
        : leg.s[n - 1]! - leg.s[this.i]!;
    if (left < 0.025) {
      if (Math.abs(s.v) > 0.03) return input;
      this.leg++;
      this.i = 0;
      this.pause = this.leg < this.route.legs.length ? SHIFT : 0;
      this.done = this.leg >= this.route.legs.length;
      return input;
    }
    // the wheel: the circle through a point a little ahead (behind, in reverse) of the rear axle
    const v = Math.abs(s.v);
    const ahead = Math.max(0.9, Math.min(4.5, 0.55 + v * 0.55)) * (this.spec.bike ? 0.8 : 1);
    let k = this.i;
    while (k < n - 1 && leg.s[k]! - leg.s[this.i]! < ahead) k++;
    const more = Math.max(0, ahead - (leg.s[k]! - leg.s[this.i]!)) * way;
    const dx = leg.x[k]! + Math.sin(leg.yaw[k]!) * more - x;
    const dz = leg.z[k]! + Math.cos(leg.yaw[k]!) * more - z;
    const bend = (2 * (dx * cos - dz * sin)) / Math.max(0.05, dx * dx + dz * dz);
    const lock = steerLimit(s.v, this.spec.wheelbase, this.spec.bike ? MAX_STEER_BIKE : MAX_STEER);
    input.steer = Math.max(-1, Math.min(1, Math.atan(this.spec.wheelbase * bend) / lock));
    // the pedals
    this.look -= dt;
    if (this.look <= 0) {
      this.look = LOOK;
      this.lookAhead(s, leg, road, v);
    }
    const pace = (this.spec.bike ? PACE.bike : PACE.car) * (this.brisk ? BRISK : 1);
    const slow = this.brisk && leg.v[this.i]! > 2.2 ? 1.2 : 1;
    let goal = Math.min(pace, this.spec.max * 0.8, leg.v[this.i]! * slow, this.most);
    if (this.most > 0.05) goal = Math.max(goal, 0.22);
    if (goal < 0.05 && v < 0.05) {
      this.waited += dt;
      return input;
    }
    if (v > 0.3) this.waited = 0;
    this.pedals(s, goal * way, way);
    return input;
  }

  private pedals(s: CarState, goal: number, way: 1 | -1): void {
    const input = this.input;
    input.hold = false;
    const { accel, max, reverse } = this.spec;
    const v = s.v * way;
    // (gently, unless somebody is right in front)
    const push = Math.max(this.most === 0 ? -8.5 : -5, Math.min(2.2, (goal * way - v) * 4));
    if (v < -0.05) {
      // (rolling the wrong way: brake)
      input.throttle = way;
      return;
    }
    if (push >= 0) {
      const top = way > 0 ? max : reverse;
      const pull = (way > 0 ? accel : accel * 0.7) * Math.max(0.1, 1 - v / top);
      input.throttle = Math.min(1, push / pull) * way;
    } else if (-push > 1.1 + v * 0.22 && v > 0.06) input.throttle = (push / 9) * way;
    else input.throttle = 0;
  }

  /** Who is in the way within the distance it needs to stop, and how fast it may go for them */
  private lookAhead(s: CarState, leg: Leg, road: InTheRoad, v: number): void {
    const half = this.spec.wheelbase / 2;
    const reach = (v * v) / (2 * BRAKE) + GAP + 1.2;
    const n = leg.s.length;
    const lo = s.y + 0.15;
    const hi = s.y + this.spec.height;
    let hit = Infinity;
    this.held = null;
    let near = false;
    const near2 = (reach + this.spec.hz + 2) ** 2;
    let k = this.i;
    for (;;) {
      const d = leg.s[k]! - leg.s[this.i]!;
      if (d > reach) break;
      const at = this.at;
      at.yaw = leg.yaw[k]!;
      at.x = leg.x[k]! + Math.sin(at.yaw) * half;
      at.z = leg.z[k]! + Math.cos(at.yaw) * half;
      for (const p of road.people) {
        if (p.y1 <= lo || p.y0 >= hi || (p.x - s.x) ** 2 + (p.z - s.z) ** 2 > near2) continue;
        if (discContact(at, this.wide, p)) {
          hit = d;
          this.held = 'person';
          break;
        }
        if (!near && discContact(at, this.wide, { x: p.x, z: p.z, r: p.r + BESIDE })) near = true;
      }
      if (hit < Infinity) break;
      for (const b of road.moving()) {
        if (b.y1 <= lo || b.y0 >= hi) continue;
        if (Math.hypot(b.x - at.x, b.z - at.z) > this.spec.hz + b.hx + b.hz + 1) continue;
        // (a neighbour in the next bay is beside it, not in its way)
        if (boxContact(at, k === this.i ? this.spec : { hx: this.spec.hx, hz: this.wide.hz }, b)) {
          hit = d;
          this.held = 'thing';
          break;
        }
      }
      if (hit < Infinity || k >= n - 1) break;
      const from = leg.s[k]!;
      while (k < n - 1 && leg.s[k]! - from < 0.45) k++;
    }
    if (hit < Infinity) this.most = Math.sqrt(2 * BRAKE * Math.max(0, hit - GAP));
    else {
      this.most = near ? 2.8 : 99;
      this.waited = 0;
    }
    if (this.most < 0.35) this.most = 0;
  }
}
