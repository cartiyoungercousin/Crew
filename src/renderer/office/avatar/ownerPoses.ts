import { addProc } from '../character/catalog';
import { bump, lerp, smooth, type Clip, type ClipParams } from '../character/clips';
import type { Pose } from '../character/pose';

export const LOUNGE_HIPS_Y = 0.4;
export const FLIP_SECONDS = 2.4;

function ownerBase(pose: Pose, p: ClipParams): void {
  if (p.seated) {
    const hipsY = p.hipsY ?? 0.72;
    pose.hips.y = -(hipsY - LOUNGE_HIPS_Y);
    pose.hips.z = -0.07;
    pose.rot('hips', -0.24);
    pose.rot('spine', -0.08);
    pose.rot('chest', -0.06);
    pose.leg('left', { flex: 1.22, knee: 0.85, out: 0.12, foot: 0.12 });
    pose.leg('right', { flex: 1.3, knee: 0.7, out: 0.1, foot: 0.12 });
  }
  pose.arm('left', { down: 1.35 });
  pose.arm('right', { down: 1.35 });
}

function holdPaper(pose: Pose, lower = 0): void {
  const down = 1.18 + lower * 0.18;
  const fwd = 1.0 - lower * 0.2;
  const elbow = 1.05 + lower * 0.1;
  pose.arm('left', { down, fwd, yaw: -0.3, elbow, pronate: 0.9 });
  pose.arm('right', { down, fwd, yaw: 0.3, elbow, pronate: 0.9 });
  // fingers curled around the side edges, thumbs on the front
  pose.hand('left', 0.8, 0.45).hand('right', 0.8, 0.45);
}

const reg = (
  name: string,
  fn: (pose: Pose, t: number, p: ClipParams) => void,
  seconds: number,
  oneShot = true,
): void => addProc(`owner.${name}`, fn as Clip, seconds, { oneShot, seatedOnly: false });

reg(
  'read',
  (pose, t, p) => {
    ownerBase(pose, p);
    // eyes on the paper: the head dips a little and drifts as the reader moves down the column
    pose.rot(
      'head',
      0.3 + Math.sin(t * 0.7) * 0.03,
      Math.sin(t * 0.33) * 0.12,
      Math.sin(t * 0.21) * 0.02,
    );
    pose.rot('neck', 0.08);
    holdPaper(pose);
    pose.arm('left', {
      down: 1.12,
      fwd: 0.78,
      yaw: -0.3,
      elbow: 1.5,
      pronate: 0.9,
      wrist: Math.sin(t * 0.9) * 0.03,
    });
  },
  8,
  false,
);

reg(
  'flip',
  (pose, t, p) => {
    ownerBase(pose, p);
    const k = bump(t, 0.2, FLIP_SECONDS - 0.2, 0.5);
    pose.rot('head', 0.2 + 0.04 * k, 0.1 * k);
    holdPaper(pose);
    // the right hand lets go of the corner and swings across (the prop's sheet turns with
    // `flipAmount`)
    pose.arm('right', {
      down: lerp(1.12, 0.95, k),
      fwd: lerp(0.78, 0.95, k),
      yaw: lerp(0.3, -0.35, smooth((t - 0.8) / 0.9)),
      elbow: lerp(1.5, 1.2, k),
      pronate: 0.9,
    });
  },
  FLIP_SECONDS,
);

// 0..1..0: how far the page is turned at clip time t (the newspaper prop's hinged sheet follows
// it).
export function flipAmount(t: number): number {
  return bump(t, 0.7, FLIP_SECONDS - 0.2, 0.6);
}

reg(
  'sip',
  (pose, t, p) => {
    ownerBase(pose, p);
    const k = bump(t, 0.2, 4.0, 0.7);
    const sip = bump(t, 1.4, 2.8, 0.5);
    pose.rot('head', 0.16 - 0.08 * sip, 0.12 * k, 0);
    // the paper goes into the left hand and lowers; the right brings the mug up
    pose.arm('left', {
      down: lerp(1.12, 1.2, k),
      fwd: lerp(0.78, 0.7, k),
      yaw: -0.25,
      elbow: lerp(1.5, 1.45, k),
      pronate: 0.9,
    });
    pose.arm('right', {
      down: lerp(1.0, 0.25, k * (0.3 + 0.7 * sip)),
      fwd: lerp(0.4, 0.8, k),
      yaw: lerp(0.1, 0.1, k),
      elbow: lerp(0.8, 2.45, sip) * k + 0.8 * (1 - k),
      pronate: lerp(0.4, -0.4, sip),
      wrist: 0.2 * sip,
    });
    pose.hand('right', 0.85, 0.4); // fingers through the handle
  },
  4.2,
);

