// The procedural clip catalog

import { Euler, Quaternion } from 'three';
import { CLIPS, base, bump, lerp, smooth, typingPose, type Clip, type ClipParams } from './clips';
import type { Pose } from './pose';

export type HandProp = 'mug' | 'phone';

export interface CatalogClip {
  id: string;
  fn: Clip;
  /** Seconds this variant plays before the Performer may pick the next one */
  duration: number;
  // one motion that runs once and ends (a stretch, a fist pump); others loop until `duration`.
  oneShot?: boolean;
  seatedOnly?: boolean;
  prop?: HandProp;
}

const REG = new Map<string, CatalogClip>();

export function addProc(
  id: string,
  fn: Clip,
  duration: number,
  extra: Partial<Omit<CatalogClip, 'id' | 'fn' | 'duration'>> = {},
): void {
  add(id, fn, duration, extra);
}

function add(
  id: string,
  fn: Clip,
  duration: number,
  extra: Partial<Omit<CatalogClip, 'id' | 'fn' | 'duration'>> = {},
): void {
  REG.set(id, { id, fn, duration, ...extra });
}

export function procClip(id: string): CatalogClip | undefined {
  return REG.get(id);
}

export function procIds(): string[] {
  return [...REG.keys()];
}

/** Both hands resting in the lap */
function lapArms(pose: Pose, sway = 0): void {
  const arm = { down: 1.05, fwd: 0.35 + sway * 0.02, elbow: 1.0, pronate: 0.5 };
  pose.arm('left', arm);
  pose.arm('right', arm);
}

/** Right hand at the chin */
function chinArm(pose: Pose, tap = 0): void {
  pose.arm('right', { down: 0.8, fwd: 0.8, elbow: 2.25 + tap, pronate: -0.3, wrist: 0.2 });
  pose.hand('right', 0.55, 0.4);
}

const _e = new Euler();
const _q = new Quaternion();
// Add a rotation about the character's vertical axis to a bone (twisting the torso).
function twist(pose: Pose, bone: 'spine' | 'chest' | 'hips', yaw: number): void {
  _e.set(0, yaw, 0);
  _q.setFromEuler(_e);
  pose.get(bone).multiply(_q);
}

add('idle.cycle', CLIPS.idle, 10);
add('type.fast', CLIPS.editing, 7);
add('think.chin', CLIPS.thinking, 6);
add('read.pages', CLIPS.reading, 7);
add('run.button', CLIPS.running, 7);
add('web.globe', CLIPS.web, 6);
add('approval.wave', CLIPS.needs_approval, 4);
add('slump.headInHands', CLIPS.error, 4);
add('shrug.crossed', CLIPS.blocked, 5);
add('celebrate.arms', CLIPS.done, 3);
add('subagent.send', CLIPS.subagent, 6);
add('locomotion.walk', CLIPS.walk, 4);
add('locomotion.run', CLIPS.run, 4);

add(
  'idle.rest',
  (pose, t, p) => {
    base(pose, p);
    const lean = -0.1 + 0.03 * Math.sin(t * 0.6);
    pose.rot('spine', lean * 0.6);
    pose.rot('chest', lean * 0.5);
    lapArms(pose, Math.sin(t * 1.3));
    pose.rot(
      'head',
      0.02 + 0.025 * Math.sin(t * 0.5),
      0.06 * Math.sin(t * 0.33),
      0.02 * Math.sin(t * 0.41),
    );
  },
  6,
);

add(
  'idle.stretch',
  (pose, t, p) => {
    base(pose, p);
    const k = bump(t, 0.2, 3.3, 0.9);
    pose.rot('spine', -0.1 * 0.6 - k * 0.1);
    pose.rot('chest', -0.05 - k * 0.2);
    pose.arm('left', {
      down: lerp(1.05, -1.45, k),
      fwd: lerp(0.35, -0.15, k),
      elbow: lerp(1.0, 0.25, k),
      pronate: 0.5,
    });
    pose.arm('right', {
      down: lerp(1.05, -1.45, k),
      fwd: lerp(0.35, -0.15, k),
      elbow: lerp(1.0, 0.25, k),
      pronate: 0.5,
    });
    pose.hand('left', lerp(0.28, 0.55, k), 0.4).hand('right', lerp(0.28, 0.55, k), 0.4);
    pose.rot('head', lerp(0.02, -0.28, k), 0, 0);
    pose.mouth = bump(t, 0.9, 2.6, 0.5) * 0.7; // a yawn at the top of the stretch
    pose.hips.y += k * 0.01;
  },
  3.6,
  { oneShot: true },
);

