// Personal idle quirks for the people and the anime characters

import { Euler, Quaternion } from 'three';
import { addProc } from './catalog';
import { base, bump, lerp } from './clips';
import type { Pose } from './pose';

const _e = new Euler();
const _q = new Quaternion();
function twist(pose: Pose, bone: 'spine' | 'chest' | 'hips', yaw: number): void {
  _e.set(0, yaw, 0);
  _q.setFromEuler(_e);
  pose.get(bone).multiply(_q);
}

export const QUIRK_CLIPS = {
  'quirk.shibu.shakeOut': 3.0,
  'quirk.vivi.flourDust': 3.0,
  'quirk.vita.listen': 3.4,
  'quirk.victoria.drum': 3.2,
  'quirk.fumiriya.pencil': 3.2,
  'quirk.shino.squareUp': 3.2,
  'quirk.theo.duck': 3.8,
  'quirk.maya.thisOne': 3.0,
  'quirk.jonah.twoFinger': 2.6,
  'quirk.priya.breath': 3.8,
  'quirk.gus.noseTap': 3.4,
  'quirk.mei.forehand': 3.2,
} as const;

addProc(
  'quirk.shibu.shakeOut',
  (pose, t, p) => {
    base(pose, p);
    const k = bump(t, 0, 3.0, 0.35);
    const shake = bump(t, 0.25, 1.75, 0.25);
    const roll = bump(t, 1.7, 2.8, 0.25);
    for (const side of ['left', 'right'] as const) {
      const s = side === 'left' ? 1 : -1;
      pose.arm(side, {
        down: lerp(1.35, 1.0, k),
        fwd: lerp(0, 0.45, k),
        yaw: s * lerp(0, 0.1, k),
        elbow: lerp(0, 1.2, k) + Math.sin(t * 19 + (side === 'left' ? 0 : 1.7)) * 0.3 * shake,
        pronate: lerp(0, 0.5, k),
        wrist: Math.sin(t * 19 + 1) * 0.35 * shake,
      });
      pose.hand(side, lerp(0.28, 0.06, shake), 0.2);
    }
    // two slow shoulder rolls to finish
    twist(pose, 'chest', Math.sin(t * 3.4) * 0.07 * roll);
    pose.rot('spine', 0.02 * k + Math.sin(t * 3.4 + 1.6) * 0.03 * roll);
    pose.rot(
      'head',
      0.02 * k,
      Math.sin(t * 3.4) * 0.07 * roll,
      Math.sin(t * 3.4 + 1.6) * 0.04 * roll,
    );
  },
  QUIRK_CLIPS['quirk.shibu.shakeOut'],
  { oneShot: true },
);

addProc(
  'quirk.vivi.flourDust',
  (pose, t, p) => {
    base(pose, p);
    const k = bump(t, 0, 3.0, 0.4);
    const brush = bump(t, 0.5, 1.9, 0.25);
    const puff = bump(t, 2.0, 2.5, 0.2);
    pose.rot('spine', 0.05 * k);
    pose.rot('head', lerp(0, 0.28, k) - 0.18 * puff, 0, 0);
    pose.mouth = puff * 0.35;
    for (const side of ['left', 'right'] as const) {
      const s = side === 'left' ? 1 : -1;
      const stroke = Math.sin(t * 11 + (side === 'left' ? 0 : Math.PI)) * 0.1 * brush;
      pose.arm(side, {
        down: lerp(1.35, 0.78, k),
        fwd: lerp(0, 0.95, k) + stroke,
        yaw: -s * lerp(0, 0.52, k),
        elbow: lerp(0, 1.85, k),
        pronate: lerp(0, 0.8, k),
        wrist: s * stroke * 0.5,
      });
      pose.hand(side, lerp(0.28, 0.12, k), 0.35);
    }
  },
  QUIRK_CLIPS['quirk.vivi.flourDust'],
  { oneShot: true },
);