reg(
  'stretch',
  (pose, t, p) => {
    ownerBase(pose, p);
    const k = bump(t, 0.2, 3.4, 0.7);
    pose.rot('spine', -0.18 * k);
    pose.rot('chest', -0.2 * k);
    pose.rot('head', -0.3 * k, 0, 0);
    for (const side of ['left', 'right'] as const) {
      pose.arm(side, {
        down: lerp(1.35, -1.25, k),
        fwd: lerp(0, 0.2, k),
        yaw: (side === 'left' ? 1 : -1) * lerp(0, 0.2, k),
        elbow: lerp(0.1, 0.25, k),
      });
      pose.hand(side, lerp(0.3, 0.1, k), 0.2);
    }
    pose.mouth = 0.85 * bump(t, 1.0, 2.5, 0.5); // a yawn
  },
  3.6,
);

reg(
  'glance',
  (pose, t, p) => {
    // the paper comes down a little; the head turns (the controller adds the exact look-at on top)
    ownerBase(pose, p);
    const k = bump(t, 0.2, 3.2, 0.5);
    holdPaper(pose, 0.7 * k);
    pose.rot('head', 0.05, 0.0, 0);
    pose.rot('neck', 0.0, 0.0, 0);
  },
  3.4,
);

reg(
  'doze',
  (pose, t, p) => {
    ownerBase(pose, p);
    const nod = Math.sin(t * 0.55) * 0.5 + 0.5;
    pose.rot('head', 0.42 + 0.14 * nod, 0.12, 0.1);
    pose.rot('neck', 0.2);
    pose.rot('spine', 0.06);
    // the paper has slid onto the lap: arms rest on the belly
    for (const side of ['left', 'right'] as const) {
      pose.arm(side, {
        down: 1.0,
        fwd: 0.55,
        yaw: side === 'left' ? -0.4 : 0.4,
        elbow: 1.4,
        pronate: 0.7,
      });
      pose.hand(side, 0.4, 0.3);
    }
  },
  12,
  false,
);

reg(
  'fold',
  (pose, t, p) => {
    // folds the paper in half, then tucks it under the arm
    ownerBase(pose, p);
    const k = bump(t, 0, 1.2, 0.3);
    const fold = smooth(t / 0.8);
    pose.rot('head', 0.25 * (1 - fold) + 0.05, 0, 0);
    holdPaper(pose, 0.3 * fold);
    for (const side of ['left', 'right'] as const) {
      pose.arm(side, {
        down: lerp(1.12, 1.2, fold),
        fwd: lerp(0.78, 0.85, fold) + Math.sin(t * 9) * 0.03 * k,
        yaw: (side === 'left' ? -1 : 1) * lerp(0.3, 0.1, fold),
        elbow: lerp(1.7, 1.55, fold),
        pronate: 0.9,
      });
    }
  },
  1.2,
);

reg(
  'speak',
  (pose, t, p) => {
    // standing in front of the desk, talking with one hand
    ownerBase(pose, p);
    const talk = Math.sin(t * 5.2) * 0.5 + 0.5;
    pose.rot('spine', 0.04);
    pose.rot('head', 0.04 + talk * 0.04, Math.sin(t * 1.3) * 0.06, 0);
    pose.arm('left', { down: 1.05, fwd: 0.4, elbow: 1.0, pronate: 0.5 });
    pose.arm('right', {
      down: 0.85 - talk * 0.12,
      fwd: 0.95,
      yaw: 0.2,
      elbow: 1.25 + talk * 0.2,
      pronate: 0.3,
      wrist: talk * 0.2 - 0.1,
    });
    pose.hand('right', 0.3, 0.2);
    pose.mouth = 0.35 * (0.5 + 0.5 * Math.sin(t * 11));
  },
  4,
  false,
);

reg(
  'thumbsUp',
  (pose, t, p) => {
    ownerBase(pose, p);
    const k = bump(t, 0, 1.5, 0.25);
    pose.rot('head', -0.05 * k, 0.1 * k, 0);
    pose.arm('right', {
      down: lerp(1.35, 0.5, k),
      fwd: lerp(0, 1.1, k),
      yaw: lerp(0, 0.2, k),
      elbow: lerp(0.1, 1.15, k) + Math.sin(t * 7) * 0.05 * k,
      pronate: lerp(0, -0.6, k),
    });
    pose.hand('right', lerp(0.28, 1, k), lerp(0.25, 0, k));
  },
  1.6,
);

reg(
  'hold',
  (pose, t, p) => {
    // a palm out: "hold on"
    ownerBase(pose, p);
    const k = bump(t, 0, 1.6, 0.25);
    pose.rot('head', -0.04 * k, 0.12 * k, 0);
    pose.arm('right', {
      down: lerp(1.35, 0.35, k),
      fwd: lerp(0, 1.25, k),
      yaw: lerp(0, 0.25, k),
      elbow: lerp(0.1, 0.45, k),
      pronate: lerp(0, -1.3, k),
      wrist: -0.35 * k,
    });
    pose.hand('right', lerp(0.28, 0.0, k), lerp(0.25, 0.0, k));
  },
  1.7,
);