add(
  'idle.yawn',
  (pose, t, p) => {
    base(pose, p);
    const k = bump(t, 0.3, 2.6, 0.7);
    pose.rot('spine', -0.08 - k * 0.04);
    pose.rot('chest', -0.05 - k * 0.1);
    pose.arm('right', {
      down: lerp(1.05, 0.55, k),
      fwd: lerp(0.35, 0.85, k),
      elbow: lerp(1.0, 2.55, k),
      pronate: lerp(0.5, -0.4, k),
    });
    pose.arm('left', { down: lerp(1.05, 0.9, k), fwd: 0.35, elbow: 1.0, pronate: 0.5 });
    pose.rot('head', lerp(0.02, -0.32, k), 0, k * 0.08);
    pose.mouth = bump(t, 0.5, 2.3, 0.5) * 0.85;
    pose.hand('right', 0.2, 0.3);
  },
  3.2,
  { oneShot: true },
);

add(
  'idle.handsBehindHead',
  (pose, t, p) => {
    base(pose, p);
    const k = bump(t, 0, 5.4, 1.0);
    pose.rot('spine', -0.14 * k + Math.sin(t * 0.6) * 0.01);
    pose.rot('chest', -0.12 * k);
    pose.rot('head', lerp(0.02, -0.12, k), Math.sin(t * 0.5) * 0.12 * k, 0.04 * k);
    for (const side of ['left', 'right'] as const) {
      pose.arm(side, {
        down: lerp(1.05, -0.35, k),
        fwd: lerp(0.35, -0.55, k),
        twist: side === 'left' ? lerp(0, 0.4, k) : lerp(0, 0.4, k),
        elbow: lerp(1.0, 2.5, k),
        pronate: lerp(0.5, 0.2, k),
        yaw: 0,
      });
      pose.hand(side, 0.45, 0.4);
    }
  },
  5.4,
  { seatedOnly: true },
);

add(
  'idle.chin',
  (pose, t, p) => {
    base(pose, p);
    pose.rot('spine', 0.04);
    pose.rot('chest', 0.02);
    const slowTap = Math.max(0, Math.sin(t * 0.9)) > 0.6 ? Math.sin(t * 10) * 0.04 : 0;
    chinArm(pose, slowTap);
    pose.arm('left', { down: 1.05, fwd: 0.4, elbow: 1.0, pronate: 0.5 });
    pose.rot('head', 0.1 + Math.sin(t * 0.4) * 0.03, 0.12 + Math.sin(t * 0.3) * 0.12, -0.12);
  },
  6,
);

add(
  'idle.tapDesk',
  (pose, t, p) => {
    base(pose, p);
    pose.rot('spine', 0.05);
    pose.rot('chest', 0.03);
    pose.arm('right', { down: 0.98, fwd: 0.72, elbow: 0.95, pronate: 1.25, wrist: 0 });
    const drum = Math.sin(t * 12);
    pose.hand('right', 0.3 + 0.25 * (0.5 + 0.5 * drum), 0.3);
    pose.arm('left', { down: 1.05, fwd: 0.4, elbow: 1.0, pronate: 0.5 });
    pose.rot('head', 0.12, Math.sin(t * 0.7) * 0.3, 0.03 * Math.sin(t * 6));
    pose.hips.y += Math.abs(Math.sin(t * 6)) * 0.004;
  },
  4,
);

