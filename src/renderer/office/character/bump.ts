export const BUMP_SECONDS = 0.9;
export const BUMP_LEAN = 0.2;
export const BUMP_SHIFT = 0.09;
export const BUMP_SQUASH = 0.07;

export interface BumpPose {
  // 0..1 how far into the lunge (0 = at rest).
  amount: number;
  scaleY: number;
  scaleXZ: number;
}

const REST: BumpPose = { amount: 0, scaleY: 1, scaleXZ: 1 };

const easeOutCubic = (x: number) => 1 - (1 - x) ** 3;
const easeInOutSine = (x: number) => -(Math.cos(Math.PI * x) - 1) / 2;

export function bumpPose(t: number, reducedMotion: boolean): BumpPose {
  if (reducedMotion || !(t >= 0) || t >= BUMP_SECONDS) return REST;
  const lunge = 0.25;
  const hold = 0.12;
  let amount: number;
  if (t < lunge) amount = easeOutCubic(t / lunge);
  else if (t < lunge + hold) amount = 1;
  else amount = 1 - easeInOutSine((t - lunge - hold) / (BUMP_SECONDS - lunge - hold));
  // Squash while leaning in, springing back as the lean releases.
  const squash = Math.sin(Math.min(1, amount) * Math.PI * 0.5) * BUMP_SQUASH;
  return { amount, scaleY: 1 - squash, scaleXZ: 1 + squash * 0.6 };
}

export function bumpDirection(
  from: { x: number; z: number },
  to: { x: number; z: number } | null,
): { x: number; z: number } | null {
  if (!to) return null;
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  const len = Math.hypot(dx, dz);
  return len < 0.05 ? null : { x: dx / len, z: dz / len };
}