reg(
  'clap',
  (pose, t, p) => {
    // stands, claps once (a quick double beat), lifts both hands to the room
    ownerBase(pose, p);
    const k = bump(t, 0, 1.5, 0.3);
    const beat = Math.max(0, Math.sin(t * 13)) * bump(t, 0.35, 1.2, 0.1);
    for (const side of ['left', 'right'] as const) {
      const s = side === 'left' ? -1 : 1;
      pose.arm(side, {
        down: lerp(1.35, 0.55, k),
        fwd: lerp(0, 1.15, k),
        yaw: s * lerp(0, 0.2 + 0.5 * (1 - beat), k),
        elbow: lerp(0.1, 1.6, k),
        pronate: lerp(0, 0.5, k),
      });
      pose.hand(side, 0.2, 0.2);
    }
    pose.rot('head', -0.06 * k, 0, 0);
  },
  1.6,
);

reg(
  'pin',
  (pose, t, p) => {
    // reaches up and pins a card to the board
    ownerBase(pose, p);
    const k = bump(t, 0, 2.2, 0.5);
    const press = bump(t, 1.0, 1.5, 0.15);
    pose.rot('spine', -0.06 * k);
    pose.rot('head', -0.18 * k, 0.1 * k, 0);
    pose.arm('right', {
      down: lerp(1.35, -0.85 - 0.08 * press, k),
      fwd: lerp(0, 0.5, k),
      yaw: lerp(0, 0.1, k),
      elbow: lerp(0.1, 0.5, k),
      pronate: lerp(0, 0.4, k),
    });
    pose.arm('left', {
      down: lerp(1.35, 0.95, k),
      fwd: lerp(0, 0.7, k),
      elbow: lerp(0.1, 1.5, k),
      pronate: 0.6,
    });
    pose.hand('right', 0.5, 0.4);
  },
  2.4,
);

reg(
  'wave',
  (pose, t, p) => {
    ownerBase(pose, p);
    const k = bump(t, 0, 2.0, 0.3);
    const wave = Math.sin(t * 8);
    pose.rot('head', -0.04 * k, 0.1 * k, -0.05 * k);
    pose.arm('right', {
      down: lerp(1.35, -0.55, k),
      fwd: lerp(0, 0.2, k),
      yaw: lerp(0, 0.3, k),
      elbow: lerp(0.1, 1.2, k) + wave * 0.25 * k,
      pronate: lerp(0, -0.2, k),
      wrist: wave * 0.25 * k,
    });
    pose.hand('right', 0.1, 0.1);
  },
  2,
);

// The refs a humanoid avatar plays for each thing it does.
export type OwnerRefName =
  | 'read'
  | 'flip'
  | 'sip'
  | 'stretch'
  | 'glance'
  | 'doze'
  | 'fold'
  | 'speak'
  | 'thumbsUp'
  | 'hold'
  | 'clap'
  | 'pin'
  | 'wave'
  | 'stand';

export const HUMANOID_REFS: Readonly<Record<OwnerRefName, string>> = {
  read: 'proc:owner.read',
  flip: 'proc:owner.flip',
  sip: 'proc:owner.sip',
  stretch: 'proc:owner.stretch',
  glance: 'proc:owner.glance',
  doze: 'proc:owner.doze',
  fold: 'proc:owner.fold',
  speak: 'proc:owner.speak',
  thumbsUp: 'proc:owner.thumbsUp',
  hold: 'proc:owner.hold',
  clap: 'proc:owner.clap',
  pin: 'proc:owner.pin',
  wave: 'proc:owner.wave',
  stand: 'clip:Idle_Loop',
};

// The same, for the animals (their catalog and clips; the newspaper is a spread on the floor in
// front of them).
export const ANIMAL_REFS: Readonly<Record<OwnerRefName, string>> = {
  read: 'proc:animal.sit',
  flip: 'proc:animal.sitLook',
  sip: 'proc:animal.sitYawn',
  stretch: 'proc:animal.sitStretch',
  glance: 'proc:animal.sitLook',
  doze: 'proc:sig.cat.loaf',
  fold: 'proc:animal.sit',
  speak: 'proc:animal.subagent',
  thumbsUp: 'proc:animal.raisePaw',
  hold: 'proc:animal.raisePaw',
  clap: 'proc:animal.approvalBounce',
  pin: 'proc:animal.waveStand',
  wave: 'proc:animal.wave',
  stand: 'clip:Idle',
};
