import { Euler, Quaternion } from 'three';
import { addProc } from './catalog';
import { base, bump, lerp, smooth } from './clips';
import type { Pose } from './pose';

const _e = new Euler();
const _q = new Quaternion();
function twist(pose: Pose, bone: 'spine' | 'chest' | 'hips', yaw: number): void {
  _e.set(0, yaw, 0);
  _q.setFromEuler(_e);
  pose.get(bone).multiply(_q);
}

const TAU = Math.PI * 2;

addProc(
  'sig.shibu.warmup',
  (pose, t, p) => {
    base(pose, p);
    const k = bump(t, 0, 4.2, 0.5);
    const lean = Math.sin(t * 2.4) * 0.38 * k;
    pose.rot('spine', 0, 0, lean * 0.5);
    pose.rot('chest', 0, 0, lean * 0.6);
    pose.rot('head', 0, 0, -lean * 0.3);
    pose.hips.y += Math.abs(Math.sin(t * 2.4)) * 0.01 * k;
    for (const side of ['left', 'right'] as const) {
      pose.arm(side, {
        down: lerp(1.35, -1.25, k),
        fwd: lerp(0, -0.05, k),
        elbow: lerp(0.1, 0.2, k),
      });
      pose.hand(side, 0.1, 0.2);
    }
  },
  4.4,
  { oneShot: true },
);

addProc(
  'sig.shibu.jumpPump',
  (pose, t, p) => {
    base(pose, p);
    const k = bump(t, 0, 2.6, 0.2);
    const phase = Math.abs(Math.sin(t * 6.5));
    const air = phase * k;
    pose.hips.y += air * 0.16;
    // Knees bend on landing, straighten in the air.
    for (const side of ['left', 'right'] as const) {
      pose.leg(side, { flex: 0.35 * (1 - air), knee: 0.55 * (1 - air) });
    }
    pose.rot('spine', -0.08 * k);
    pose.rot('head', -0.25 * k, Math.sin(t * 3.2) * 0.12, 0);
    const pump = Math.max(0, Math.sin(t * 6.5 + 0.8));
    for (const side of ['left', 'right'] as const) {
      pose.arm(side, {
        down: lerp(1.35, -1.2 + pump * 0.3, k),
        fwd: lerp(0, 0.1, k),
        elbow: lerp(0.1, 0.9 - pump * 0.6, k),
      });
      pose.hand(side, 1, 0.7);
    }
    pose.mouth = 0.4 * k;
  },
  2.8,
  { oneShot: true },
);

addProc(
  'sig.vivi.taste',
  (pose, t, p) => {
    base(pose, p);
    const k = bump(t, 0.2, 4.4, 0.8);
    const bite = bump(t, 1.5, 3.2, 0.5);
    pose.arm('left', {
      down: lerp(1.05, 0.85, k),
      fwd: lerp(0.35, 0.95, k),
      elbow: lerp(1.0, 1.8, k),
      pronate: 0.5,
    });
    pose.arm('right', {
      down: lerp(1.05, 0.6, k),
      fwd: lerp(0.35, 0.95, k),
      elbow: lerp(1.0, 1.95, k) + bite * 0.5,
      pronate: lerp(0.5, 0.1, k),
    });
    pose.hand('right', 0.6, 0.4);
    pose.rot('spine', -0.06 * k);
    pose.rot('head', lerp(0.02, -0.08, bite), 0, bite * 0.12);
    pose.mouth = bite * 0.35;
  },
  4.6,
  { oneShot: true },
);

addProc(
  'sig.vivi.taDa',
  (pose, t, p) => {
    base(pose, p);
    const k = bump(t, 0, 2.8, 0.3);
    const spin = smooth(t / 1.3) * TAU * (t < 1.6 ? 1 : 0);
    twist(pose, 'hips', spin);
    pose.hips.y += Math.sin(Math.min(1, t / 1.3) * Math.PI) * 0.05;
    const open = smooth((t - 1.2) / 0.3) * k;
    for (const side of ['left', 'right'] as const) {
      pose.arm(side, {
        down: lerp(1.35, lerp(0.2, -0.9, open), k),
        fwd: lerp(0, 0.1, k),
        elbow: lerp(0.1, 0.35, k),
      });
      pose.hand(side, 0.05, 0.2);
    }
    pose.rot('head', -0.18 * open, 0, Math.sin(t * 5) * 0.06 * open);
    pose.mouth = 0.5 * open;
  },
  2.9,
  { oneShot: true },
);

