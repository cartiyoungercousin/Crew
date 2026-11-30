export const EYE_HEIGHT = 1.6;
export const WALK_SPEED = 2.3;
export const JOG_SPEED = 4.2;
// How fast the speed follows the keys (m/s per second): about 0.15 s to get going, a little less to
// stop
export const ACCEL = 18;
export const DECEL = 24;
/** Mouse look: radians per pixel at sensitivity 1 */
export const RAD_PER_PIXEL = 0.0022;
export const PITCH_LIMIT = (85 * Math.PI) / 180;
export const FOV_DEFAULT = 75;
export const JOG_FOV_KICK = 3;

export interface Look {
  yaw: number;
  pitch: number;
}

export function wrapAngle(a: number): number {
  const t = Math.PI * 2;
  let v = (a + Math.PI) % t;
  if (v < 0) v += t;
  return v - Math.PI;
}

export function applyLook(
  look: Look,
  dx: number,
  dy: number,
  sensitivity: number,
  invertY: boolean,
): Look {
  const k = RAD_PER_PIXEL * sensitivity;
  const yaw = wrapAngle(look.yaw - dx * k);
  const pitch = Math.max(
    -PITCH_LIMIT,
    Math.min(PITCH_LIMIT, look.pitch + dy * k * (invertY ? 1 : -1)),
  );
  return { yaw, pitch };
}

export interface MoveKeys {
  forward: boolean;
  back: boolean;
  left: boolean;
  right: boolean;
}

export function wishDirection(keys: MoveKeys, yaw: number): { x: number; z: number } {
  const f = (keys.forward ? 1 : 0) - (keys.back ? 1 : 0);
  const s = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
  if (f === 0 && s === 0) return { x: 0, z: 0 };
  const fx = Math.sin(yaw);
  const fz = Math.cos(yaw);
  const rx = -Math.cos(yaw);
  const rz = Math.sin(yaw);
  const x = fx * f + rx * s;
  const z = fz * f + rz * s;
  const len = Math.hypot(x, z);
  return { x: x / len, z: z / len };
}

export function approachVelocity(
  v: { x: number; z: number },
  target: { x: number; z: number },
  dt: number,
): { x: number; z: number } {
  const dx = target.x - v.x;
  const dz = target.z - v.z;
  const d = Math.hypot(dx, dz);
  if (d < 1e-6) return { x: target.x, z: target.z };
  const speeding = Math.hypot(target.x, target.z) >= Math.hypot(v.x, v.z);
  const step = Math.min(d, (speeding ? ACCEL : DECEL) * dt);
  return { x: v.x + (dx / d) * step, z: v.z + (dz / d) * step };
}

export function targetSpeed(jog: boolean): number {
  return jog ? JOG_SPEED : WALK_SPEED;
}

export interface Bob {
  phase: number;
}

export function headBob(
  bob: Bob,
  distance: number,
  speed: number,
  enabled: boolean,
): { y: number; x: number } {
  if (!enabled || speed < 0.2) {
    // settle: the phase rounds to the nearest rest point so the eye returns smoothly
    bob.phase *= 0.9;
    return { y: 0, x: 0 };
  }
  bob.phase += distance * 2.6;
  const k = Math.min(1, speed / WALK_SPEED);
  const jog = speed > WALK_SPEED * 1.3 ? 1.5 : 1;
  return {
    y: Math.abs(Math.sin(bob.phase)) * 0.034 * k * jog - 0.012,
    x: Math.sin(bob.phase) * 0.012 * k * jog,
  };
}

export function fovTarget(base: number, jogging: boolean, reducedMotion: boolean): number {
  return base + (jogging && !reducedMotion ? JOG_FOV_KICK : 0);
}

/** Ease a value toward a target (exponential), at `rate` per second */
export function easeToward(current: number, target: number, rate: number, dt: number): number {
  return current + (target - current) * (1 - Math.exp(-rate * dt));
}

export function lookDirection(look: Look): { x: number; y: number; z: number } {
  const c = Math.cos(look.pitch);
  return { x: Math.sin(look.yaw) * c, y: Math.sin(look.pitch), z: Math.cos(look.yaw) * c };
}

/** the compass heading in degrees (0 = north, +z is north in the house's frame is NOT assumed */
export function compassDegrees(yaw: number): number {
  // facing -z is north (0), facing +x is east (90), facing +z is south (180), facing -x is west
  // (270)
  const deg = (Math.atan2(Math.sin(yaw), -Math.cos(yaw)) * 180) / Math.PI;
  return (deg + 360) % 360;
}

const POINTS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const;

export function compassPoint(deg: number): (typeof POINTS)[number] {
  return POINTS[Math.round((((deg % 360) + 360) % 360) / 45) % 8] as (typeof POINTS)[number];
}
