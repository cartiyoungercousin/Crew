// How a driven car moves (Crew House driving)

import type { Rect } from '@shared/home/geometry';
import type { CarSpec } from './carSpecs';

export interface CarState {
  x: number;
  z: number;
  y: number;
  yaw: number;
  v: number;
  slip: number;
  steer: number;
  graze: number;
  wheels: [number, number, number, number];
}

export interface CarInput {
  // -1 (brake, then reverse) .. 1 (accelerate).
  throttle: number;
  steer: number;
  handbrake: boolean;
  hold?: boolean;
}

// What a car collides with: an oriented box standing between y0 and y1.
export interface Box {
  x: number;
  z: number;
  hx: number;
  hz: number;
  yaw: number;
  y0: number;
  y1: number;
}

export interface Disc {
  x: number;
  z: number;
  r: number;
  y0: number;
  y1: number;
}

export interface DriveWorld {
  boxes(x: number, z: number, r: number): Iterable<Box>;
  discs(): readonly Disc[];
  ground(x: number, z: number, y: number): number | null;
  readonly bounds: Rect;
}

export interface CarStepResult {
  bump: number;
  blocked: boolean;
}

export const MAX_STEP_SECONDS = 1 / 120;
export const MAX_FRAME_SECONDS = 0.25;
// What is lower than this over the ground passes under the car (a kerb, a path stone).
export const CLEARANCE = 0.21;
// A wheel climbs or drops at most this much between two steps (a kerb, the garage's ramp).
export const WHEEL_STEP = 0.07;
const BRAKE = 9;
const HANDBRAKE = 5.5;
const COAST = 1.1;
const SIDE_GRIP = 5.5;
export const MAX_STEER = 0.6;
/** A bike turns nearly on the spot at walking pace (round a path light, through a garden gate) */
export const MAX_STEER_BIKE = 1;
/** How fast the wheels turn toward the keys and back (radians per second) */
const STEER_IN = 1.9;
const STEER_BACK = 3;
// How fast a slide dies (per second), rolling and with the handbrake on.
const GRIP = 11;
const GRIP_HANDBRAKE = 2.2;
/** Met at less than this angle a wall is grazed */
const GRAZE = 0.9;
const FOOT_TURN = 2.2;
const FOOT_FADE = 3.5;
const FOOT_BACK = [0.05, 0.3, 0.8] as const;
const MAX_PUSH = 0.3;
const TOUCH = 1e-5;

const approach = (v: number, to: number, by: number): number =>
  v < to ? Math.min(to, v + by) : Math.max(to, v - by);

// The largest wheel angle at a speed: full lock when parking, a few degrees at speed.
export function steerLimit(v: number, wheelbase: number, most = MAX_STEER): number {
  const q = v * v;
  return q < 0.01 ? most : Math.min(most, Math.atan((wheelbase * SIDE_GRIP) / q));
}

export interface Contact {
  nx: number;
  nz: number;
  depth: number;
}

interface Pose {
  x: number;
  z: number;
  yaw: number;
}

export function boxContact(car: Pose, spec: Pick<CarSpec, 'hx' | 'hz'>, b: Box): Contact | null {
  const ca = Math.cos(car.yaw);
  const sa = Math.sin(car.yaw);
  const cb = Math.cos(b.yaw);
  const sb = Math.sin(b.yaw);
  const dx = car.x - b.x;
  const dz = car.z - b.z;
  let best: Contact | null = null;
  // the two axes of each box: its own x is (cos, -sin), its own z is (sin, cos)
  for (const [ax, az] of [
    [ca, -sa],
    [sa, ca],
    [cb, -sb],
    [sb, cb],
  ] as const) {
    const ra = spec.hx * Math.abs(ca * ax - sa * az) + spec.hz * Math.abs(sa * ax + ca * az);
    const rb = b.hx * Math.abs(cb * ax - sb * az) + b.hz * Math.abs(sb * ax + cb * az);
    const d = dx * ax + dz * az;
    const depth = ra + rb - Math.abs(d);
    if (depth <= 0) return null;
    if (!best || depth < best.depth) {
      const s = d < 0 ? -1 : 1;
      best = { nx: ax * s, nz: az * s, depth };
    }
  }
  return best;
}