addProc(
  'quirk.vita.listen',
  (pose, t, p) => {
    base(pose, p);
    const k = bump(t, 0, 3.4, 0.45);
    const hold = bump(t, 0.6, 2.6, 0.3);
    pose.rot('head', -0.02 * k, 0.1 * hold * Math.sin(t * 1.4), -0.16 * hold);
    pose.rot('spine', 0.02 * k);
    pose.arm('right', {
      down: lerp(1.35, 0.1, k),
      fwd: lerp(0, 0.2, k),
      yaw: lerp(0, 0.05, k),
      elbow: lerp(0, 2.3, k) + Math.sin(t * 3.3) * 0.05 * hold,
      pronate: lerp(0, 0.2, k),
      wrist: lerp(0, 0.3, hold),
    });
    pose.hand('right', lerp(0.28, 0.5, k), 0.5);
    // a slow nod once the cup is back
    pose.add(
      'head',
      Math.max(0, Math.sin(Math.max(0, t - 2.4) * 4.2)) * 0.1 * bump(t, 2.4, 3.3, 0.2),
      0,
      0,
    );
  },
  QUIRK_CLIPS['quirk.vita.listen'],
  { oneShot: true },
);

addProc(
  'quirk.victoria.drum',
  (pose, t, p) => {
    base(pose, p);
    const k = bump(t, 0, 3.2, 0.4);
    const drum = bump(t, 0.5, 2.5, 0.3);
    pose.rot('spine', 0.03 * k);
    pose.rot('head', -0.05 * k, 0.28 * k, 0.06 * k);
    pose.arm('right', {
      down: lerp(1.35, 0.72, k),
      fwd: lerp(0, 0.95, k),
      yaw: lerp(0, 0.28, k),
      elbow: lerp(0, 1.45, k),
      pronate: lerp(0, 1.0, k),
      wrist: Math.max(0, Math.sin(t * 13)) * -0.12 * drum,
    });
    pose.hand('right', 0.18 + Math.abs(Math.sin(t * 6.5)) * 0.4 * drum, 0.3);
  },
  QUIRK_CLIPS['quirk.victoria.drum'],
  { oneShot: true },
);

addProc(
  'quirk.fumiriya.pencil',
  (pose, t, p) => {
    base(pose, p);
    const k = bump(t, 0, 3.2, 0.4);
    const touch = bump(t, 0.7, 2.2, 0.3);
    pose.rot('head', 0.02 * k, 0.1 * touch, 0.1 * touch);
    pose.rot('spine', 0.02 * k);
    pose.arm('left', {
      down: lerp(1.35, 0.1, k),
      fwd: lerp(0, 0.2, k),
      yaw: lerp(0, 0.05, k),
      elbow: lerp(0, 2.3, k) + Math.sin(t * 9) * 0.05 * touch,
      pronate: lerp(0, 0.2, k),
    });
    pose.hand('left', lerp(0.28, 0.85, touch), lerp(0.25, 0.1, touch));
    // a small satisfied nod
    pose.add(
      'head',
      Math.max(0, Math.sin(Math.max(0, t - 2.2) * 5)) * 0.09 * bump(t, 2.2, 3.0, 0.15),
      0,
      0,
    );
  },
  QUIRK_CLIPS['quirk.fumiriya.pencil'],
  { oneShot: true },
);

addProc(
  'quirk.shino.squareUp',
  (pose, t, p) => {
    base(pose, p);
    const k = bump(t, 0, 3.2, 0.4);
    const pat = bump(t, 0.8, 2.1, 0.2);
    const tap = Math.max(0, Math.sin(Math.max(0, t - 0.8) * 7)) * pat;
    pose.rot('spine', 0.06 * k);
    pose.rot('head', lerp(0, 0.3, k), 0, 0);
    for (const side of ['left', 'right'] as const) {
      const s = side === 'left' ? 1 : -1;
      pose.arm(side, {
        down: lerp(1.35, 0.8, k),
        fwd: lerp(0, 0.95, k) + tap * 0.1,
        yaw: -s * lerp(0, 0.34, k),
        elbow: lerp(0, 1.55, k) - tap * 0.1,
        pronate: lerp(0, 1.1, k),
      });
      pose.hand(side, lerp(0.28, 0.1, k), 0.3);
    }
    pose.add(
      'head',
      Math.max(0, Math.sin(Math.max(0, t - 2.3) * 5)) * 0.08 * bump(t, 2.3, 3.0, 0.15),
      0,
      0,
    );
  },
  QUIRK_CLIPS['quirk.shino.squareUp'],
  { oneShot: true },
);

