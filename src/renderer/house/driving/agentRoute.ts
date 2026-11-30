import { ISLAND_RADIUS, STREET } from '@shared/house/neighborhood';
import { MAX_STEER, MAX_STEER_BIKE } from './carMotion';
import type { CarSpec } from './carSpecs';

export interface Leg {
  reverse: boolean;
  x: Float64Array;
  z: Float64Array;
  yaw: Float64Array;
  s: Float64Array;
  v: Float64Array;
}

export interface Route {
  legs: Leg[];
  street: { leg: number; s: number };
}

// Is the vehicle's footprint free with its middle here, `margin` metres to spare all round?
export type Free = (x: number, z: number, yaw: number, margin: number) => boolean;
const MARGINS = [0.24, 0.15, 0.07] as const;

export interface Pose {
  x: number;
  z: number;
  yaw: number;
}

export const LANE = STREET.width / 4;
const EAST = Math.PI / 2;
const WEST = -Math.PI / 2;
const RING = { x: STREET.length + STREET.width / 2 + ISLAND_RADIUS, r: ISLAND_RADIUS + 3 };
const MOUTH = 8;
const SIDE = 1.9;
const SIDE_TIGHT = 0.9;
const EASE = 1.4;
// over the pavement and into the spot (m/s).
const CREEP = 1.7;

export function turnRadius(spec: CarSpec): number {
  const lock = spec.wheelbase / Math.tan(spec.bike ? MAX_STEER_BIKE : MAX_STEER);
  return Math.max(spec.bike ? 1.6 : 0, lock * 1.14);
}

interface Point extends Pose {
  s: number;
  v: number;
}

interface Draft {
  reverse: boolean;
  pts: Point[];
}

class Pen {
  readonly legs: Draft[] = [];
  private leg: Draft;

  constructor(
    public x: number,
    public z: number,
    public yaw: number,
    reverse = false,
  ) {
    this.leg = { reverse, pts: [{ x, z, yaw, s: 0, v: 99 }] };
  }

  private put(length: number, v: number): void {
    const p = this.leg.pts;
    p.push({ x: this.x, z: this.z, yaw: this.yaw, s: p[p.length - 1]!.s + length, v });
  }

  line(length: number, v = 99): this {
    if (length < 1e-3) return this;
    const n = Math.ceil(length / 0.4);
    const step = (length / n) * (this.leg.reverse ? -1 : 1);
    for (let i = 0; i < n; i++) {
      this.x += Math.sin(this.yaw) * step;
      this.z += Math.cos(this.yaw) * step;
      this.put(length / n, v);
    }
    return this;
  }

  // Turn the heading by `turn` radians (positive to the driver's left) on a circle of radius `r`.
  arc(turn: number, r: number): this {
    if (Math.abs(turn) < 1e-4) return this;
    const length = Math.abs(turn) * r;
    const n = Math.max(2, Math.ceil(length / 0.25));
    const way = (this.leg.reverse ? -r : r) * Math.sign(turn);
    const v = Math.sqrt((r < 7 ? SIDE_TIGHT : SIDE) * r);
    for (let i = 0; i < n; i++) {
      const to = this.yaw + turn / n;
      this.x += (Math.cos(this.yaw) - Math.cos(to)) * way;
      this.z += (Math.sin(to) - Math.sin(this.yaw)) * way;
      this.yaw = to;
      this.put(length / n, v);
    }
    return this;
  }

  shift(side: number, r: number): this {
    const a = Math.acos(Math.max(0, 1 - Math.abs(side) / (2 * r))) * Math.sign(side);
    return this.arc(a, r).arc(-a, r);
  }

  get drawing(): Draft {
    return this.leg;
  }

  gear(reverse: boolean): this {
    if (this.leg.pts.length > 1) this.legs.push(this.leg);
    this.leg = { reverse, pts: [{ x: this.x, z: this.z, yaw: this.yaw, s: 0, v: 99 }] };
    return this;
  }

  join(legs: readonly Draft[]): this {
    const [first, ...rest] = legs;
    const s = this.leg.pts[this.leg.pts.length - 1]!.s;
    for (const p of first?.pts.slice(1) ?? []) this.leg.pts.push({ ...p, s: s + p.s });
    this.legs.push(this.leg, ...rest);
    return this;
  }
}

// The finished leg: slow in time for the bends, and for the stop at its end.
function finish({ reverse, pts: p }: Draft): Leg {
  const of = (f: (q: Point) => number): Float64Array => Float64Array.from(p, f);
  const leg = {
    reverse,
    x: of((q) => q.x),
    z: of((q) => q.z),
    yaw: of((q) => q.yaw),
    s: of((q) => q.s),
    v: of((q) => q.v),
  };
  leg.v[p.length - 1] = 0;
  for (let i = p.length - 2; i >= 0; i--) {
    const most = Math.sqrt(leg.v[i + 1]! ** 2 + 2 * EASE * (leg.s[i + 1]! - leg.s[i]!));
    leg.v[i] = Math.min(leg.v[i]!, most);
  }
  return leg;
}

/** Is the whole way free (the footprint's middle is half a wheelbase in front of the axle)? */
function clear(legs: readonly Draft[], half: number, free: Free, margin: number): boolean {
  for (const { pts } of legs) {
    let last = -1;
    for (const [i, p] of pts.entries()) {
      if (i > 0 && i < pts.length - 1 && p.s - last < 0.35) continue;
      last = p.s;
      const x = p.x + Math.sin(p.yaw) * half;
      const z = p.z + Math.cos(p.yaw) * half;
      if (!free(x, z, p.yaw, margin)) return false;
    }
  }
  return true;
}

const noseIn = (home: Pose): boolean => Math.cos(home.yaw) > 0;