addProc(
  'sig.vita.groove',
  (pose, t, p) => {
    base(pose, p);
    const k = bump(t, 0, 3.6, 0.35);
    const beat = Math.sin(t * 7);
    const half = Math.sin(t * 3.5);
    pose.hips.y += Math.abs(beat) * 0.03 * k;
    twist(pose, 'hips', beat * 0.3 * k);
    twist(pose, 'spine', -beat * 0.25 * k);
    pose.rot('head', -0.1 * k, -beat * 0.2 * k, beat * 0.08 * k);
    // One arm points up on the beat, the other swings across; they swap every two bars
    const swap = half > 0 ? 1 : -1;
    pose.arm('left', {
      down: lerp(1.35, swap > 0 ? -0.9 : 0.55, k),
      fwd: lerp(0, swap > 0 ? 0.1 : 0.7, k),
      elbow: lerp(0.1, swap > 0 ? 0.3 : 1.4, k) + beat * 0.1 * k,
      yaw: swap > 0 ? 0 : -0.3 * k,
    });
    pose.arm('right', {
      down: lerp(1.35, swap > 0 ? 0.55 : -0.9, k),
      fwd: lerp(0, swap > 0 ? 0.7 : 0.1, k),
      elbow: lerp(0.1, swap > 0 ? 1.4 : 0.3, k) - beat * 0.1 * k,
      yaw: swap > 0 ? 0.3 * k : 0,
    });
    pose.hand('left', 0.1, 0.2).hand('right', 0.1, 0.2);
    pose.mouth = 0.25 * k * Math.abs(beat);
  },
  3.8,
  { oneShot: true },
);

addProc(
  'sig.vita.headBob',
  (pose, t, p) => {
    base(pose, p);
    const k = bump(t, 0, 4.6, 0.5);
    const nod = Math.sin(t * 6.3);
    pose.arm('left', { down: 1.05, fwd: 0.35, elbow: 1.0, pronate: 0.5 });
    pose.arm('right', {
      down: lerp(1.05, 0.9, k),
      fwd: lerp(0.35, 0.55, k),
      elbow: lerp(1.0, 1.15, k),
      pronate: 0.6,
    });
    pose.hand('right', 0.2 + 0.4 * Math.max(0, Math.sin(t * 12.6)), 0.2);
    pose.rot('spine', 0.02, 0, Math.sin(t * 3.15) * 0.05 * k);
    pose.rot('head', nod * 0.1 * k, Math.sin(t * 1.5) * 0.12 * k, Math.sin(t * 3.15) * 0.1 * k);
    pose.hips.y += Math.abs(nod) * 0.006 * k;
    pose.mouth = 0.3 * k * Math.abs(Math.sin(t * 3.15));
  },
  4.8,
  { oneShot: true },
);

addProc(
  'sig.vita.catPaws',
  (pose, t, p) => {
    base(pose, p);
    const k = bump(t, 0, 5.2, 0.5);
    const wig = Math.sin(t * 5);
    for (const side of ['left', 'right'] as const) {
      const s = side === 'left' ? 1 : -1;
      pose.arm(side, {
        down: lerp(1.35, 0.35, k),
        fwd: lerp(0, 0.7, k),
        yaw: s * 0.15 * k,
        elbow: lerp(0.1, 2.35, k) + wig * 0.1 * k * s,
        pronate: lerp(0, -0.5, k),
      });
      pose.hand(side, lerp(0.28, 0.95, k), lerp(0.25, 0.6, k));
    }
    pose.rot('head', 0.05 * k, 0, wig * 0.14 * k);
    pose.rot('spine', 0.04 * k);
  },
  5.4,
  { oneShot: true },
);