addProc(
  'quirk.theo.duck',
  (pose, t, p) => {
    base(pose, p);
    const k = bump(t, 0, 3.8, 0.5);
    const talk = bump(t, 0.7, 2.5, 0.25);
    const pat = bump(t, 2.5, 3.3, 0.2);
    // leans toward the duck (on his right, forward), murmurs, then a gentle pat on its head
    pose.rot('spine', 0.1 * k);
    twist(pose, 'spine', -0.3 * k);
    pose.rot('head', 0.3 * k, -0.55 * k, -0.04 * k);
    pose.mouth = talk * (0.12 + Math.abs(Math.sin(t * 8.5)) * 0.22);
    pose.arm('right', {
      down: lerp(1.35, 0.85, pat),
      fwd: lerp(0, 0.7, pat),
      yaw: lerp(0, -0.35, pat),
      elbow: lerp(0, 1.1, pat) + Math.sin(t * 9) * 0.07 * pat,
      pronate: lerp(0, 0.6, pat),
    });
    pose.hand('right', lerp(0.28, 0.4, pat), 0.3);
    pose.add('head', Math.max(0, Math.sin(Math.max(0, t - 0.7) * 5.4)) * 0.08 * talk, 0, 0);
  },
  QUIRK_CLIPS['quirk.theo.duck'],
  { oneShot: true },
);

addProc(
  'quirk.maya.thisOne',
  (pose, t, p) => {
    base(pose, p);
    const k = bump(t, 0, 3.0, 0.4);
    const jab = bump(t, 0.6, 1.8, 0.2);
    const stab = Math.max(0, Math.sin(Math.max(0, t - 0.6) * 8)) * jab;
    pose.rot('spine', 0.03 * k);
    pose.rot('head', lerp(0, 0.08, k) + stab * 0.05, -0.08 * k, 0);
    pose.arm('right', {
      down: lerp(1.35, 0.5, k),
      fwd: lerp(0, 1.25, k) + stab * 0.1,
      yaw: lerp(0, 0.08, k),
      elbow: lerp(0, 0.35, k),
      pronate: lerp(0, 0.5, k),
    });
    pose.hand('right', lerp(0.28, 0.9, k), 0.9);
    pose.add(
      'head',
      Math.max(0, Math.sin(Math.max(0, t - 2.0) * 5)) * 0.1 * bump(t, 2.0, 2.8, 0.15),
      0,
      0,
    );
  },
  QUIRK_CLIPS['quirk.maya.thisOne'],
  { oneShot: true },
);

addProc(
  'quirk.jonah.twoFinger',
  (pose, t, p) => {
    base(pose, p);
    const k = bump(t, 0, 2.6, 0.35);
    const flick = bump(t, 0.9, 1.7, 0.2);
    pose.rot('head', -0.04 * k - 0.05 * flick, 0, 0.04 * k);
    pose.arm('right', {
      down: lerp(1.35, -0.1, k) + 0.5 * flick,
      fwd: lerp(0, 0.5, k) + 0.15 * flick,
      yaw: lerp(0, 0.25, k) - 0.55 * flick,
      elbow: lerp(0, 2.2, k) - 0.9 * flick,
      pronate: lerp(0, 0.3, k),
      wrist: -0.2 * flick,
    });
    pose.hand('right', lerp(0.28, 0.85, k) - 0.35 * flick, 0.5);
  },
  QUIRK_CLIPS['quirk.jonah.twoFinger'],
  { oneShot: true },
);