export function discContact(
  car: Pose,
  spec: Pick<CarSpec, 'hx' | 'hz'>,
  p: Pick<Disc, 'x' | 'z' | 'r'>,
): Contact | null {
  const c = Math.cos(car.yaw);
  const s = Math.sin(car.yaw);
  const wx = p.x - car.x;
  const wz = p.z - car.z;
  const lx = wx * c - wz * s;
  const lz = wx * s + wz * c;
  const qx = Math.max(-spec.hx, Math.min(spec.hx, lx));
  const qz = Math.max(-spec.hz, Math.min(spec.hz, lz));
  let ox = qx - lx;
  let oz = qz - lz;
  let depth: number;
  const d = Math.hypot(ox, oz);
  if (d >= p.r) return null;
  if (d > 1e-9) {
    ox /= d;
    oz /= d;
    depth = p.r - d;
  } else {
    // the middle of the disc is under the car: out by the nearest side
    const gx = spec.hx - Math.abs(lx);
    const gz = spec.hz - Math.abs(lz);
    ox = gx < gz ? (lx < 0 ? 1 : -1) : 0;
    oz = gx < gz ? 0 : lz < 0 ? 1 : -1;
    depth = Math.min(gx, gz) + p.r;
  }
  return { nx: ox * c + oz * s, nz: -ox * s + oz * c, depth };
}

function* boundContacts(car: Pose, spec: CarSpec, b: Rect): Generator<Contact> {
  const c = Math.abs(Math.cos(car.yaw));
  const s = Math.abs(Math.sin(car.yaw));
  const ex = spec.hx * c + spec.hz * s;
  const ez = spec.hx * s + spec.hz * c;
  if (car.x - ex < b.minX) yield { nx: 1, nz: 0, depth: b.minX - (car.x - ex) };
  if (car.x + ex > b.maxX) yield { nx: -1, nz: 0, depth: car.x + ex - b.maxX };
  if (car.z - ez < b.minZ) yield { nx: 0, nz: 1, depth: b.minZ - (car.z - ez) };
  if (car.z + ez > b.maxZ) yield { nx: 0, nz: -1, depth: car.z + ez - b.maxZ };
}

const reachOf = (spec: Pick<CarSpec, 'hx' | 'hz'>): number => Math.hypot(spec.hx, spec.hz);

/** The deepest contact at a pose that is not one being left (see THE INVARIANT) */
function deepest(
  world: DriveWorld,
  spec: CarSpec,
  at: Pose,
  y: number,
  from: Pose | null,
): Contact | 'worse' | null {
  let best: Contact | null = null;
  const lo = y + CLEARANCE;
  const hi = y + spec.height;
  let worse = false;
  const see = (hit: Contact | null, before: () => Contact | null): void => {
    if (!hit || hit.depth <= TOUCH) return;
    if (from) {
      const was = before();
      if (was && was.depth > TOUCH * 2) {
        if (hit.depth > was.depth + 1e-7) worse = true;
        return;
      }
    }
    if (!best || hit.depth > best.depth) best = hit;
  };
  for (const b of world.boxes(at.x, at.z, reachOf(spec) + 0.1)) {
    if (b.y1 <= lo || b.y0 >= hi) continue;
    see(boxContact(at, spec, b), () => boxContact(from as Pose, spec, b));
  }
  for (const d of world.discs()) {
    if (d.y1 <= lo || d.y0 >= hi) continue;
    see(discContact(at, spec, d), () => discContact(from as Pose, spec, d));
  }
  if (worse) return 'worse';
  for (const c of boundContacts(at, spec, world.bounds))
    if (c.depth > TOUCH && (!best || c.depth > (best as Contact).depth)) best = c;
  return best;
}

export function carFree(world: DriveWorld, spec: CarSpec, at: Pose, y: number): boolean {
  if (deepest(world, spec, at, y, null) !== null) return false;
  return wheelGround(world, spec, at, [y, y, y, y]) !== null;
}

