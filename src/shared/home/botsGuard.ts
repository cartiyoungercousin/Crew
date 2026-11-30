export type GuardPhase = 'post' | 'chase' | 'bonk' | 'return';

export interface GuardState {
  phase: GuardPhase;
  x: number;
  z: number;
  yaw: number;
  alert: number;
  /** Seconds into the bonk swing */
  swing: number;
  cooldown: number;
  // The bonk landed this swing (the renderer applies the knockback once).
  struck: boolean;
}

export const GUARD = {
  alertRadius: 22,
  /** he stays on it this long after the last prank */
  alertSeconds: 12,
  speed: 4.6,
  reach: 1.35,
  swingSeconds: 0.6,
  hitAt: 0.3,
  cooldownSeconds: 5,
  /** The knockback the player gets (metres, over `knockSeconds`) */
  knockMeters: 1.6,
  knockSeconds: 0.35,
  leash: 34,
  homeRadius: 0.35,
} as const;

export function guardAt(x: number, z: number, yaw: number): GuardState {
  return { phase: 'post', x, z, yaw, alert: 0, swing: 0, cooldown: 0, struck: false };
}

export interface GuardInput {
  dt: number;
  post: { x: number; z: number; yaw: number };
  /** The prankster: lot-local position, or null when nobody is in the street */
  player: { x: number; z: number } | null;
  /** A prank toy was used this frame within the alert radius (or at his house) */
  prank: boolean;
}

export interface GuardStep {
  state: GuardState;
  knock: { dx: number; dz: number; seconds: number } | null;
}

function turn(from: number, to: number, maxStep: number): number {
  let d = (to - from) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return Math.abs(d) <= maxStep ? to : from + Math.sign(d) * maxStep;
}

export function stepGuard(prev: GuardState, input: GuardInput): GuardStep {
  const s: GuardState = { ...prev, struck: false };
  const { dt, post, player } = input;
  s.cooldown = Math.max(0, s.cooldown - dt);
  if (
    input.prank &&
    player &&
    Math.hypot(player.x - post.x, player.z - post.z) <= GUARD.alertRadius
  )
    s.alert = GUARD.alertSeconds;
  else s.alert = Math.max(0, s.alert - dt);
  let knock: GuardStep['knock'] = null;

  const toward = (tx: number, tz: number, speed: number): number => {
    const dx = tx - s.x;
    const dz = tz - s.z;
    const d = Math.hypot(dx, dz);
    s.yaw = turn(s.yaw, Math.atan2(dx, dz), dt * 12);
    const step = Math.min(d, speed * dt);
    if (d > 1e-6) {
      s.x += (dx / d) * step;
      s.z += (dz / d) * step;
    }
    return d - step;
  };

  switch (s.phase) {
    case 'post':
      s.yaw = turn(s.yaw, (post.yaw * Math.PI) / 180, dt * 6);
      if (s.alert > 0 && player) s.phase = 'chase';
      break;
    case 'chase': {
      const away = Math.hypot(s.x - post.x, s.z - post.z);
      if (!player || s.alert <= 0 || away > GUARD.leash) {
        s.phase = 'return';
        break;
      }
      const left = toward(player.x, player.z, GUARD.speed);
      if (left <= GUARD.reach && s.cooldown <= 0) {
        s.phase = 'bonk';
        s.swing = 0;
        s.yaw = Math.atan2(player.x - s.x, player.z - s.z);
      } else if (left <= GUARD.reach) {
        // within reach but just bonked: hold here until the cooldown is over (or he gives up)
        s.yaw = Math.atan2(player.x - s.x, player.z - s.z);
      }
      break;
    }
    case 'bonk': {
      const before = s.swing;
      s.swing += dt;
      if (before < GUARD.hitAt && s.swing >= GUARD.hitAt) {
        s.struck = true;
        if (player) {
          const dx = player.x - s.x;
          const dz = player.z - s.z;
          const d = Math.hypot(dx, dz) || 1;
          knock = {
            dx: (dx / d) * GUARD.knockMeters,
            dz: (dz / d) * GUARD.knockMeters,
            seconds: GUARD.knockSeconds,
          };
        } else {
          knock = null;
        }
      }
      if (s.swing >= GUARD.swingSeconds) {
        s.phase = 'return';
        s.cooldown = GUARD.cooldownSeconds;
        s.swing = 0;
        s.alert = 0;
      }
      break;
    }
    case 'return': {
      const left = toward(post.x, post.z, GUARD.speed * 0.8);
      if (left <= GUARD.homeRadius) {
        s.phase = 'post';
        s.x = post.x;
        s.z = post.z;
      } else if (s.alert > 0 && player && s.cooldown <= 0) s.phase = 'chase';
      break;
    }
  }
  return { state: s, knock };
}

// Is a spot near enough to the guard's post that a prank there brings him out?
export function withinAlert(post: { x: number; z: number }, x: number, z: number): boolean {
  return Math.hypot(x - post.x, z - post.z) <= GUARD.alertRadius;
}