addProc(
  'sig.victoria.hairFlip',
  (pose, t, p) => {
    base(pose, p);
    const k = bump(t, 0, 3.4, 0.5);
    const sweep = bump(t, 1.0, 2.2, 0.4);
    pose.arm('left', { down: 1.05, fwd: 0.35, elbow: 1.0, pronate: 0.5 });
    pose.arm('right', {
      down: lerp(1.05, -0.25, k),
      fwd: lerp(0.35, 0.3 - sweep * 0.3, k),
      elbow: lerp(1.0, 2.3, k),
      pronate: lerp(0.5, 0.1, k),
      wrist: sweep * 0.5,
    });
    pose.hand('right', 0.2, 0.3);
    pose.rot('spine', -0.04 * k);
    pose.rot('head', -0.05 * k, 0.1 * k - sweep * 0.3, lerp(0, -0.12, k) + sweep * 0.25);
  },
  3.6,
  { oneShot: true },
);

addProc(
  'sig.victoria.ohoho',
  (pose, t, p) => {
    base(pose, p);
    const k = bump(t, 0, 3.0, 0.35);
    const laugh = Math.sin(t * 14) * 0.5 + 0.5;
    pose.hips.y += laugh * 0.012 * k;
    pose.rot('spine', -0.1 * k);
    pose.rot('chest', -0.06 * k);
    pose.rot('head', -0.18 * k, 0, 0.12 * k);
    pose.arm('right', {
      down: lerp(1.35, 0.55, k),
      fwd: lerp(0, 0.9, k),
      elbow: lerp(0.1, 2.5, k),
      pronate: lerp(0, -0.5, k),
    });
    pose.arm('left', {
      down: lerp(1.35, 0.75, k),
      fwd: lerp(0, -0.1, k),
      twist: lerp(0, -1.3, k),
      elbow: lerp(0.1, 1.9, k),
    });
    pose.hand('right', 0.3, 0.3);
    pose.mouth = 0.45 * k * laugh;
  },
  3.2,
  { oneShot: true },
);

addProc(
  'sig.fumiriya.measure',
  (pose, t, p) => {
    base(pose, p);
    const k = bump(t, 0, 5.4, 0.6);
    const adjust = Math.sin(t * 1.3) * 0.5 + 0.5;
    pose.rot('spine', 0.1 * k);
    pose.rot('head', 0.1 * k, Math.sin(t * 0.7) * 0.12 * k, -0.1 * k);
    for (const side of ['left', 'right'] as const) {
      const s = side === 'left' ? 1 : -1;
      pose.arm(side, {
        down: lerp(1.35, 0.7, k),
        fwd: lerp(0, 1.15, k),
        yaw: s * lerp(0, 0.18 + adjust * 0.18, k),
        elbow: lerp(0.1, 1.0, k),
        pronate: lerp(0, -0.2, k),
      });
      pose.hand(side, lerp(0.28, 0.5, k), lerp(0.25, 0.05, k));
    }
  },
  5.6,
  { oneShot: true },
);

addProc(
  'sig.fumiriya.bow',
  (pose, t, p) => {
    base(pose, p);
    const k = bump(t, 0, 2.8, 0.4);
    const bow = bump(t, 0.5, 2.1, 0.55);
    pose.rot('spine', 0.3 * bow);
    pose.rot('chest', 0.15 * bow);
    pose.rot('head', 0.25 * bow - 0.05 * (1 - bow) * k);
    for (const side of ['left', 'right'] as const) {
      const s = side === 'left' ? 1 : -1;
      pose.arm(side, {
        down: lerp(1.35, 0.95, k),
        fwd: lerp(0, 0.7, k),
        yaw: s * lerp(0, 0.5, k),
        elbow: lerp(0.1, 0.85, k),
        pronate: lerp(0, 0.9, k),
      });
      pose.hand(side, 0.3, 0.3);
    }
  },
  2.9,
  { oneShot: true },
);

addProc(
  'sig.fumiriya.sketch',
  (pose, t, p) => {
    base(pose, p);
    const k = bump(t, 0, 5, 0.6);
    pose.arm('left', { down: 1.05, fwd: 0.4, elbow: 1.0, pronate: 0.5 });
    pose.arm('right', {
      down: lerp(1.05, 0.8, k),
      fwd: lerp(0.35, 1.05 + Math.sin(t * 3) * 0.12, k),
      yaw: lerp(0, 0.1 + Math.cos(t * 3) * 0.1, k),
      elbow: lerp(1.0, 1.0 + Math.cos(t * 3) * 0.2, k),
      pronate: lerp(0.5, 1.0, k),
      wrist: Math.sin(t * 6) * 0.2 * k,
    });
    pose.hand('right', 0.55, 0.4);
    pose.rot('spine', 0.08 * k);
    pose.rot('head', 0.2 * k, Math.sin(t * 3) * 0.06 * k, 0);
  },
  5.2,
  { oneShot: true },
);

