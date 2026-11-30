import { type Buddy, type Script, SIDE_YAW } from '../sim/Buddy';
import type { Simulation } from '../sim/Simulation';
import type { GestureId, PoseId } from '../sim/vocab';
import { GESTURES } from '../sim/vocab';
import { GRAVITY, speedForHeight } from '../world/physics';
import { approach, clamp, shortestAngle, smooth } from '../world/math';

export type { Script };

export const WALK_H = 0.47;
export const RUN_H = 1.32;
export const SPRINT_H = 1.82;
export const PREVIOUS_SPEEDS_H = { walk: 0.625, run: 2.2, sprint: 2.8 } as const;

export function* wait(sim: Simulation, seconds: number): Script {
  let t = 0;
  while (t < seconds) {
    t += sim.dt;
    yield;
  }
}

/** Wait until `cond()` is true (or `timeout` seconds passed). Returns true when the condition held. */
export function* waitUntil(
  sim: Simulation,
  cond: () => boolean,
  timeout = Infinity,
): Generator<void, boolean, void> {
  let t = 0;
  while (!cond()) {
    if (t >= timeout) return false;
    t += sim.dt;
    yield;
  }
  return true;
}

/** run several scripts side by side until all of them are done */
export function* all(...scripts: Script[]): Script {
  const live = [...scripts];
  while (live.length > 0) {
    for (let i = live.length - 1; i >= 0; i--) {
      if (live[i]!.next().done) live.splice(i, 1);
    }
    if (live.length > 0) yield;
  }
}

export const gestureTime = (b: Buddy, id: GestureId, rate = 1): number =>
  GESTURES[id].dur / (rate * b.rate);

// Play a gesture and wait for it to finish.
export function* gesture(sim: Simulation, b: Buddy, id: GestureId, rate = 1): Script {
  yield* wait(sim, b.play(id, rate));
}

export function* holdPose(
  sim: Simulation,
  b: Buddy,
  id: PoseId,
  seconds: number,
  amount?: number,
): Script {
  b.setPose(id, amount === undefined ? {} : { amount });
  yield* wait(sim, seconds);
}

// Ease a pose amount from `from` to `to` over `seconds`.
export function* rampAmount(
  sim: Simulation,
  b: Buddy,
  from: number,
  to: number,
  seconds: number,
): Script {
  let t = 0;
  while (t < seconds) {
    t += sim.dt;
    b.poseAmount = from + (to - from) * smooth(t / seconds);
    yield;
  }
  b.poseAmount = to;
}

// Turn to face `dir` (left -1 / right +1) and wait until the body has mostly turned.
export function* turnTo(sim: Simulation, b: Buddy, dir: 1 | -1, yawMagnitude = SIDE_YAW): Script {
  if (b.dir === dir && Math.abs(shortestAngle(b.yaw, dir * yawMagnitude)) < 0.3) {
    b.face(dir, yawMagnitude);
    return;
  }
  b.face(dir, yawMagnitude);
  if (sim.reducedMotion) {
    b.yaw = b.yawTarget;
    return;
  }
  // Look first: the head leads, the body follows.
  let guard = 0;
  while (Math.abs(shortestAngle(b.yaw, b.yawTarget)) > 0.3 && guard++ < 60) yield;
}

// Face the camera (or any yaw) and wait until it is mostly there.
export function* faceYaw(sim: Simulation, b: Buddy, yaw: number): Script {
  b.yawTarget = yaw;
  if (sim.reducedMotion) {
    b.yaw = yaw;
    return;
  }
  let guard = 0;
  while (Math.abs(shortestAngle(b.yaw, yaw)) > 0.25 && guard++ < 60) yield;
}

export interface WalkOptions {
  run?: boolean;
  pace?: number;
  sprint?: boolean;
  finishFacing?: 1 | -1 | 'camera';
  noWindup?: boolean;
  stopWhen?: () => boolean;
}

export function pointerOn(sim: Simulation, b: Buddy, reach = 0.95): boolean {
  return sim.cursor.known && sim.cursor.distanceTo(b.x, b.y - b.size * 0.55) < b.size * reach;
}

export function walkSpeed(b: Buddy, run = false, sprint = false): number {
  const h = sprint ? SPRINT_H : run ? RUN_H : WALK_H;
  return h * b.size * b.speedMul * b.nudge;
}

