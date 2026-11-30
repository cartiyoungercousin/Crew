// where a character's head turns to look. Pure math (no three.js).

const TWO_PI = Math.PI * 2;

function shortest(from: number, to: number): number {
  let d = (to - from) % TWO_PI;
  if (d > Math.PI) d -= TWO_PI;
  if (d <= -Math.PI) d += TWO_PI;
  return d;
}

export interface Gaze {
  /** turn to the character's left (positive), relative to where its body faces */
  yaw: number;
  /** Positive = look down */
  pitch: number;
}

const MAX_YAW = 1.0;
const MAX_PITCH = 0.55;

export function gazeAngles(
  hx: number,
  hy: number,
  hz: number,
  tx: number,
  ty: number,
  tz: number,
  facingYaw: number,
): Gaze {
  const dx = tx - hx;
  const dy = ty - hy;
  const dz = tz - hz;
  const horizontal = Math.hypot(dx, dz);
  const yaw = Math.max(-MAX_YAW, Math.min(MAX_YAW, shortest(facingYaw, Math.atan2(dx, dz))));
  const pitch = Math.max(
    -MAX_PITCH,
    Math.min(MAX_PITCH, Math.atan2(-dy, Math.max(0.0001, horizontal))),
  );
  return { yaw, pitch };
}
