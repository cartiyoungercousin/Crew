// How the minis react to the user (catalog 30-35)

import type { Buddy, Script } from '../sim/Buddy';
import type { Simulation } from '../sim/Simulation';
import { clamp, smooth } from '../world/math';
import { limitSpeed } from '../world/physics';
import { chance, faceYaw, gesture, jump, rnd, turnTo, wait, walkTo } from './script';

// Distance from the collar to the feet, as a fraction of the mini's height.
const COLLAR = 0.72;
/** Release faster than this (px/s) and it is a toss; slower is a set-down */
export const TOSS_SPEED = 260;
const MAX_TOSS_SPEED = 2300;

export function feetFromPivot(
  px: number,
  py: number,
  tilt: number,
  size: number,
): { x: number; y: number } {
  const c = COLLAR * size;
  return { x: px + Math.sin(tilt) * c, y: py + Math.cos(tilt) * c };
}

export function* heldScript(sim: Simulation, b: Buddy): Script {
  b.surface = 'held';
  b.ballistic = false;
  b.gait = 'stand';
  b.setPose('dangle');
  b.tilt = 0;
  b.tiltVel = 0;
  b.swing = 0;
  b.swingVel = 0;
  b.squash.vel += 4;
  const size = b.size;
  const len = COLLAR * size * 0.9;
  const g = 1500;
  const damping = 2 * 0.16 * Math.sqrt(g / len);
  let px = b.x;
  let py = b.y;
  let vx = 0;
  let legVel = 0;
  while (b.held) {
    const dt = sim.dt;
    const tx = sim.dragTarget?.x ?? px;
    const ty = sim.dragTarget?.y ?? py;
    // The pivot follows the pointer with a slight lag (the mini's own weight), which also drives
    // the swing.
    const k = 1 - Math.exp(-dt * 24);
    const nx = px + (tx - px) * k;
    const ny = py + (ty - py) * k;
    const nvx = (nx - px) / dt;
    const ax = (nvx - vx) / dt;
    vx = nvx;
    px = nx;
    py = ny;
    // Pendulum about the collar: gravity pulls it straight down, the pivot's acceleration swings
    // it.
    const acc = -(g / len) * Math.sin(b.tilt) - (ax / len) * Math.cos(b.tilt) - damping * b.tiltVel;
    b.tiltVel += clamp(acc, -400, 400) * dt;
    b.tilt = clamp(b.tilt + b.tiltVel * dt, -1.25, 1.25);
    // The legs trail the body (a second, softer spring on the swing angle)
    const lag = (b.tilt - b.swing) * 90 - legVel * 9;
    legVel += lag * dt;
    b.swing = clamp(b.swing + legVel * dt, -1.6, 1.6);
    b.x = px;
    b.y = py;
    b.look = sim.cursor.known ? { x: sim.cursor.x!, y: sim.cursor.y! } : null;
    yield;
  }
  b.look = null;

  const rv = limitSpeed(sim.releaseVelocity?.vx ?? 0, sim.releaseVelocity?.vy ?? 0, MAX_TOSS_SPEED);
  const speed = Math.hypot(rv.vx, rv.vy);
  const feet = feetFromPivot(px, py, b.tilt, size);
  b.x = clamp(feet.x, b.minX, b.maxX);
  b.y = Math.min(feet.y, sim.world.floorYFor(b.depth));
  b.vx = rv.vx;
  b.vy = rv.vy;
  b.surface = 'air';
  b.ballistic = true;
  b.bounces = 0;
  b.wallHits = 0;
  b.lastImpact = null;
  b.setPose('tumble');
  b.tiltVel = clamp(rv.vx * 0.014 + b.tiltVel * 0.5, -14, 14);
  const toss = speed > TOSS_SPEED;
  const startHeight = sim.world.floorYFor(b.depth) - b.y;

  // Tumble through the air: the body spins about its middle and settles upright when it lands
  let guard = 0;
  while (b.surface === 'air' && guard++ < 1500) {
    b.tilt += b.tiltVel * sim.dt;
    if (b.lastImpact) b.tiltVel *= Math.exp(-sim.dt * 6);
    yield;
  }
  // Slide out on the floor, the spin dying away.
  let slide = 0;
  while ((Math.abs(b.vx) > 8 || Math.abs(b.tilt) > 0.05) && slide++ < 200) {
    b.x = clamp(b.x + b.vx * sim.dt, b.minX, b.maxX);
    b.vx *= Math.exp(-sim.dt * 6);
    b.tilt += -b.tilt * clamp(sim.dt * 9, 0, 1) + b.tiltVel * sim.dt;
    b.tiltVel *= Math.exp(-sim.dt * 10);
    yield;
  }
  b.tilt = 0;
  b.tiltVel = 0;
  b.vx = b.vy = 0;
  b.surface = 'floor';
  b.y = sim.world.floorYFor(b.depth);
  b.setPose('stand');
  b.faceCamera();
  if (toss || startHeight > b.size * 1.6) {
    // 31. Tossed: dizzy for a second.
    b.protectedUntil = sim.time + 1.2;
    sim.burst('star', b.x, b.y - b.size * 0.95, 4, {
      speed: 22,
      size: b.size * 0.12,
      life: 0.9,
      color: '#f5c542',
    });
    yield* gesture(sim, b, 'dizzy');
    yield* gesture(sim, b, 'shake_head');
  } else {
    // 32. Set down: lands, dusts off, bows.
    yield* wait(sim, 0.15);
    yield* gesture(sim, b, 'dust_off');
    yield* gesture(sim, b, 'bow');
  }
}