export function carPasses(
  world: DriveWorld,
  spec: CarSpec,
  at: Pose,
  low: number,
  high: number,
): boolean {
  let y = 0;
  for (const p of wheelPoints(spec, at)) {
    const g = world.ground(p.x, p.z, high) ?? world.ground(p.x, p.z, low);
    if (g === null || g < low - 0.01 || g > high + 0.01) return false;
    y += g / 4;
  }
  return deepest(world, spec, at, y, null) === null;
}

export function wheelPoints(spec: CarSpec, at: Pose): { x: number; z: number }[] {
  const s = Math.sin(at.yaw);
  const c = Math.cos(at.yaw);
  const w = spec.bike ? 0 : Math.max(0, spec.hx - 0.15);
  const l = spec.wheelbase / 2;
  return (
    [
      [w, l],
      [-w, l],
      [w, -l],
      [-w, -l],
    ] as const
  ).map(([lx, lz]) => ({ x: at.x + lx * c + lz * s, z: at.z - lx * s + lz * c }));
}

export function wheelGround(
  world: DriveWorld,
  spec: CarSpec,
  at: Pose,
  was: readonly number[],
): [number, number, number, number] | null {
  const out: number[] = [];
  for (const [i, p] of wheelPoints(spec, at).entries()) {
    const y = was[i] ?? 0;
    const g = world.ground(p.x, p.z, y);
    if (g === null || Math.abs(g - y) > WHEEL_STEP) return null;
    out.push(g);
  }
  return out as [number, number, number, number];
}

export function carAt(x: number, z: number, y: number, yaw: number): CarState {
  return { x, z, y, yaw, v: 0, slip: 0, steer: 0, graze: 0, wheels: [y, y, y, y] };
}

export function driveCar(
  s: CarState,
  input: CarInput,
  spec: CarSpec,
  world: DriveWorld,
  dt: number,
): CarStepResult {
  const out: CarStepResult = { bump: 0, blocked: false };
  const total = Math.min(MAX_FRAME_SECONDS, Math.max(0, dt));
  if (total <= 0) return out;
  const n = Math.max(1, Math.ceil(total / MAX_STEP_SECONDS - 1e-6));
  for (let i = 0; i < n; i++) step(s, input, spec, world, total / n, out);
  return out;
}