addProc(
  'sig.shino.takeNotes',
  (pose, t, p) => {
    base(pose, p);
    const k = bump(t, 0, 5.8, 0.6);
    const write = Math.sin(t * 9) * 0.5 + Math.sin(t * 3.7) * 0.5;
    pose.rot('spine', 0.1 * k);
    pose.rot('head', 0.3 * k, Math.sin(t * 0.8) * 0.08, 0);
    pose.arm('left', {
      down: lerp(1.35, 0.75, k),
      fwd: lerp(0, 1.0, k),
      twist: lerp(0, -0.5, k),
      elbow: lerp(0.1, 1.55, k),
      pronate: lerp(0, 0.6, k),
    });
    pose.arm('right', {
      down: lerp(1.35, 0.85, k),
      fwd: lerp(0, 1.1, k),
      elbow: lerp(0.1, 1.2, k) + write * 0.06 * k,
      pronate: lerp(0, 1.0, k),
      wrist: write * 0.12 * k,
    });
    pose.hand('right', 0.6, 0.45).hand('left', 0.35, 0.3);
  },
  6,
  { oneShot: true },
);

addProc(
  'sig.shino.proudPose',
  (pose, t, p) => {
    base(pose, p);
    const k = bump(t, 0, 3.2, 0.4);
    pose.rot('spine', -0.1 * k);
    pose.rot('chest', -0.08 * k);
    pose.rot('head', -0.15 * k + Math.sin(t * 2.4) * 0.03 * k, 0, 0);
    for (const side of ['left', 'right'] as const) {
      pose.arm(side, {
        down: lerp(1.35, 0.75, k),
        fwd: lerp(0, -0.1, k),
        twist: lerp(0, -1.3, k),
        elbow: lerp(0.1, 1.9, k),
      });
      pose.hand(side, 0.3, 0.4);
    }
    pose.hips.y += Math.abs(Math.sin(t * 2.4)) * 0.01 * k;
  },
  3.4,
  { oneShot: true },
);

addProc(
  'sig.shino.straighten',
  (pose, t, p) => {
    base(pose, p);
    const k = bump(t, 0, 3.6, 0.5);
    const smoothIt = bump(t, 1.0, 2.5, 0.4);
    pose.rot('spine', -0.12 * k);
    pose.rot('chest', -0.08 * k);
    pose.arm('left', { down: 1.05, fwd: 0.35, elbow: 1.0, pronate: 0.5 });
    pose.arm('right', {
      down: lerp(1.05, 0.05, smoothIt),
      fwd: lerp(0.35, 0.5, smoothIt),
      elbow: lerp(1.0, 2.2, smoothIt),
      pronate: 0.2,
      wrist: Math.sin(t * 7) * 0.15 * smoothIt,
    });
    pose.rot('head', -0.04 * k, 0.12 * smoothIt, -0.08 * smoothIt);
  },
  3.8,
  { oneShot: true },
);

addProc(
  'sig.maya.sketch',
  (pose, t, p) => {
    // one hand frames the shot like a viewfinder, the other draws in the air
    base(pose, p);
    const k = bump(t, 0, 5.6, 0.6);
    const draw = Math.sin(t * 5.2) * 0.5 + Math.sin(t * 2.3) * 0.5;
    pose.rot('spine', 0.06 * k);
    pose.rot('head', 0.12 * k, 0.18 * k + Math.sin(t * 0.7) * 0.05 * k, -0.08 * k);
    pose.arm('left', {
      down: lerp(1.35, 0.7, k),
      fwd: lerp(0, 0.95, k),
      yaw: lerp(0, -0.25, k),
      elbow: lerp(0.1, 1.5, k),
      pronate: lerp(0, 0.4, k),
    });
    pose.arm('right', {
      down: lerp(1.35, 0.6, k),
      fwd: lerp(0, 1.15, k),
      yaw: lerp(0, 0.2, k),
      elbow: lerp(0.1, 1.0, k) + draw * 0.12 * k,
      pronate: lerp(0, 0.9, k),
      wrist: draw * 0.18 * k,
    });
    pose.hand('left', 0.2, 0.0).hand('right', 0.6, 0.4);
  },
  6,
  { oneShot: true },
);