add(
  'idle.phone',
  (pose, t, p) => {
    base(pose, p);
    const k = bump(t, 0, 7, 0.7);
    pose.rot('spine', 0.1 * k);
    pose.rot('chest', 0.07 * k);
    pose.rot('head', lerp(0.02, 0.42, k), Math.sin(t * 0.5) * 0.05, 0);
    for (const side of ['left', 'right'] as const) {
      const s = side === 'left' ? 1 : -1;
      pose.arm(side, {
        down: lerp(1.05, 0.7, k),
        fwd: lerp(0.35, 1.0, k),
        yaw: s * lerp(0, 0.45, k),
        elbow: lerp(1.0, 1.75, k),
        pronate: lerp(0.5, 0.9, k),
        wrist: -0.1 * k,
      });
      pose.hand(side, 0.45, 0.2 + 0.2 * Math.abs(Math.sin(t * 3 + s)));
    }
  },
  7,
  { prop: 'phone' },
);

add(
  'idle.sip',
  (pose, t, p) => {
    base(pose, p);
    const k = bump(t, 0.2, 3.9, 0.35);
    const tip = bump(t, 1.6, 2.2, 0.5);
    lapArms(pose);
    pose.arm('right', {
      down: lerp(1.05, 0.62, k),
      fwd: lerp(0.35, 0.95, k),
      elbow: lerp(1.0, 2.4, k),
      pronate: lerp(0.5, 0.1, k),
      wrist: tip * 0.35,
    });
    pose.hand('right', lerp(0.28, 0.85, k), 0.4); // fingers through the handle
    pose.rot('spine', -0.1 * 0.6 - 0.03 * k);
    // the head tips a little to meet the rim
    pose.rot('head', lerp(0.02, -0.08, tip), 0.04 * tip, 0.05 * tip);
  },
  4.2,
  { oneShot: true, prop: 'mug' },
);

add(
  'idle.lookAround',
  (pose, t, p) => {
    base(pose, p);
    lapArms(pose, Math.sin(t));
    pose.rot('spine', -0.06);
    const a = Math.sin(t * 0.9) * 0.85;
    pose.rot('head', 0.04 + Math.sin(t * 0.5) * 0.06, a, 0);
    pose.rot('neck', 0, a * 0.3, 0);
    twist(pose, 'chest', a * 0.18);
  },
  5,
);

add(
  'idle.swivel',
  (pose, t, p) => {
    base(pose, p);
    lapArms(pose);
    const a = Math.sin(t * 0.8) * 0.45;
    twist(pose, 'hips', a);
    twist(pose, 'spine', -a * 0.4);
    pose.rot('head', 0.02, -a * 0.5, 0);
  },
  5,
  { seatedOnly: true },
);

add(
  'type.slow',
  (pose, t, p) => {
    base(pose, p);
    const flow = 0.55 + 0.45 * Math.sin(t * 1.3);
    typingPose(pose, p, Math.sin(t * 13), Math.sin(t * 13 + 2.1), flow > 0.5 ? 1 : 0.2);
    pose.rot('head', 0.05 + Math.sin(t * 0.8) * 0.04, Math.sin(t * 0.6) * 0.07, 0);
  },
  7,
);

add(
  'type.lean',
  (pose, t, p) => {
    base(pose, p);
    typingPose(pose, p, Math.sin(t * 28), Math.sin(t * 28 + 2.3), 1, 0.25);
    pose.rot('head', 0.12 + Math.sin(t * 5) * 0.012, Math.sin(t * 0.7) * 0.05, 0);
  },
  6,
);

add(
  'type.scroll',
  (pose, t, p) => {
    base(pose, p);
    typingPose(pose, p, 0, 0, 0);
    pose.rot('head', 0.05, Math.sin(t * 1.4) * 0.16, 0);
    // The right hand rests on the mouse (a little further out) and rolls the wheel
    pose.arm('right', {
      down: 1.35,
      fwd: 0.5 + Math.sin(t * 1.4) * 0.03,
      yaw: -0.2,
      twist: -0.687,
      elbow: 0.7,
      pronate: 0.6,
      wrist: Math.sin(t * 1.4) * 0.12,
    });
    pose.hand('right', 0.45 + 0.1 * Math.sin(t * 5), 0.3);
  },
  6,
);