function step(
  s: CarState,
  input: CarInput,
  spec: CarSpec,
  world: DriveWorld,
  h: number,
  out: CarStepResult,
): void {
  const throttle = input.hold ? 0 : Math.max(-1, Math.min(1, input.throttle));
  // the pedals
  if (input.hold) s.v = approach(s.v, 0, BRAKE * h);
  else if (throttle > 0 && s.v >= -0.05)
    s.v += spec.accel * throttle * Math.max(0, 1 - s.v / spec.max) * h;
  else if (throttle < 0 && s.v <= 0.05)
    s.v += spec.accel * 0.7 * throttle * Math.max(0, 1 + s.v / spec.reverse) * h;
  else if (throttle !== 0) s.v = approach(s.v, 0, BRAKE * Math.abs(throttle) * h);
  else s.v = approach(s.v, 0, (COAST + Math.abs(s.v) * 0.22) * h);
  if (input.handbrake) s.v = approach(s.v, 0, HANDBRAKE * h);
  // the wheels turn toward the keys: a little at speed, all the way when parking
  const want =
    (input.hold ? 0 : Math.max(-1, Math.min(1, input.steer))) *
    steerLimit(s.v, spec.wheelbase, spec.bike ? MAX_STEER_BIKE : MAX_STEER);
  const back = Math.abs(want) < Math.abs(s.steer) || want * s.steer < 0;
  s.steer = approach(s.steer, want, (back ? STEER_BACK : STEER_IN) * h);
  s.slip *= Math.exp(-(input.handbrake ? GRIP_HANDBRAKE : GRIP) * h);
  if (spec.bike && s.graze !== 0 && footTurn(s, throttle, want, spec, world, h)) return;
  if (s.v === 0 && Math.abs(s.slip) < 0.02) {
    s.slip = 0;
    s.graze = 0;
    return;
  }

  // the rear axle rolls along the heading, the heading turns round it
  const from: Pose = { x: s.x, z: s.z, yaw: s.yaw };
  const turn = (s.v / spec.wheelbase) * Math.tan(s.steer) * (input.handbrake ? 1.35 : 1) + s.graze;
  s.graze = 0;
  const yaw = s.yaw + turn * h;
  const sin = Math.sin(s.yaw);
  const cos = Math.cos(s.yaw);
  const vx = sin * s.v - cos * s.slip;
  const vz = cos * s.v + sin * s.slip;
  const half = spec.wheelbase / 2;
  const to: Pose = {
    x: s.x + vx * h + half * (Math.sin(yaw) - sin),
    z: s.z + vz * h + half * (Math.cos(yaw) - cos),
    yaw,
  };
  // the whole step, else without the turn, else only the turn; else the car stays where it is
  for (const [i, goal] of [to, { ...to, yaw: s.yaw }, { x: s.x, z: s.z, yaw }].entries()) {
    const got = fit(world, spec, goal, from, s.y);
    if (!got) continue;
    const wheels = wheelGround(world, spec, got, s.wheels);
    if (!wheels) continue;
    s.x = got.x;
    s.z = got.z;
    s.yaw = got.yaw;
    s.wheels = wheels;
    s.y = (wheels[0] + wheels[1] + wheels[2] + wheels[3]) / 4;
    let stopped = i === 2;
    // the speed, seen from the new heading, less what went into whatever pushed back
    let nvx = i === 2 ? 0 : vx;
    let nvz = i === 2 ? 0 : vz;
    if (got.pushed) {
      out.blocked = true;
      const into = -(nvx * got.nx + nvz * got.nz);
      const graze = into > 0 ? grazeAngle(s, got) : null;
      if (graze !== null) {
        out.bump = Math.max(out.bump, into * 0.6);
        const slant = Math.sin(graze);
        s.graze = Math.sign(graze) * Math.min(Math.abs(graze) / h, 1.5 + Math.abs(s.v) * 0.6);
        s.v *= 1 - Math.min(1, (0.4 + 5 * slant * slant) * h);
        s.slip = 0;
        return;
      }
      if (into > 0) {
        stopped = true;
        out.bump = Math.max(out.bump, into);
        nvx = (nvx + got.nx * into) * (1 - 1.5 * h);
        nvz = (nvz + got.nz * into) * (1 - 1.5 * h);
      }
    }
    if (i > 0) out.blocked = true;
    const ns = Math.sin(s.yaw);
    const nc = Math.cos(s.yaw);
    s.v = nvx * ns + nvz * nc;
    s.slip = -nvx * nc + nvz * ns;
    if (stopped && Math.abs(s.v) < 0.3) putFootDown(s, throttle, want, spec);
    return;
  }
  out.blocked = true;
  out.bump = Math.max(out.bump, Math.hypot(vx, vz));
  s.v = 0;
  s.slip = 0;
  putFootDown(s, throttle, want, spec);
}

// A stopped bike whose rider still pushes and steers starts to turn on the spot.
function putFootDown(s: CarState, throttle: number, want: number, spec: CarSpec): void {
  if (!spec.bike || throttle === 0 || want === 0) return;
  s.v = 0;
  s.slip = 0;
  s.graze = Math.sign(want) * Math.sign(throttle) * FOOT_TURN;
}