/** Square to the street (either way round): only such a spot has a straight way out */
export const squareToStreet = (yaw: number): boolean => Math.abs(Math.sin(yaw)) < 0.06;

function* waysOut(home: Pose, half: number, r0: number): Generator<Pen> {
  const back = noseIn(home);
  const x = home.x - Math.sin(home.yaw) * half;
  const z = home.z - Math.cos(home.yaw) * half;
  // back out with the tail to the west, or forward and to the right: either way the nose ends up
  // east
  const turn = Math.atan2(Math.sin(EAST - home.yaw), Math.cos(EAST - home.yaw));
  for (const r of [r0, r0 * 1.3])
    for (let end = LANE; end >= -LANE - 0.6; end -= 0.4) {
      if (z - end - r < 0) continue;
      const pen = new Pen(x, z, home.yaw, back).line(z - end - r, CREEP).arc(turn, r);
      if (back) pen.gear(false);
      yield pen.shift(pen.z - LANE, 9);
    }
}

function* waysHome(home: Pose, half: number, r0: number): Generator<Pen> {
  const nose = noseIn(home);
  const x = home.x - Math.sin(home.yaw) * half;
  const z = home.z - Math.cos(home.yaw) * half;
  for (const r of [r0, r0 * 1.2, r0 * 1.45])
    for (const off of [0, -0.5, 0.6, 1.2, 1.8, 2.4]) {
      const lane = -LANE + off;
      if (z - lane - r < 0) continue;
      const bend = Math.max(6, r);
      const over = Math.sqrt(Math.max(0, 4 * bend * Math.abs(off) - off * off));
      // (going west the driver's left is +z)
      const pen = new Pen((nose ? x + r : x - r) + over, -LANE, WEST).shift(off, bend);
      if (nose) pen.arc(Math.PI / 2, r);
      else
        pen
          .line(0.01)
          .gear(true)
          .arc(-Math.PI / 2, r);
      yield pen.line(z - lane - r, CREEP).gear(false);
    }
}

function ringRoad(pen: Pen): void {
  const reach = RING.r + MOUTH;
  const a = Math.asin((LANE + MOUTH) / reach);
  const turn = Math.PI / 2 - a;
  pen
    .line(RING.x - Math.cos(a) * reach - pen.x)
    .arc(-turn, MOUTH)
    .arc(Math.PI + 2 * turn, RING.r)
    .arc(-turn, MOUTH);
}

// Turn round in the street: a bike in one go, a car in three.
function turnHere(pen: Pen, r: number): void {
  if (r <= LANE) {
    pen.arc(Math.PI, LANE);
    return;
  }
  const a = Math.acos(0.5 - LANE / (2 * r));
  pen.arc(a, r).gear(true);
  pen.arc(Math.PI - 2 * a, r).gear(false);
  pen.arc(a, r);
}

/** On along the far lane and into the spot */
function goHome(pen: Pen, home: Pose, spec: CarSpec, free: Free): boolean {
  const half = spec.wheelbase / 2;
  for (const margin of MARGINS)
    for (const way of waysHome(home, half, turnRadius(spec))) {
      const x = way.legs[0]!.pts[0]!.x;
      if (pen.x < x || !clear(way.legs, half, free, margin)) continue;
      pen.line(pen.x - x).join(way.legs);
      return true;
    }
  return false;
}

export function planTrip(home: Pose, spec: CarSpec, free: Free): Route | null {
  if (!squareToStreet(home.yaw)) return null;
  const half = spec.wheelbase / 2;
  for (const margin of MARGINS)
    for (const pen of waysOut(home, half, turnRadius(spec))) {
      const pts = pen.drawing.pts;
      const street = { leg: pen.legs.length, s: pts[pts.length - 1]!.s };
      if (!clear([...pen.legs, pen.drawing], half, free, margin)) continue;
      ringRoad(pen);
      if (!goHome(pen, home, spec, free) || !clear(pen.legs, half, free, MARGINS[2])) return null;
      return { legs: pen.legs.map(finish), street };
    }
  return null;
}

export function planBack(
  at: Pose & { v: number },
  home: Pose,
  spec: CarSpec,
  free: Free,
): Route | null {
  const half = spec.wheelbase / 2;
  const r = turnRadius(spec);
  const x = at.x - Math.sin(at.yaw) * half;
  const z = at.z - Math.cos(at.yaw) * half;
  if (Math.abs(z - LANE) > 0.3 || Math.sin(at.yaw) < 0.995) return null;
  const brake = (at.v * at.v) / (2 * EASE);
  for (let d = brake + 1.5; d < brake + 26 && x + d + 2 * r < STREET.length - 6; d += 1.5) {
    const pen = new Pen(x, LANE, EAST).line(d);
    turnHere(pen, r);
    if (goHome(pen, home, spec, free) && clear(pen.legs, half, free, MARGINS[2]))
      return { legs: pen.legs.map(finish), street: { leg: 0, s: 0 } };
  }
  return null;
}

export function planUndo(route: Route, leg: number, i: number): Route {
  const legs: Leg[] = [];
  for (let k = leg; k >= 0; k--) {
    const was = route.legs[k]!;
    const from = Math.min(k === leg ? i + 1 : Infinity, was.s.length - 1);
    const pts: Point[] = [];
    for (let j = from; j >= 0; j--)
      pts.push({
        x: was.x[j]!,
        z: was.z[j]!,
        yaw: was.yaw[j]!,
        s: was.s[from]! - was.s[j]!,
        v: CREEP,
      });
    legs.push(finish({ reverse: !was.reverse, pts }));
  }
  return { legs, street: { leg: 0, s: 0 } };
}