add(
  'think.hold',
  (pose, t, p) => {
    base(pose, p);
    pose.rot('spine', -0.03);
    chinArm(pose);
    pose.arm('left', { down: 1.0, fwd: 0.55, twist: -0.9, elbow: 1.7 });
    pose.rot('head', -0.15, 0.2 + Math.sin(t * 0.35) * 0.18, -0.14);
  },
  6,
);

add(
  'think.scratch',
  (pose, t, p) => {
    base(pose, p);
    pose.rot('spine', -0.04);
    const k = bump(t, 0, 5, 0.8);
    lapArms(pose);
    pose.arm('right', {
      down: lerp(1.05, -0.6, k),
      fwd: lerp(0.35, 0.35, k),
      elbow: lerp(1.0, 2.35, k) + Math.sin(t * 8) * 0.06 * k,
      pronate: lerp(0.5, 0.2, k),
    });
    pose.hand('right', 0.4, 0.4);
    pose.rot('head', -0.12 * k, 0.1 * Math.sin(t * 0.5), -0.1 * k);
  },
  5,
);

add(
  'think.lookUp',
  (pose, t, p) => {
    base(pose, p);
    const k = bump(t, 0, 6, 0.9);
    pose.rot('spine', -0.1 * k);
    pose.rot('chest', -0.08 * k);
    lapArms(pose);
    pose.rot('head', lerp(0, -0.4, k), Math.sin(t * 0.4) * 0.2 * k, 0.05 * k);
    pose.arm('left', {
      down: lerp(1.05, 0.78, k),
      fwd: lerp(0.35, 0.8, k),
      twist: lerp(0, -1.0, k),
      elbow: lerp(1.0, 2.0, k),
    });
  },
  6,
  { seatedOnly: true },
);

add(
  'read.lean',
  (pose, t, p) => {
    base(pose, p);
    pose.rot('spine', 0.26);
    pose.rot('chest', 0.12);
    pose.rot('head', 0.38, Math.sin(t * 1.4) * 0.14, -0.06);
    pose.arm('left', { down: 0.85, fwd: 1.1, yaw: 0.35, twist: -0.2, elbow: 0.95, pronate: 1.0 });
    chinArm(pose);
  },
  6,
);

add(
  'read.scan',
  (pose, t, p) => {
    base(pose, p);
    pose.rot('spine', 0.16);
    pose.rot('chest', 0.08);
    const sweep = Math.sin(t * 1.8);
    pose.rot('head', 0.34, sweep * 0.22, 0);
    for (const side of ['left', 'right'] as const) {
      const s = side === 'left' ? 1 : -1;
      pose.arm(side, {
        down: 0.78,
        fwd: 1.12,
        yaw: s * 0.4,
        twist: -0.15,
        elbow: 1.05,
        pronate: 1.0,
        wrist: 0.1,
      });
      pose.hand(side, 0.35, 0.3);
    }
  },
  6,
);

add(
  'run.focus',
  (pose, t, p) => {
    CLIPS.running(pose, t, p);
    // Same button press (the prop follows this timing), but leaning in and nodding along.
    pose.rot('spine', 0.22, 0.1, -0.1);
    pose.rot('head', 0.2 + Math.sin(t * 5) * 0.02, 0.25, 0);
  },
  7,
);

add(
  'approval.waveBoth',
  (pose, t, p) => {
    base(pose, p);
    pose.hips.y += Math.abs(Math.sin(t * 5)) * 0.03;
    pose.rot('spine', -0.05);
    pose.rot('head', -0.1, 0, Math.sin(t * 5) * 0.08);
    const w = Math.sin(t * 7);
    pose.arm('right', { down: -1.3, fwd: 0, elbow: 0.35 + w * 0.35, wrist: w * 0.2 });
    pose.arm('left', { down: -1.3, fwd: 0, elbow: 0.35 - w * 0.35, wrist: -w * 0.2 });
    pose.hand('left', 0, 0.2).hand('right', 0, 0.2);
  },
  4,
);