addProc(
  'sig.maya.curlTwirl',
  (pose, t, p) => {
    // winds a curl round a finger, thinking about colours
    base(pose, p);
    const k = bump(t, 0, 3.8, 0.5);
    const wind = Math.sin(t * 4) * 0.5 * k;
    pose.rot('head', 0.04 * k, -0.18 * k + wind * 0.04, 0.16 * k);
    pose.arm('right', {
      down: lerp(1.35, 0.0, k),
      fwd: lerp(0, 0.4, k),
      yaw: lerp(0, 0.4, k),
      elbow: lerp(0.1, 2.35, k) + wind * 0.2,
      pronate: lerp(0, 0.2, k),
      wrist: wind * 0.3,
    });
    pose.hand('right', 0.55 + wind * 0.2, 0.4);
  },
  4,
  { oneShot: true },
);

addProc(
  'sig.maya.confidentPose',
  (pose, t, p) => {
    // chin up, hands on hips, a small nod: "I shipped it"
    base(pose, p);
    const k = bump(t, 0, 3.4, 0.4);
    pose.rot('spine', -0.1 * k);
    pose.rot('chest', -0.08 * k);
    pose.rot('head', -0.18 * k + Math.max(0, Math.sin(t * 3)) * 0.1 * k, 0, 0.05 * k);
    for (const side of ['left', 'right'] as const) {
      pose.arm(side, {
        down: lerp(1.35, 0.75, k),
        fwd: lerp(0, -0.1, k),
        twist: lerp(0, -1.3, k),
        elbow: lerp(0.1, 1.9, k),
      });
      pose.hand(side, 0.3, 0.4);
    }
    pose.hips.y += Math.abs(Math.sin(t * 3)) * 0.012 * k;
  },
  3.6,
  { oneShot: true },
);

addProc(
  'sig.theo.pushGlasses',
  (pose, t, p) => {
    // pushes the glasses up with a knuckle and reads on
    base(pose, p);
    const k = bump(t, 0, 3, 0.4);
    const push = bump(t, 0.9, 1.9, 0.3);
    pose.rot('spine', 0.05 * k);
    pose.rot('head', 0.05 * k - 0.1 * push, 0, 0);
    pose.arm('right', {
      down: lerp(1.35, 0.1, push),
      fwd: lerp(0, 0.5, push),
      yaw: lerp(0, 0.3, push),
      elbow: lerp(0.1, 2.3, push) + Math.sin(t * 9) * 0.04 * push,
      pronate: lerp(0, 0.2, push),
      wrist: lerp(0, 0.2, push),
    });
    pose.hand('right', lerp(0.28, 0.8, push), 0.4);
  },
  3.2,
  { oneShot: true },
);

addProc(
  'sig.theo.crackKnuckles',
  (pose, t, p) => {
    // laces the fingers and pushes the palms out before the next big change
    base(pose, p);
    const k = bump(t, 0, 3.4, 0.4);
    const push = bump(t, 1.2, 2.4, 0.25);
    pose.rot('spine', 0.04 * k);
    pose.rot('head', 0.06 * k, 0, 0);
    for (const side of ['left', 'right'] as const) {
      pose.arm(side, {
        down: lerp(1.35, 0.8, k),
        fwd: lerp(0, 0.9 + 0.15 * push, k),
        yaw: (side === 'left' ? -1 : 1) * lerp(0, 0.5, k),
        elbow: lerp(0.1, 1.5 - 0.45 * push, k),
        pronate: lerp(0, 1.1, k),
      });
      pose.hand(side, lerp(0.28, 0.9 - 0.4 * push, k), 0.5);
    }
  },
  3.6,
  { oneShot: true },
);

addProc(
  'sig.theo.laidBackNod',
  (pose, t, p) => {
    // a slow, satisfied nod and a low thumbs-up
    base(pose, p);
    const k = bump(t, 0, 3, 0.4);
    pose.rot('head', -0.04 * k + Math.max(0, Math.sin(t * 2.6)) * 0.14 * k, 0, 0.03 * k);
    pose.rot('spine', -0.04 * k);
    pose.arm('right', {
      down: lerp(1.35, 0.55, k),
      fwd: lerp(0, 0.9, k),
      yaw: lerp(0, 0.15, k),
      elbow: lerp(0.1, 1.2, k),
      pronate: lerp(0, -0.6, k),
    });
    pose.hand('right', lerp(0.28, 1, k), lerp(0.25, 0, k));
  },
  3.2,
  { oneShot: true },
);

