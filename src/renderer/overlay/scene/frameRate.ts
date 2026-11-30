import type { Buddy } from '../sim/Buddy';
import type { Simulation } from '../sim/Simulation';
import type { PoseId } from '../sim/vocab';

export type Activity = 'active' | 'calm' | 'asleep';

export const FPS_ACTIVE = 30;
export const FPS_CALM = 12;
export const FPS_ASLEEP = 2;

export function targetFps(activity: Activity | 'hidden'): number {
  switch (activity) {
    case 'active':
      return FPS_ACTIVE;
    case 'calm':
      return FPS_CALM;
    case 'asleep':
      return FPS_ASLEEP;
    case 'hidden':
      return 0;
  }
}

/** Poses that are asleep: breathing only */
const ASLEEP_POSES: ReadonlySet<PoseId> = new Set<PoseId>(['sit_lean']);
/** Poses fast enough that 12 fps would look choppy */
const LIVELY_POSES: ReadonlySet<PoseId> = new Set<PoseId>([
  'press',
  'cheer',
  'keeper',
  'juggle',
  'crouch',
  'jump_up',
  'jump_down',
  'tumble',
  'dangle',
  'kick_ready',
  'ride',
  'carry_back',
]);

export function buddyActivity(b: Buddy, reduced: boolean): Activity {
  if (b.held || b.surface === 'air' || b.gait !== 'stand') return 'active';
  if (b.gesture !== null || b.upper === 'flag' || b.upper === 'think') return 'active';
  if (LIVELY_POSES.has(b.pose)) return 'active';
  if (b.pop < 1 || b.tilt !== 0) return 'active';
  if (b.squash.value > 0.02 || b.squash.value < -0.02) return 'active';
  if (ASLEEP_POSES.has(b.pose)) return 'asleep';
  if (reduced && b.pose === 'stand') return 'asleep';
  return 'calm';
}

// the activity of the whole overlay: the busiest buddy decides.
export function overallActivity(
  sim: Simulation,
  dragging: boolean,
  recentChange: boolean,
): Activity {
  if (dragging || recentChange || sim.fx.length > 0) return 'active';
  // A session (a nap pile, a coffee chat) is as lively as its members: a pile of sleepers is not 30
  // fps.
  for (const session of sim.sessions)
    for (const m of session.members)
      if (buddyActivity(m, sim.reducedMotion) === 'active') return 'active';
  for (const p of sim.props) if (p.physics || p.ttl > 0 || p.owner === null) return 'active';
  let level: Activity = 'asleep';
  for (const b of sim.order) {
    const a = buddyActivity(b, sim.reducedMotion);
    if (a === 'active') return 'active';
    if (a === 'calm') level = 'calm';
  }
  return level;
}