add(
  'approval.point',
  (pose, t, p) => {
    base(pose, p);
    pose.hips.y += Math.abs(Math.sin(t * 4)) * 0.02;
    pose.rot('spine', 0.02, 0.1, 0);
    pose.rot('head', -0.06, 0.2, -0.08);
    // Right hand up (waving for attention), left points at the screen.
    const w = Math.sin(t * 7);
    pose.arm('right', { down: -1.35, fwd: 0, elbow: 0.35 + w * 0.3, wrist: w * 0.2 });
    pose.arm('left', { down: 0.7, fwd: 1.2, yaw: -0.25, elbow: 0.25, pronate: 0.8 });
    pose.hand('right', 0, 0.2).hand('left', 0.85, 0.7);
  },
  4,
);

add(
  'celebrate.fistPump',
  (pose, t, p) => {
    base(pose, p);
    const k = bump(t, 0, 2.4, 0.25);
    const pump = Math.max(0, Math.sin(t * 9)) * k;
    pose.hips.y += Math.abs(Math.sin(t * 6)) * 0.03 * k;
    pose.rot('spine', -0.1 * k);
    pose.rot('head', -0.22 * k, Math.sin(t * 3) * 0.15 * k, 0);
    pose.arm('right', {
      down: lerp(1.35, -1.25 + pump * 0.25, k),
      fwd: lerp(0, 0.25, k),
      elbow: lerp(0, 0.7 - pump * 0.5, k),
    });
    pose.arm('left', {
      down: lerp(1.35, 0.85, k),
      fwd: lerp(0, 0.2, k),
      elbow: lerp(0, 1.6, k),
      twist: -0.4 * k,
    });
    pose.hand('right', 1, 0.7).hand('left', 0.9, 0.7);
  },
  2.6,
  { oneShot: true },
);

add(
  'celebrate.clap',
  (pose, t, p) => {
    base(pose, p);
    const k = bump(t, 0, 3.0, 0.25);
    const clap = 0.5 + 0.5 * Math.sin(t * 12);
    pose.hips.y += Math.abs(Math.sin(t * 6)) * 0.02 * k;
    pose.rot('spine', -0.05 * k);
    pose.rot('head', -0.12 * k, 0, Math.sin(t * 3) * 0.08 * k);
    for (const side of ['left', 'right'] as const) {
      const s = side === 'left' ? 1 : -1;
      pose.arm(side, {
        down: lerp(1.35, 0.7, k),
        fwd: lerp(0, 1.05, k),
        yaw: s * lerp(0, 0.55 - clap * 0.3, k),
        elbow: lerp(0, 1.3, k),
        pronate: lerp(0, 0.2, k),
      });
      pose.hand(side, 0.15, 0.3);
    }
  },
  3.2,
  { oneShot: true },
);

add(
  'celebrate.thumbsUp',
  (pose, t, p) => {
    base(pose, p);
    const k = bump(t, 0, 2.8, 0.25);
    pose.hips.y += Math.abs(Math.sin(t * 5)) * 0.02 * k;
    pose.rot('head', -0.1 * k, 0, Math.sin(t * 4) * 0.06 * k);
    for (const side of ['left', 'right'] as const) {
      pose.arm(side, {
        down: lerp(1.35, 0.5, k),
        fwd: lerp(0, 1.1, k),
        yaw: (side === 'left' ? 1 : -1) * lerp(0, 0.2, k),
        elbow: lerp(0, 1.15, k) + Math.sin(t * 6) * 0.05 * k,
        pronate: lerp(0, -0.6, k),
      });
      pose.hand(side, lerp(0.28, 1, k), lerp(0.25, 0, k));
    }
  },
  3,
  { oneShot: true },
);

