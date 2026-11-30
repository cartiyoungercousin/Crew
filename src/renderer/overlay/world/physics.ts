// Ballistic motion for tossed minis and balls

import { clamp } from './math';

export const GRAVITY = 1500;

export interface Body {
  x: number;
  y: number;
  vx: number;
  vy: number;
  bounces: number;
  // Wall bounces so far.
  wallHits: number;
}

export interface BounceWorld {
  floorY: number;
  minX: number;
  maxX: number;
  minY: number;
}

export interface BounceOptions {
  gravity?: number;
  // Energy kept per bounce (the brief: 0.45 for tossed minis).
  restitution?: number;
  maxBounces?: number;
  maxWallHits?: number;
  /** Fraction of the sideways speed kept at each floor bounce */
  friction?: number;
  settleSpeed?: number;
}

export type BounceEvent =
  | { kind: 'bounce'; speed: number }
  | { kind: 'wall'; speed: number }
  | { kind: 'ceiling'; speed: number }
  | { kind: 'landed'; speed: number }
  | null;

export function stepBody(
  body: Body,
  dt: number,
  world: BounceWorld,
  options: BounceOptions = {},
): BounceEvent {
  const g = options.gravity ?? GRAVITY;
  const rest = options.restitution ?? 0.45;
  const maxBounces = options.maxBounces ?? 2;
  const maxWall = options.maxWallHits ?? 2;
  const friction = options.friction ?? 0.78;
  const settle = options.settleSpeed ?? 140;

  body.vy += g * dt;
  body.x += body.vx * dt;
  body.y += body.vy * dt;
  let event: BounceEvent = null;

  if (body.x < world.minX || body.x > world.maxX) {
    const left = body.x < world.minX;
    body.x = left ? world.minX : world.maxX;
    if (body.wallHits < maxWall && Math.abs(body.vx) > 60) {
      event = { kind: 'wall', speed: Math.abs(body.vx) };
      body.vx = -body.vx * rest;
      body.wallHits++;
    } else body.vx = 0;
  }

  if (body.y < world.minY) {
    body.y = world.minY;
    if (body.vy < 0) {
      event = { kind: 'ceiling', speed: -body.vy };
      body.vy = -body.vy * rest * 0.6;
    }
  }

  if (body.y >= world.floorY && body.vy > 0) {
    const impact = body.vy;
    body.y = world.floorY;
    if (body.bounces < maxBounces && impact > settle) {
      body.bounces++;
      body.vy = -impact * rest;
      body.vx *= friction;
      event = { kind: 'bounce', speed: impact };
    } else {
      body.vy = 0;
      event = { kind: 'landed', speed: impact };
    }
  }
  return event;
}

export function launchVelocity(
  dx: number,
  dy: number,
  time: number,
  gravity = GRAVITY,
): { vx: number; vy: number } {
  const t = Math.max(0.05, time);
  return { vx: dx / t, vy: dy / t - 0.5 * gravity * t };
}

export const peakHeight = (v: number, gravity = GRAVITY): number => (v * v) / (2 * gravity);

/** The upward launch speed that reaches `height` px */
export const speedForHeight = (height: number, gravity = GRAVITY): number =>
  Math.sqrt(2 * gravity * Math.max(0, height));

export const airTime = (v: number, gravity = GRAVITY): number => (2 * Math.abs(v)) / gravity;

export function limitSpeed(vx: number, vy: number, max: number): { vx: number; vy: number } {
  const s = Math.hypot(vx, vy);
  if (s <= max || s === 0) return { vx, vy };
  const k = clamp(max / s, 0, 1);
  return { vx: vx * k, vy: vy * k };
}
