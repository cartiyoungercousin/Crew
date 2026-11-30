// How a seated character fits the rebuilt furniture

export const SEAT_PULL_BACK = 0.11;

export const SEAT_LEG_WORLD_YAW = 0.6;

/** how far (radians) the legs must turn from a torso facing `yaw` */
export function seatedLegYaw(yaw: number): number {
  return Math.max(0, yaw - SEAT_LEG_WORLD_YAW);
}

export interface ReachGoal {
  anchor: 'keyboard' | 'papers' | 'button';
  /** Sideways from the anchor, toward the character's left (negative = right) */
  lateral: number;
  forward: number;
  lift: number;
}

export type ReachSpec = { left?: ReachGoal; right?: ReachGoal };

// The wrist targets.
export const REACH_GOALS: Record<'type' | 'read' | 'runCommand' | 'note', ReachSpec> = {
  type: {
    left: { anchor: 'keyboard', lateral: 0.085, forward: -0.06, lift: 0.065 },
    right: { anchor: 'keyboard', lateral: -0.085, forward: -0.06, lift: 0.065 },
  },
  read: {
    left: { anchor: 'papers', lateral: 0.0, forward: -0.07, lift: 0.07 },
    right: { anchor: 'papers', lateral: -0.2, forward: -0.05, lift: 0.075 },
  },
  runCommand: {
    left: { anchor: 'button', lateral: 0.0, forward: -0.07, lift: 0.12 },
  },
  note: {
    left: { anchor: 'papers', lateral: -0.2, forward: -0.05, lift: 0.07 },
    right: { anchor: 'papers', lateral: -0.33, forward: -0.05, lift: 0.075 },
  },
};
