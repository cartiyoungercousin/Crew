// How a seated character fits the rebuilt furniture

export const SEAT_PULL_BACK = 0.11;

export const SEAT_LEG_WORLD_YAW = 0.6;

/** The camera looks in from +x,+z: a seated agent faces it at this yaw */
const CAMERA_YAW = Math.PI / 4;

export function seatedLegYaw(yaw: number, deskYaw = Math.PI / 2): number {
  const off = Math.PI / 2 - SEAT_LEG_WORLD_YAW;
  const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
  // which side of the camera's direction the desk is on
  if (wrap(deskYaw - CAMERA_YAW) >= 0) return Math.max(0, yaw - (deskYaw - off));
  return Math.min(0, yaw - (deskYaw + off));
}

export interface ReachGoal {
  /** The prop the hand goes to */
  anchor: 'keyboard' | 'papers' | 'button';
  lateral: number;
  forward: number;
  // above the anchor's surface.
  lift: number;
}

export type ReachSpec = { left?: ReachGoal; right?: ReachGoal };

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