add(
  'celebrate.cheer',
  (pose, t, p) => {
    base(pose, p);
    const k = bump(t, 0, 2.8, 0.25);
    pose.hips.y += Math.abs(Math.sin(t * 7)) * 0.04 * k;
    pose.rot('spine', -0.12 * k, 0, Math.sin(t * 3.5) * 0.06 * k);
    pose.rot('head', -0.3 * k, 0, Math.sin(t * 3.5) * 0.08 * k);
    for (const side of ['left', 'right'] as const) {
      const s = side === 'left' ? 1 : -1;
      pose.arm(side, {
        down: lerp(1.35, -0.9, k),
        fwd: lerp(0, -0.1, k),
        elbow: lerp(0, 0.25, k) + Math.sin(t * 9 + s) * 0.12 * k,
        wrist: Math.sin(t * 9 + s) * 0.2 * k,
      });
      pose.hand(side, 0, 0.2);
    }
    pose.mouth = 0.5 * k;
  },
  3,
  { oneShot: true },
);

add(
  'celebrate.dance',
  (pose, t, p) => {
    base(pose, p);
    const k = bump(t, 0, 3.6, 0.3);
    const beat = Math.sin(t * 6.5);
    pose.hips.y += Math.abs(beat) * 0.03 * k;
    twist(pose, 'hips', beat * 0.25 * k);
    pose.rot('spine', 0, -beat * 0.2 * k, 0);
    pose.rot('head', -0.12 * k, -beat * 0.2 * k, beat * 0.1 * k);
    pose.arm('left', {
      down: lerp(1.35, 0.1 + beat * 0.5, k),
      fwd: lerp(0, 0.5, k),
      elbow: lerp(0, 1.5, k),
    });
    pose.arm('right', {
      down: lerp(1.35, 0.1 - beat * 0.5, k),
      fwd: lerp(0, 0.5, k),
      elbow: lerp(0, 1.5, k),
    });
    pose.hand('left', 0.3, 0.3).hand('right', 0.3, 0.3);
  },
  3.8,
  { oneShot: true },
);

add(
  'slump.desk',
  (pose, t, p) => {
    base(pose, p);
    const k = smooth(t / 0.8);
    const sob = Math.sin(t * 8) * 0.01;
    pose.rot('spine', 0.5 * k + sob);
    pose.rot('chest', 0.3 * k);
    pose.rot('head', 0.35 * k + sob * 2, 0, 0.05 * k);
    for (const side of ['left', 'right'] as const) {
      pose.arm(side, {
        down: lerp(1.35, 0.95, k),
        fwd: lerp(0, 1.3, k),
        elbow: lerp(0, 0.55, k),
        pronate: lerp(0, 1.0, k),
      });
      pose.hand(side, 0.3, 0.3);
    }
  },
  5,
  { seatedOnly: true },
);

add(
  'slump.temples',
  (pose, t, p) => {
    base(pose, p);
    const k = smooth(t / 0.7);
    const rub = Math.sin(t * 5) * 0.05 * k;
    pose.rot('spine', 0.22 * k);
    pose.rot('chest', 0.1 * k);
    pose.rot('head', 0.3 * k, Math.sin(t * 1.2) * 0.12 * k, 0);
    for (const side of ['left', 'right'] as const) {
      pose.arm(side, {
        down: lerp(1.35, 0.35, k),
        fwd: lerp(0, 0.45, k),
        elbow: lerp(0, 2.5, k) + rub,
        pronate: lerp(0, -0.3, k),
      });
      pose.hand(side, 0.4, 0.4);
    }
  },
  5,
);

add(
  'slump.ceiling',
  (pose, t, p) => {
    base(pose, p);
    const k = smooth(t / 0.9);
    const breath = Math.sin(t * 1.4);
    pose.rot('spine', -0.15 * k);
    pose.rot('chest', -0.1 * k + breath * 0.02);
    pose.rot('head', -0.5 * k, Math.sin(t * 0.5) * 0.1, 0);
    pose.arm('left', { down: lerp(1.35, 1.38, k), fwd: -0.1 * k, elbow: 0.2 });
    pose.arm('right', { down: lerp(1.35, 1.38, k), fwd: -0.1 * k, elbow: 0.2 });
    pose.hand('left', 0.1, 0.2).hand('right', 0.1, 0.2);
  },
  5,
  { seatedOnly: true },
);