/** One step of a bike's turn on the spot (`graze` is the swing left in it) */
function footTurn(
  s: CarState,
  throttle: number,
  want: number,
  spec: CarSpec,
  world: DriveWorld,
  h: number,
): boolean {
  const rate = s.graze;
  const way = Math.sign(throttle);
  // (a wall it scrapes along sets `graze` too, but then it is rolling)
  if (
    Math.abs(s.v) > spec.accel * h * 1.01 ||
    way === 0 ||
    Math.sign(want) * way !== Math.sign(rate)
  )
    return false;
  s.graze = 0;
  if (Math.abs(rate) < 0.5) return false;
  for (const ease of FOOT_BACK) {
    const back = ease * h * way;
    const goal: Pose = {
      x: s.x - Math.sin(s.yaw) * back,
      z: s.z - Math.cos(s.yaw) * back,
      yaw: s.yaw + rate * h,
    };
    const got = fit(world, spec, goal, { ...s }, s.y);
    const wheels = got && wheelGround(world, spec, got, s.wheels);
    if (!got || !wheels) continue;
    s.x = got.x;
    s.z = got.z;
    s.yaw = got.yaw;
    s.wheels = wheels;
    s.y = (wheels[0] + wheels[1] + wheels[2] + wheels[3]) / 4;
    s.v = 0;
    s.graze = rate * Math.exp(-FOOT_FADE * h);
    return true;
  }
  return false;
}

function grazeAngle(s: CarState, n: { nx: number; nz: number }): number | null {
  const way = s.v < 0 ? -1 : 1;
  const hx = Math.sin(s.yaw) * way;
  const hz = Math.cos(s.yaw) * way;
  const along = hx * -n.nz + hz * n.nx < 0 ? -1 : 1;
  const tx = -n.nz * along;
  const tz = n.nx * along;
  const angle = Math.atan2(tx * hz - tz * hx, tx * hx + tz * hz);
  return Math.abs(angle) < GRAZE ? angle : null;
}

function fit(
  world: DriveWorld,
  spec: CarSpec,
  goal: Pose,
  from: Pose,
  y: number,
): (Pose & { pushed: boolean; nx: number; nz: number }) | null {
  const at = { ...goal, pushed: false, nx: 0, nz: 0 };
  for (let k = 0; k < 6; k++) {
    const hit = deepest(world, spec, at, y, from);
    if (hit === null) {
      if (!at.pushed) return at;
      const px = at.x - goal.x;
      const pz = at.z - goal.z;
      const d = Math.hypot(px, pz);
      if (d > MAX_PUSH) return null;
      at.nx = d > 1e-9 ? px / d : 0;
      at.nz = d > 1e-9 ? pz / d : 0;
      return at;
    }
    if (hit === 'worse') return null;
    at.pushed = true;
    at.x += hit.nx * (hit.depth + TOUCH / 2);
    at.z += hit.nz * (hit.depth + TOUCH / 2);
  }
  return null;
}

export function exitSpot(
  car: Pose,
  spec: Pick<CarSpec, 'hx' | 'hz'>,
  seat: { x: number; z: number },
  free: (x: number, z: number) => boolean,
  // The walker's radius.
  radius = 0.25,
): { x: number; z: number } | null {
  const s = Math.sin(car.yaw);
  const c = Math.cos(car.yaw);
  const side = seat.x > 0.01 ? 1 : -1;
  const gap = radius + 0.2;
  const lx = spec.hx + gap;
  const lz = spec.hz + gap;
  const spots: [number, number][] = [];
  for (const k of [side, -side])
    for (const dz of [0, -0.6, 0.6, -1.2, 1.2]) {
      const z = seat.z + dz;
      if (Math.abs(z) <= spec.hz) spots.push([k * lx, z]);
    }
  for (const z of [-lz, lz]) for (const x of [0, side * 0.6, -side * 0.6]) spots.push([x, z]);
  for (let out = 0.4; out <= 2.4; out += 0.4) {
    const rx = lx + out;
    const rz = lz + out;
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      // round a rounded box, so a ring is as far from the bumper as from the doors
      const u = Math.cos(a);
      const w = Math.sin(a);
      const m = 1 / Math.max(Math.abs(u), Math.abs(w));
      spots.push([side * u * m * rx, w * m * rz]);
    }
  }
  for (const [x, z] of spots) {
    const wx = car.x + x * c + z * s;
    const wz = car.z - x * s + z * c;
    if (free(wx, wz)) return { x: wx, z: wz };
  }
  return null;
}