export function* pokeScript(sim: Simulation, b: Buddy): Script {
  b.faceCamera();
  b.squash.vel += 10;
  b.play('poke_squash');
  yield* wait(sim, 0.3);
  const r = b.rng();
  if (r < 0.4) {
    yield* gesture(sim, b, 'giggle');
  } else if (r < 0.75) {
    b.play('startle', 1.2);
    yield* jump(sim, b, { height: b.size * 0.34, crouch: 0.06 });
  } else {
    yield* gesture(sim, b, 'salute');
  }
}

/** A work-state mini that is poked keeps working: just a squash and a nod */
export function pokeWhileBusy(b: Buddy): void {
  b.squash.vel += 8;
  b.play('nod');
}

export const MAKE_WAY_TRIGGER = 0.8;

export function* makeWay(sim: Simulation, b: Buddy, fromX?: number): Script {
  if (b.surface !== 'floor') return;
  const cx = fromX ?? sim.cursor.x ?? b.x;
  const reach = fromX === undefined ? sim.cursor.radius * MAKE_WAY_TRIGGER : b.size * 0.9;
  const w = sim.world;
  const off = b.x - cx;
  let dir: 1 | -1 = Math.abs(off) < 8 ? b.dir : off >= 0 ? 1 : -1;
  // Not into a wall: go the way with room
  const room = (d: 1 | -1) => (d === 1 ? w.maxX(b.size * 0.4) - b.x : b.x - w.minX(b.size * 0.4));
  if (room(dir) < b.size * 0.6 && room(-dir as 1 | -1) > room(dir)) dir = -dir as 1 | -1;
  const dist = clamp(reach + b.size * 0.25 - Math.abs(off), b.size * 0.35, b.size * 1.1);
  const target = clamp(b.x + dir * dist, b.minX, b.maxX);
  if (sim.reducedMotion) {
    b.x = target;
    return;
  }
  yield* walkTo(sim, b, target, { run: false, pace: 1.3 });
  b.faceCamera();
  yield* wait(sim, 0.2);
}

// 34. Cursor curiosity: tiptoes toward a parked cursor, stops 120 px away, peers, wanders back.
export function* cursorCuriosity(sim: Simulation, b: Buddy): Script {
  const home = b.x;
  const cx = sim.cursor.x ?? b.x;
  const cy = sim.cursor.y ?? b.y;
  const w = sim.world;
  // Stop 120 px (straight-line) from the cursor: directly below it if it is high up the screen
  const dy = Math.abs(b.centerY - cy);
  const stop = Math.sqrt(Math.max(0, 120 * 120 - dy * dy));
  const side: 1 | -1 = cx >= b.x ? -1 : 1;
  const target = w.clampX(cx + side * stop, b.size * 0.4);
  yield* walkTo(sim, b, target, { pace: 0.55 });
  if (!sim.cursor.known) return;
  b.look = { x: sim.cursor.x!, y: sim.cursor.y! };
  yield* faceYaw(sim, b, side === 1 ? -0.5 : 0.5);
  b.play('tiptoe');
  yield* wait(sim, rnd(b, 1.8, 3));
  if (chance(b, 0.5)) yield* gesture(sim, b, 'point');
  b.look = null;
  yield* wait(sim, 0.3);
  yield* turnTo(sim, b, home >= b.x ? 1 : -1);
  yield* walkTo(sim, b, w.clampX(home, b.size * 0.4), { pace: 0.8 });
}

export const ease = smooth;