export function* walkTo(
  sim: Simulation,
  b: Buddy,
  targetX: number,
  options: WalkOptions = {},
): Script {
  let x = clamp(targetX, b.minX, b.maxX);
  b.targetX = x;
  if (sim.reducedMotion) {
    b.x = x;
    b.targetX = null;
    return;
  }
  const dir: 1 | -1 = x >= b.x ? 1 : -1;
  if (Math.abs(x - b.x) < 1.5) {
    b.targetX = null;
    return;
  }
  const run = options.run === true || options.sprint === true;
  if (!options.noWindup) {
    // Turning right round to go the other way takes a beat
    const reversing = b.dir !== dir;
    yield* turnTo(sim, b, dir);
    if (reversing && !options.sprint) yield* wait(sim, 0.14 + 0.22 * b.phaseOffset);
    if (run) {
      // Anticipation: sink into a crouch, lean toward the goal, then go.
      b.setPose('crouch', { amount: 0 });
      yield* rampAmount(sim, b, 0, 0.8, 0.2 / b.speedMul);
      b.squash.vel += 3;
    }
  } else b.face(dir);
  b.setPose('stand');
  b.gait = run ? 'run' : 'walk';
  const accel = (v: number) => v / (run ? 0.5 : 0.34);
  let v = 0;
  let skid = false;
  let stopping = false;
  for (;;) {
    const vmax = walkSpeed(b, run, options.sprint === true) * (options.pace ?? 1);
    const a = accel(vmax);
    const brake = a * (run ? 1.6 : 1.1);
    if (!stopping && options.stopWhen?.()) {
      // Brake where the braking distance ends: the same smooth stop as arriving, just earlier
      stopping = true;
      x = clamp(b.x + dir * ((v * v) / (2 * brake) + 1), b.minX, b.maxX);
      b.targetX = x;
    }
    const remaining = (x - b.x) * dir;
    if (remaining <= 0.4) break;
    const allowed = Math.min(vmax, Math.sqrt(2 * brake * remaining), 7 * remaining + 2);
    v = approach(v, allowed, (allowed > v ? a : brake * 1.2) * sim.dt);
    if (run && !skid && v > 0.5 * vmax && allowed < v * 0.85) {
      skid = true;
      sim.burst('dust', b.x - dir * b.size * 0.1, b.y, 3, {
        speed: 34,
        size: 6,
        life: 0.4,
        vy: 10,
      });
    }
    b.x += dir * Math.min(v * sim.dt, remaining);
    if (Math.abs(b.x - x) < 0.4) b.x = x;
    // Dust puffs at the toes while running
    if (run && v > 0.6 * vmax && sim.rng() < sim.dt * 7) {
      sim.burst('dust', b.x - dir * b.size * 0.15, b.y, 1, {
        speed: 16,
        size: 4.5,
        life: 0.35,
        vy: 4,
      });
    }
    yield;
  }
  b.x = x;
  b.gait = 'stand';
  b.targetX = null;
  if (options.finishFacing === 'camera') b.faceCamera();
  else if (options.finishFacing) b.face(options.finishFacing, 0.5);
  else b.yawTarget = dir * 0.5;
  // Settle: a short pause with the follow-through (the lean spring swings back past upright).
  b.squash.vel += run ? 2.5 : 0.8;
  yield* wait(sim, run ? 0.28 : 0.16);
}

export interface JumpOptions {
  dx?: number;
  height: number;
  /** seconds of anticipation crouch (0 = none) */
  crouch?: number;
  land?: boolean;
  landY?: number;
}

export function* jump(sim: Simulation, b: Buddy, options: JumpOptions): Script {
  const crouch = sim.reducedMotion ? 0 : (options.crouch ?? 0.14);
  const dx = options.dx ?? 0;
  const startY = b.y;
  const landY = options.landY ?? startY;
  const v0 = speedForHeight(options.height);
  const g = GRAVITY;
  // Time to come back down to landY from the peak
  const rise = v0 / g;
  const fall = Math.sqrt((2 * (options.height + (landY - startY) * -1)) / g);
  const total = rise + Math.max(0.05, fall);
  if (crouch > 0) {
    b.setPose('crouch', { amount: 0 });
    yield* rampAmount(sim, b, 0, 1, crouch);
  }
  b.squash.vel -= 6;
  b.surface = 'air';
  b.ballistic = false;
  const x0 = b.x;
  let t = 0;
  b.setPose('jump_up');
  while (t < total) {
    t += sim.dt;
    const k = Math.min(1, t / total);
    b.x = x0 + dx * smooth(k * 0.9 + 0.1 * k);
    b.y = startY - v0 * t + 0.5 * g * t * t;
    if (b.y > landY) b.y = landY;
    if (t > rise && b.pose === 'jump_up') b.setPose('jump_down');
    yield;
  }
  b.x = x0 + dx;
  b.y = landY;
  b.surface = 'floor';
  b.setPose('stand');
  if (options.land !== false) {
    b.squash.vel += clamp(v0 * 0.012, 3, 10);
    sim.burst('dust', b.x, b.y, 3, { speed: 30, size: 6, life: 0.4, vy: 10 });
    b.setPose('crouch', { amount: 0.7 });
    yield* wait(sim, 0.12);
    b.setPose('stand');
    yield* wait(sim, 0.1);
  }
}

export function* hop(sim: Simulation, b: Buddy, height = 0.3): Script {
  yield* jump(sim, b, { height: height * b.size, crouch: 0.1 });
}

export function* sitDown(sim: Simulation, b: Buddy, pose: PoseId): Script {
  b.setPose(pose);
  yield* wait(sim, b.play('sit_down') * 0.9);
}

export function* standUp(sim: Simulation, b: Buddy): Script {
  b.setPose('stand');
  yield* wait(sim, b.play('stand_up') * 0.9);
}

// distance from a mini's body centre to a point.
export const distTo = (b: Buddy, x: number, y: number): number =>
  Math.hypot(b.x - x, b.centerY - y);

export function* relocate(
  sim: Simulation,
  b: Buddy,
  x?: number,
  options: WalkOptions = {},
): Script {
  const target = x ?? sim.pickSpot(b);
  const dist = Math.abs(target - b.x);
  if (dist < 24) return;
  yield* walkTo(sim, b, target, { run: dist > 300 * (b.size / 64), ...options });
}

/** A uniform random number in [lo, hi) from this mini's own stream */
export const rnd = (b: Buddy, lo: number, hi: number): number => lo + b.rng() * (hi - lo);

export const chance = (b: Buddy, p: number): boolean => b.rng() < p;

export function* waitWith(sim: Simulation, seconds: number, tick: (t: number) => void): Script {
  let t = 0;
  while (t < seconds) {
    t += sim.dt;
    tick(t);
    yield;
  }
}