add(
  'shrug.open',
  (pose, t, p) => {
    base(pose, p);
    const k = bump(t % 4.2, 0.2, 2.6, 0.4);
    pose.rot('spine', -0.03);
    pose.rot('head', -0.02, 0, -0.04 + k * 0.16);
    pose.hips.y += k * 0.01;
    for (const side of ['left', 'right'] as const) {
      pose.arm(side, {
        down: lerp(1.0, 0.95, k),
        fwd: lerp(0.5, 0.55, k),
        twist: lerp(-0.3, -0.5, k),
        elbow: lerp(1.5, 1.6, k),
        pronate: lerp(0.6, -0.9, k),
        yaw: (side === 'left' ? 1 : -1) * k * 0.25,
      });
      pose.hand(side, lerp(0.28, 0.1, k), 0.1);
    }
  },
  5,
);

add(
  'wave',
  (pose, t, p) => {
    base(pose, p);
    const k = bump(t, 0, 2.2, 0.3);
    const w = Math.sin(t * 9);
    pose.rot('spine', 0.02 * k);
    pose.rot('head', -0.04 * k, 0.1 * k, -0.1 * k);
    pose.arm('right', {
      down: lerp(1.35, 0.6, k),
      fwd: lerp(0, 0.4, k),
      elbow: lerp(0.1, 1.85, k),
      pronate: lerp(0, -0.2, k),
      wrist: w * 0.3 * k,
    });
    pose.hand('right', lerp(0.28, 0, k), 0.2);
    pose.arm('left', { down: 1.3, fwd: 0, elbow: 0.2 });
  },
  2.3,
  { oneShot: true },
);

add(
  'pickUp',
  (pose, t, p) => {
    base(pose, p);
    const k = bump(t, 0, 1.0, 0.4);
    pose.rot('spine', 0.4 * k);
    pose.rot('chest', 0.2 * k);
    pose.rot('head', 0.1 * k);
    for (const side of ['left', 'right'] as const) {
      pose.arm(side, {
        down: lerp(1.35, 0.7, k),
        fwd: lerp(0, 1.1, k),
        elbow: lerp(0.1, 0.4, k),
        pronate: k * 1.0,
      });
    }
  },
  1.0,
  { oneShot: true },
);

add(
  'handOver',
  (pose, t, p) => {
    base(pose, p);
    const k = bump(t, 0, 1.4, 0.3);
    pose.rot('spine', 0.14 * k);
    pose.rot('head', 0.1 * k);
    for (const side of ['left', 'right'] as const) {
      pose.arm(side, {
        down: lerp(1.35, 0.7, k),
        fwd: lerp(0, 1.25, k),
        yaw: (side === 'left' ? 1 : -1) * 0.3 * k,
        elbow: lerp(0.1, 0.35, k),
        pronate: k * 1.1,
      });
    }
  },
  1.4,
  { oneShot: true },
);

add(
  'receive',
  (pose, t, p) => {
    base(pose, p);
    const k = bump(t, 0, 1.4, 0.3);
    pose.rot('spine', 0.1 * k);
    pose.rot('head', 0.12 * k);
    for (const side of ['left', 'right'] as const) {
      pose.arm(side, {
        down: lerp(1.35, 0.75, k),
        fwd: lerp(0, 1.1, k),
        yaw: (side === 'left' ? 1 : -1) * 0.25 * k,
        elbow: lerp(0.1, 0.95, k),
        pronate: lerp(0, -0.5, k),
      });
      pose.hand(side, 0.15, 0.2);
    }
  },
  1.4,
  { oneShot: true },
);

add(
  'idle.stand',
  (pose, t, p) => {
    base(pose, p);
    pose.rot('spine', -0.02 + 0.01 * Math.sin(t * 0.6));
    pose.rot('head', 0.02 + 0.02 * Math.sin(t * 0.5), 0.07 * Math.sin(t * 0.33), 0);
  },
  6,
);

export type { ClipParams };
