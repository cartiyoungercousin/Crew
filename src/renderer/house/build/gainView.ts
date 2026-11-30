// Floating gains in the house (Crew House C8)

export const GAIN_NEAR_M = 5;
/** Past this many metres nobody sees a number over a person */
export const GAIN_FAR_M = 14;

export interface GainSight {
  distance: number;
  // The agent is on the floor the user is on (or the user looks through the stair well: pass true
  // then).
  sameLevel: boolean;
  // nothing solid between the eye and the head.
  lineOfSight: boolean;
  onScreen: boolean;
}

export function gainShown(s: GainSight): boolean {
  return s.sameLevel && s.lineOfSight && s.onScreen && s.distance <= GAIN_FAR_M;
}

// 1 up close, down to 0.7 at the far limit (the number shrinks with distance, like a name tag).
export function gainScale(distance: number): number {
  const t = Math.min(1, Math.max(0, (distance - GAIN_NEAR_M) / (GAIN_FAR_M - GAIN_NEAR_M)));
  return 1 - 0.3 * t;
}

export function gainOpacity(distance: number): number {
  const t = Math.min(1, Math.max(0, (distance - GAIN_NEAR_M) / (GAIN_FAR_M - GAIN_NEAR_M)));
  return 1 - 0.45 * t;
}