// Jonah (hoodie, relaxed developer)

addProc(
  'sig.jonah.hoodString',
  (pose, t, p) => {
    // tugs the hoodie string, one little pull at a time, while he reads on
    base(pose, p);
    const k = bump(t, 0, 3.6, 0.45);
    const tug = Math.max(0, Math.sin(t * 4.2)) * k;
    pose.rot('spine', 0.04 * k);
    pose.rot('head', 0.1 * k, 0.07 * k, 0.05 * k);
    pose.arm('right', {
      down: lerp(1.35, 0.95, k),
      fwd: lerp(0, 0.75, k),
      yaw: lerp(0, 0.2, k),
      elbow: lerp(0.1, 2.0, k) + tug * 0.12,
      pronate: lerp(0, 0.5, k),
    });
    pose.hand('right', lerp(0.28, 0.8, k), lerp(0.25, 0.6, k));
  },
  3.8,
  { oneShot: true },
);

addProc(
  'sig.jonah.headphoneBob',
  (pose, t, p) => {
    // one hand on the headphones, the head and shoulders nodding to a beat nobody else can hear
    base(pose, p);
    const k = bump(t, 0, 4.6, 0.5);
    const beat = Math.sin(t * 6.4);
    pose.rot(
      'head',
      (0.03 + 0.07 * Math.max(0, beat)) * k,
      Math.sin(t * 1.6) * 0.08 * k,
      beat * 0.04 * k,
    );
    pose.rot('spine', 0.015 * beat * k);
    pose.rot('chest', -0.02 * k);
    pose.arm('left', {
      down: lerp(1.35, 0.15, k),
      fwd: lerp(0, 0.4, k),
      yaw: lerp(0, -0.35, k),
      elbow: lerp(0.1, 2.35, k),
      pronate: lerp(0, 0.2, k),
    });
    pose.hand('left', lerp(0.28, 0.5, k), lerp(0.25, 0.3, k));
    pose.hips.y += Math.abs(beat) * 0.004 * k;
  },
  4.8,
  { oneShot: true },
);

addProc(
  'sig.jonah.chillFistPump',
  (pose, t, p) => {
    // a small, easy fist pump and a sway: it passed, no big deal
    base(pose, p);
    const k = bump(t, 0, 3.2, 0.4);
    const pump = bump(t, 0.7, 1.7, 0.3);
    pose.rot('head', -0.1 * k, 0.05 * k, 0.08 * k);
    pose.rot('spine', -0.05 * k);
    pose.arm('right', {
      down: lerp(1.35, 0.5, pump),
      fwd: lerp(0, 0.55, pump),
      yaw: lerp(0, 0.25, pump),
      elbow: lerp(0.1, 1.9, pump),
      pronate: lerp(0, 0.5, pump),
    });
    pose.hand('right', lerp(0.28, 1, pump), lerp(0.25, 0.6, pump));
    pose.hips.x += Math.sin(t * 3.2) * 0.012 * k;
  },
  3.4,
  { oneShot: true },
);

// Priya (lilac cardigan, calm team lead)

addProc(
  'sig.priya.tuckHair',
  (pose, t, p) => {
    // tucks a strand of hair behind her ear and gives a small, kind nod
    base(pose, p);
    const k = bump(t, 0, 3.4, 0.45);
    const tuck = bump(t, 0.7, 2.2, 0.4);
    pose.rot('head', 0.04 * k - 0.04 * tuck, -0.14 * tuck, 0.1 * tuck);
    pose.rot('spine', 0.03 * k);
    pose.arm('right', {
      down: lerp(1.35, 0.05, tuck),
      fwd: lerp(0, 0.35, tuck),
      yaw: lerp(0, 0.45, tuck),
      elbow: lerp(0.1, 2.4, tuck),
      pronate: lerp(0, 0.3, tuck),
      wrist: Math.sin(t * 5) * 0.12 * tuck,
    });
    pose.hand('right', lerp(0.28, 0.5, tuck), lerp(0.25, 0.3, tuck));
  },
  3.6,
  { oneShot: true },
);

