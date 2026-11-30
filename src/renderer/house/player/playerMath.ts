export const EYE_HEIGHT = 1.6;
export const CROUCH_EYE = 1.0;
export const WALK_SPEED = 2.3;
export const SPRINT_SPEED = 5.0;
/** The old name: the avatar's run pose and the FOV kick still say jog */
export const JOG_SPEED = SPRINT_SPEED;
export const CROUCH_SPEED = 1.3;
export const JUMP_SPEED = 5.6;
// A jump still works this long after walking off an edge
export const COYOTE_TIME = 0.12;
export const JUMP_BUFFER = 0.15;
export const AIR_CONTROL = 0.35;
export const ACCEL = 18;
export const DECEL = 24;
export const RAD_PER_PIXEL = 0.0022;
export const PITCH_LIMIT = (85 * Math.PI) / 180;
export const FOV_DEFAULT = 75;
export const JOG_FOV_KICK = 5;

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

// turn the view by a mouse movement (pixels).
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
  control = 1,
): { x: number; z: number } {
  const dx = target.x - v.x;
  const dz = target.z - v.z;
  const d = Math.hypot(dx, dz);
  if (d < 1e-6) return { x: target.x, z: target.z };
  const speeding = Math.hypot(target.x, target.z) >= Math.hypot(v.x, v.z);
  const step = Math.min(d, (speeding ? ACCEL : DECEL) * control * dt);
  return { x: v.x + (dx / d) * step, z: v.z + (dz / d) * step };
}

// The speed the keys ask for: sprinting with shift, slow crouched (crouching wins), walking
// otherwise.
export function targetSpeed(sprint: boolean, crouch = false): number {
  if (crouch) return CROUCH_SPEED;
  return sprint ? SPRINT_SPEED : WALK_SPEED;
}

export interface JumpClock {
  sinceGround: number;
  buffered: number;
}

export function jumpNow(
  clock: JumpClock,
  grounded: boolean,
  pressed: boolean,
  dt: number,
  allowed = true,
): boolean {
  clock.sinceGround = grounded ? 0 : clock.sinceGround + dt;
  clock.buffered = pressed ? JUMP_BUFFER : Math.max(0, clock.buffered - dt);
  if (!allowed || clock.buffered <= 0 || clock.sinceGround > COYOTE_TIME) return false;
  clock.buffered = 0;
  clock.sinceGround = COYOTE_TIME + 1; // one take-off per ground contact
  return true;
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

export function easeToward(current: number, target: number, rate: number, dt: number): number {
  return current + (target - current) * (1 - Math.exp(-rate * dt));
}

export function lookDirection(look: Look): { x: number; y: number; z: number } {
  const c = Math.cos(look.pitch);
  return { x: Math.sin(look.yaw) * c, y: Math.sin(look.pitch), z: Math.cos(look.yaw) * c };
}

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
