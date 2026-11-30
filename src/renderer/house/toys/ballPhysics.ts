export interface BallRayHit {
  // distance along the ray.
  t: number;
  nx: number;
  ny: number;
  nz: number;
}

export type BallRay = (
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  far: number,
) => BallRayHit | null;

export interface Ball {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  resting: boolean;
  slow: number;
  // The visible spin (radians), from the distance it rolled.
  roll: number;
  ax: number;
  az: number;
}

export const BALL_RADIUS = 0.11;
export const GRAVITY = 9.8;
export const RESTITUTION = 0.62;
export const SURFACE_KEEP = 0.86;
export const ROLL_DRAG = 1.1;
export const TOSS_SPEED = 6.2;
const STEP = 1 / 120;
const REST_SPEED = 0.12;
const REST_AFTER = 0.4;

export function tossBall(
  from: { x: number; y: number; z: number },
  dir: { x: number; y: number; z: number },
  speed = TOSS_SPEED,
  up = 0.22,
): Ball {
  const len = Math.hypot(dir.x, dir.y, dir.z) || 1;
  // a toss goes a little up from where you look, like a real underarm throw
  const vx = (dir.x / len) * speed;
  const vy = (dir.y / len + up) * speed;
  const vz = (dir.z / len) * speed;
  return { ...from, vx, vy, vz, resting: false, slow: 0, roll: 0, ax: 1, az: 0 };
}

export function stepBall(b: Ball, dt: number, ray: BallRay): number[] {
  const bounces: number[] = [];
  if (b.resting) return bounces;
  let left = Math.min(dt, 0.1);
  while (left > 1e-6) {
    const h = Math.min(STEP, left);
    left -= h;
    b.vy -= GRAVITY * h;
    const mx = b.vx * h;
    const my = b.vy * h;
    const mz = b.vz * h;
    let onFloor = false;
    const len = Math.hypot(mx, my, mz);
    // resting on a floor is a contact too (the move straight down is tiny then)
    const below = ray(b.x, b.y, b.z, 0, -1, 0, BALL_RADIUS + 0.02);
    if (below && below.ny > 0.7) onFloor = true;
    if (len > 1e-9) {
      const dx = mx / len;
      const dy = my / len;
      const dz = mz / len;
      const hit = ray(b.x, b.y, b.z, dx, dy, dz, len + BALL_RADIUS);
      if (!hit || hit.t > len + BALL_RADIUS) {
        b.x += mx;
        b.y += my;
        b.z += mz;
      } else {
        // move up to the contact, then reflect the velocity (the rest of this tiny sub-step is
        // dropped)
        const go = Math.max(0, hit.t - BALL_RADIUS - 1e-4);
        b.x += dx * go;
        b.y += dy * go;
        b.z += dz * go;
        const vn = b.vx * hit.nx + b.vy * hit.ny + b.vz * hit.nz;
        if (vn < 0) {
          const tx = b.vx - vn * hit.nx;
          const ty = b.vy - vn * hit.ny;
          const tz = b.vz - vn * hit.nz;
          const impact = -vn;
          const e = impact < 0.6 ? 0 : RESTITUTION;
          b.vx = tx * SURFACE_KEEP - e * vn * hit.nx;
          b.vy = ty * SURFACE_KEEP - e * vn * hit.ny;
          b.vz = tz * SURFACE_KEEP - e * vn * hit.nz;
          if (impact > 0.6) bounces.push(impact);
        }
        if (hit.ny > 0.7) onFloor = true;
      }
    }
    // a glancing move can skim into the floor without the ray along it seeing it: lift the ball
    // back onto the floor
    const under = ray(b.x, b.y + BALL_RADIUS, b.z, 0, -1, 0, BALL_RADIUS * 2 + 0.01);
    if (under && under.ny > 0.7 && under.t < BALL_RADIUS * 2) {
      b.y += BALL_RADIUS * 2 - under.t;
      if (b.vy < 0) {
        const impact = -b.vy;
        b.vy = impact > 0.6 ? impact * RESTITUTION : 0;
        if (impact > 0.6) bounces.push(impact);
      }
      onFloor = true;
    }
    if (onFloor) {
      // rolling: drag on the floor, the spin follows the distance
      const sp = Math.hypot(b.vx, b.vz);
      if (sp > 1e-6) {
        const keep = Math.max(0, sp - ROLL_DRAG * h) / sp;
        b.vx *= keep;
        b.vz *= keep;
        b.ax = b.vz / sp;
        b.az = -b.vx / sp;
        b.roll += (sp * keep * h) / BALL_RADIUS;
      }
      if (b.vy < 0) b.vy = 0;
      const total = Math.hypot(b.vx, b.vy, b.vz);
      b.slow = total < REST_SPEED ? b.slow + h : 0;
      if (b.slow >= REST_AFTER) {
        b.vx = b.vy = b.vz = 0;
        b.resting = true;
        break;
      }
    } else {
      const sp = Math.hypot(b.vx, b.vz);
      if (sp > 1e-6) {
        b.ax = b.vz / sp;
        b.az = -b.vx / sp;
        b.roll += (sp * h) / BALL_RADIUS;
      }
    }
  }
  return bounces;
}

export function predictArc(
  from: { x: number; y: number; z: number },
  dir: { x: number; y: number; z: number },
  speed: number,
  ray: BallRay,
  maxTime = 1.6,
  every = 0.05,
  up = 0.22,
): {
  points: { x: number; y: number; z: number }[];
  landed: { x: number; y: number; z: number } | null;
} {
  const b = tossBall(from, dir, speed, up);
  const points: { x: number; y: number; z: number }[] = [];
  const dt = 1 / 120;
  let next = every;
  for (let t = 0; t < maxTime; t += dt) {
    const before = { vx: b.vx, vy: b.vy, vz: b.vz };
    const bounces = stepBall(b, dt, ray);
    const turned = before.vx * b.vx + before.vy * b.vy + before.vz * b.vz < 0 || bounces.length > 0;
    if (t >= next) {
      points.push({ x: b.x, y: b.y, z: b.z });
      next += every;
    }
    if (turned || b.resting) return { points, landed: { x: b.x, y: b.y, z: b.z } };
  }
  return { points, landed: null };
}