addProc(
  'sig.priya.cuffs',
  (pose, t, p) => {
    // straightens the cardigan cuffs, one wrist then the other, before she starts
    base(pose, p);
    const k = bump(t, 0, 3.8, 0.5);
    const left = bump(t, 0.5, 1.9, 0.3);
    const right = bump(t, 1.8, 3.2, 0.3);
    pose.rot('spine', 0.05 * k);
    pose.rot('head', 0.14 * k, 0, 0);
    pose.arm('left', {
      down: lerp(1.35, 0.85, k),
      fwd: lerp(0, 0.95, k),
      yaw: lerp(0, -0.3, k),
      elbow: lerp(0.1, 1.45, k),
      pronate: lerp(0, -0.6, k),
    });
    pose.arm('right', {
      down: lerp(1.35, 0.85, k),
      fwd: lerp(0, 0.95, k),
      yaw: lerp(0, 0.3, k),
      elbow: lerp(0.1, 1.45, k),
      pronate: lerp(0, 0.6, k),
      wrist: Math.sin(t * 9) * 0.1 * (left + right),
    });
    pose.hand('left', lerp(0.28, 0.45 + 0.2 * right, k), 0.4);
    pose.hand('right', lerp(0.28, 0.45 + 0.2 * left, k), 0.4);
  },
  4,
  { oneShot: true },
);

addProc(
  'sig.priya.letsGo',
  (pose, t, p) => {
    // two quick claps: "right, let's go"
    base(pose, p);
    const k = bump(t, 0, 2.8, 0.35);
    const clap = Math.max(0, Math.sin(t * 9)) * bump(t, 0.5, 1.9, 0.2);
    pose.rot('spine', -0.04 * k);
    pose.rot('head', -0.06 * k + 0.04 * clap, 0, 0);
    for (const side of ['left', 'right'] as const) {
      const s = side === 'left' ? -1 : 1;
      pose.arm(side, {
        down: lerp(1.35, 0.9, k),
        fwd: lerp(0, 0.95, k),
        yaw: s * lerp(0, 0.2 + 0.28 * clap, k),
        elbow: lerp(0.1, 1.4, k),
        pronate: lerp(0, s * 0.5, k),
      });
      pose.hand(side, lerp(0.28, 0.15, k), 0.2);
    }
  },
  3,
  { oneShot: true },
);

// Gus (veteran engineer, vest and beard)

addProc(
  'sig.gus.strokeBeard',
  (pose, t, p) => {
    // strokes his beard, slowly, while he thinks it through
    base(pose, p);
    const k = bump(t, 0, 4.4, 0.5);
    const stroke = Math.sin(t * 2.4) * 0.5 + 0.5;
    pose.rot('spine', 0.03 * k);
    pose.rot('head', 0.06 * k + stroke * 0.03 * k, 0.05 * k, -0.05 * k);
    pose.arm('right', {
      down: lerp(1.35, 0.35, k),
      fwd: lerp(0, 0.55, k),
      yaw: lerp(0, 0.28, k),
      elbow: lerp(0.1, 2.25 - stroke * 0.14, k),
      pronate: lerp(0, 0.4, k),
      wrist: stroke * 0.2 * k,
    });
    pose.hand('right', lerp(0.28, 0.6, k), lerp(0.25, 0.35, k));
  },
  4.6,
  { oneShot: true },
);

addProc(
  'sig.gus.checkWatch',
  (pose, t, p) => {
    // turns his wrist and checks the time, though the build says it is only a minute
    base(pose, p);
    const k = bump(t, 0, 3.4, 0.45);
    const look = bump(t, 0.6, 2.7, 0.3);
    pose.rot('spine', 0.04 * k);
    pose.rot('head', 0.2 * look, -0.08 * look, 0);
    pose.arm('left', {
      down: lerp(1.35, 0.8, k),
      fwd: lerp(0, 1.0, k),
      yaw: lerp(0, -0.3, k),
      elbow: lerp(0.1, 1.75, k),
      pronate: lerp(0, -0.9, k),
      wrist: lerp(0, -0.2, k),
    });
    pose.hand('left', lerp(0.28, 0.4, k), 0.3);
  },
  3.6,
  { oneShot: true },
);