addProc(
  'quirk.priya.breath',
  (pose, t, p) => {
    base(pose, p);
    const k = bump(t, 0, 3.8, 0.5);
    // in over 1.3 s, a pause, out over 1.5 s
    const inhale = bump(t, 0.5, 2.0, 0.7);
    pose.rot('chest', -0.07 * inhale * k);
    pose.rot('spine', -0.025 * inhale * k);
    pose.rot('head', lerp(0.02, -0.04, inhale) * k, 0, 0);
    for (const side of ['left', 'right'] as const) {
      const s = side === 'left' ? 1 : -1;
      pose.arm(side, {
        down: lerp(1.35, 0.92, k) - 0.07 * inhale,
        fwd: lerp(0, 0.6, k),
        yaw: -s * lerp(0, 0.5, k),
        elbow: lerp(0, 1.5, k),
        pronate: lerp(0, 0.9, k),
      });
      pose.hand(side, lerp(0.28, 0.3, k), 0.3);
    }
  },
  QUIRK_CLIPS['quirk.priya.breath'],
  { oneShot: true },
);

addProc(
  'quirk.gus.noseTap',
  (pose, t, p) => {
    base(pose, p);
    const k = bump(t, 0, 3.4, 0.4);
    const tap = bump(t, 0.9, 1.9, 0.2);
    const dab = Math.max(0, Math.sin(Math.max(0, t - 0.9) * 11)) * tap;
    pose.rot('head', 0.02 * k, 0.04 * k, -0.07 * k);
    pose.arm('right', {
      down: lerp(1.35, 0.1, k),
      fwd: lerp(0, 0.5, k),
      yaw: lerp(0, 0.3, k),
      elbow: lerp(0, 2.3, k) + dab * 0.1,
      pronate: lerp(0, 0.2, k),
    });
    pose.hand('right', lerp(0.28, 0.85, k), 0.4);
    // and a slow, knowing nod
    pose.add(
      'head',
      Math.max(0, Math.sin(Math.max(0, t - 2.0) * 3.2)) * 0.13 * bump(t, 2.0, 3.2, 0.2),
      0,
      0,
    );
  },
  QUIRK_CLIPS['quirk.gus.noseTap'],
  { oneShot: true },
);

addProc(
  'quirk.mei.forehand',
  (pose, t, p) => {
    base(pose, p);
    const k = bump(t, 0, 3.2, 0.3);
    const cock = bump(t, 0.1, 0.62, 0.2);
    const swing = bump(t, 0.5, 1.15, 0.12);
    const yes = bump(t, 1.5, 2.6, 0.2);
    pose.rot('spine', 0.04 * yes, 0, 0);
    twist(pose, 'spine', (0.28 * cock - 0.5 * swing) * k);
    pose.rot('head', 0.02 * k, (-0.1 * cock + 0.18 * swing) * k, 0);
    pose.arm('right', {
      down: lerp(1.35, 0.85, k),
      fwd: lerp(lerp(0, -0.35, cock), 1.0, swing),
      yaw: lerp(lerp(0, -0.45, cock), 0.5, swing),
      elbow: lerp(0, 1.45, cock) - 0.8 * swing,
      pronate: lerp(0, 0.4, k),
      wrist: 0.2 * swing,
    });
    pose.hand('right', lerp(0.28, 0.8, cock), 0.4);
    // the small clenched "yes" with the other fist
    pose.arm('left', {
      down: lerp(1.35, 0.6, yes),
      fwd: lerp(0, 0.5, yes),
      yaw: lerp(0, 0.15, yes),
      elbow: lerp(0, 1.9, yes) - Math.sin(t * 11) * 0.06 * yes,
      pronate: lerp(0, 0.3, yes),
    });
    pose.hand('left', lerp(0.28, 1, yes), lerp(0.25, 0.7, yes));
  },
  QUIRK_CLIPS['quirk.mei.forehand'],
  { oneShot: true },
);
