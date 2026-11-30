export const ARM_LENGTH = 2.6;
export const ARM_MIN = 0.45;
export const ARM_PADDING = 0.22;
export const ARM_RELEASE_RATE = 3;

// The longest arm that keeps `padding` clear of a wall `hit` metres along it (null = nothing in the
// way)
export function resolveArm(
  desired: number,
  hit: number | null,
  padding = ARM_PADDING,
  min = ARM_MIN,
): number {
  if (hit === null) return desired;
  return Math.min(desired, Math.max(min, hit - padding));
}

export function easeArm(current: number, goal: number, dt: number, reduced = false): number {
  if (goal <= current || reduced) return goal;
  return current + (goal - current) * (1 - Math.exp(-ARM_RELEASE_RATE * dt));
}