addProc(
  'sig.gus.knowingNod',
  (pose, t, p) => {
    // a slow nod and one raised finger: "I said so in 2014"
    base(pose, p);
    const k = bump(t, 0, 3.6, 0.45);
    const finger = bump(t, 0.7, 2.7, 0.35);
    pose.rot('head', -0.04 * k + Math.max(0, Math.sin(t * 2.2)) * 0.12 * k, 0, 0.03 * k);
    pose.rot('spine', -0.04 * k);
    pose.arm('right', {
      down: lerp(1.35, 0.3, finger),
      fwd: lerp(0, 0.55, finger),
      yaw: lerp(0, 0.1, finger),
      elbow: lerp(0.1, 1.7, finger),
      pronate: lerp(0, 0.2, finger),
    });
    pose.hand('right', lerp(0.28, 0.72, finger), lerp(0.25, 0.5, finger));
  },
  3.8,
  { oneShot: true },
);

// Mei (hair in buns, quick and exact)

addProc(
  'sig.mei.templeTap',
  (pose, t, p) => {
    // taps her temple twice: "got it"
    base(pose, p);
    const k = bump(t, 0, 2.8, 0.35);
    const tap = Math.sin(t * 11) * 0.5 + 0.5;
    pose.rot('head', -0.04 * k, 0.06 * k, -0.07 * k);
    pose.arm('right', {
      down: lerp(1.35, 0.05, k),
      fwd: lerp(0, 0.45, k),
      yaw: lerp(0, 0.35, k),
      elbow: lerp(0.1, 2.35, k) + tap * 0.08 * bump(t, 0.6, 1.8, 0.15),
      pronate: lerp(0, 0.3, k),
    });
    pose.hand('right', lerp(0.28, 0.55, k), lerp(0.25, 0.25, k));
  },
  3,
  { oneShot: true },
);

addProc(
  'sig.mei.countFingers',
  (pose, t, p) => {
    // ticks the steps off on her fingers, one by one
    base(pose, p);
    const k = bump(t, 0, 4.2, 0.5);
    const tick = Math.floor(Math.max(0, t - 0.8) / 0.6);
    pose.rot('spine', 0.05 * k);
    pose.rot('head', 0.1 * k + (tick % 2) * 0.03 * k, 0.08 * k, 0);
    pose.arm('left', {
      down: lerp(1.35, 0.7, k),
      fwd: lerp(0, 1.0, k),
      yaw: lerp(0, -0.12, k),
      elbow: lerp(0.1, 1.3, k),
      pronate: lerp(0, -0.6, k),
    });
    pose.arm('right', {
      down: lerp(1.35, 0.8, k),
      fwd: lerp(0, 1.0, k),
      yaw: lerp(0, 0.15, k),
      elbow: lerp(0.1, 1.4 + Math.sin(t * 7) * 0.05, k),
      pronate: lerp(0, 0.7, k),
    });
    pose.hand('left', lerp(0.28, 0.2 + 0.18 * Math.min(4, tick), k), 0.35);
    pose.hand('right', lerp(0.28, 0.6, k), 0.2);
  },
  4.4,
  { oneShot: true },
);

addProc(
  'sig.mei.victoryWiggle',
  (pose, t, p) => {
    // a tiny victory wiggle with both fists by her ribs
    base(pose, p);
    const k = bump(t, 0, 3, 0.35);
    const wiggle = Math.sin(t * 9);
    pose.rot('spine', -0.04 * k);
    pose.rot('chest', wiggle * 0.05 * k);
    pose.rot('head', -0.1 * k, wiggle * 0.06 * k, wiggle * 0.05 * k);
    for (const side of ['left', 'right'] as const) {
      const s = side === 'left' ? -1 : 1;
      pose.arm(side, {
        down: lerp(1.35, 0.7, k),
        fwd: lerp(0, 0.5 + 0.12 * Math.max(0, s * wiggle), k),
        yaw: s * lerp(0, 0.1, k),
        elbow: lerp(0.1, 1.8, k),
        pronate: lerp(0, s * 0.4, k),
      });
      pose.hand(side, lerp(0.28, 1, k), 0.5);
    }
    pose.hips.x += wiggle * 0.014 * k;
    pose.hips.y += Math.abs(wiggle) * 0.006 * k;
  },
  3.2,
  { oneShot: true },
);
