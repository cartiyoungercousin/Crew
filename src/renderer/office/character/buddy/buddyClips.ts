import { addProc } from '../catalog';
import { base, bump, lerp } from '../clips';
import type { Pose } from '../pose';

/** Steps per unit walked, relative to a person's walk phase: short legs take quicker, shorter steps */
const WADDLE_CADENCE = 1.8;

function rest(pose: Pose, seated: boolean): void {
  if (seated) {
    const arm = { down: 1.05, fwd: 0.4, elbow: 0.9, pronate: 0.5 };
    pose.arm('left', arm).arm('right', arm);
  } else {
    pose.arm('left', { down: 1.2, fwd: 0.1, elbow: 0.25 });
    pose.arm('right', { down: 1.2, fwd: 0.1, elbow: 0.25 });
  }
}

addProc(
  'buddy.waddle',
  (pose, _t, p) => {
    const ph = p.walkPhase * WADDLE_CADENCE;
    const s = Math.sin(ph);
    const c = Math.cos(ph);
    pose.hips.y = Math.abs(s) * 0.016 - 0.004;
    pose.rot('hips', 0, s * 0.08, s * 0.07); // the waddle: the whole body rocks onto the stepping foot
    pose.rot('spine', 0.05, 0, -s * 0.04);
    pose.rot('head', 0.02, 0, -s * 0.05);
    pose.leg('left', { flex: 0.55 * s, knee: 0.12 + 0.65 * Math.max(0, c), out: -s * 0.07 });
    pose.leg('right', { flex: -0.55 * s, knee: 0.12 + 0.65 * Math.max(0, -c), out: -s * 0.07 });
    pose.arm('left', { down: 1.05, fwd: -0.5 * s, elbow: 0.35 });
    pose.arm('right', { down: 1.05, fwd: 0.5 * s, elbow: 0.35 });
  },
  4,
);

addProc(
  'buddy.scurry',
  (pose, _t, p) => {
    const ph = p.walkPhase * WADDLE_CADENCE;
    const s = Math.sin(ph);
    const c = Math.cos(ph);
    pose.hips.y = Math.abs(s) * 0.03 - 0.01;
    pose.rot('hips', 0, s * 0.1, s * 0.05);
    pose.rot('spine', 0.18, 0, -s * 0.05);
    pose.rot('head', -0.12, 0, -s * 0.04);
    pose.leg('left', { flex: 0.85 * s, knee: 0.2 + 1.0 * Math.max(0, c) });
    pose.leg('right', { flex: -0.85 * s, knee: 0.2 + 1.0 * Math.max(0, -c) });
    pose.arm('left', { down: 0.95, fwd: -0.8 * s, elbow: 1.1 });
    pose.arm('right', { down: 0.95, fwd: 0.8 * s, elbow: 1.1 });
  },
  4,
);

addProc(
  'sig.toffee.ponder',
  (pose, t, p) => {
    base(pose, p);
    rest(pose, p.seated);
    const k = bump(t, 0, 4.6, 0.6);
    // a mitten up at the cheek, tapping in two little bursts
    const tap = Math.sin(t * 10) * 0.08 * (bump(t, 1.0, 2.0, 0.2) + bump(t, 2.8, 3.8, 0.2));
    pose.arm('right', {
      down: lerp(1.05, 0.15, k),
      fwd: lerp(0.4, 1.0, k),
      elbow: lerp(0.9, 2.3, k) + tap,
      pronate: lerp(0.5, -0.4, k),
    });
    // the head tips one way, then the other, thinking it over
    const tilt = Math.sin(t * 1.3) * 0.16 * k;
    pose.rot('head', 0.04 * k, 0.12 * k, tilt + 0.06 * k);
    pose.rot('chest', -0.04 * k, 0.06 * k, 0);
  },
  4.8,
  { oneShot: true },
);

addProc(
  'sig.toffee.nodAlong',
  (pose, t, p) => {
    base(pose, p);
    rest(pose, p.seated);
    const k = bump(t, 0, 3.2, 0.4);
    // three slow agreeing nods, the body rocking with them
    const nod = Math.max(0, Math.sin(t * 5.5)) * 0.2 * k;
    pose.rot('head', nod, 0, 0.05 * k);
    pose.rot('spine', nod * 0.25, 0, 0);
    pose.arm('left', { down: 1.0, fwd: 0.6 * k + 0.4 * (1 - k), elbow: 1.2, pronate: 0.5 });
    pose.arm('right', { down: 1.0, fwd: 0.6 * k + 0.4 * (1 - k), elbow: 1.2, pronate: 0.5 });
  },
  3.3,
  { oneShot: true },
);

addProc(
  'sig.toffee.hop',
  (pose, t, p) => {
    base(pose, p);
    const k = bump(t, 0, 2.2, 0.25);
    // two little hops (a bounce on the chair when seated), arms up in a small cheer
    const hopT = Math.min(1, Math.max(0, (t - 0.3) / 1.4));
    const hop = Math.abs(Math.sin(hopT * Math.PI * 2)) * (hopT > 0 && hopT < 1 ? 1 : 0);
    pose.hips.y += hop * (p.seated ? 0.025 : 0.07);
    for (const side of ['left', 'right'] as const) {
      pose.arm(side, {
        down: lerp(p.seated ? 1.05 : 1.2, -0.5, k),
        fwd: lerp(0.3, 0.25, k),
        elbow: lerp(0.6, 0.6, k),
      });
    }
    if (!p.seated) {
      const tuck = hop * 0.5;
      pose.leg('left', { flex: tuck, knee: tuck * 1.6 });
      pose.leg('right', { flex: tuck, knee: tuck * 1.6 });
    }
    pose.rot('head', -0.12 * k, 0, Math.sin(t * 6) * 0.06 * k);
  },
  2.3,
  { oneShot: true },
);

addProc(
  'sig.juniper.tidy',
  (pose, t, p) => {
    base(pose, p);
    rest(pose, p.seated);
    const k = bump(t, 0, 3.2, 0.45);
    // both mittens at the bow tie, a neat little tug left and right, then a straight back
    const tug = Math.sin(t * 7) * 0.05 * bump(t, 0.8, 2.4, 0.2);
    for (const [side, s] of [
      ['left', 1],
      ['right', -1],
    ] as const) {
      pose.arm(side, {
        down: lerp(p.seated ? 1.05 : 1.2, 0.85, k),
        fwd: lerp(0.4, 1.05, k),
        yaw: s * 0.2 * k,
        elbow: lerp(0.9, 2.15, k) + tug * s,
        pronate: lerp(0.5, -0.2, k),
      });
    }
    pose.rot('head', 0.18 * k, 0, 0);
    pose.rot('spine', -0.05 * k, 0, 0);
  },
  3.3,
  { oneShot: true },
);

addProc(
  'sig.juniper.check',
  (pose, t, p) => {
    base(pose, p);
    rest(pose, p.seated);
    const k = bump(t, 0, 2.4, 0.3);
    // one crisp double nod and a point at the screen: checked
    const nod = (bump(t, 0.35, 0.75, 0.12) + bump(t, 0.85, 1.25, 0.12)) * 0.22;
    pose.rot('head', nod, 0, 0);
    pose.arm('right', {
      down: lerp(1.05, 0.55, k),
      fwd: lerp(0.4, 1.25, k),
      elbow: lerp(0.9, 0.35, k),
      pronate: 0.2,
    });
    pose.hand('right', 0.9, 0.9);
  },
  2.5,
  { oneShot: true },
);

addProc(
  'sig.juniper.bow',
  (pose, t, p) => {
    base(pose, p);
    const k = bump(t, 0.2, 2.6, 0.5);
    // a small, proper bow from the waist, one arm across the tummy
    pose.rot('spine', 0.35 * k, 0, 0);
    pose.rot('chest', 0.15 * k, 0, 0);
    pose.rot('head', 0.12 * k, 0, 0);
    pose.arm('right', { down: lerp(1.2, 1.1, k), fwd: lerp(0.1, 0.9, k), yaw: -0.3 * k, elbow: 1.9 * k, pronate: 0.4 });
    pose.arm('left', { down: lerp(1.2, 1.15, k), fwd: lerp(0.1, -0.35, k), elbow: 0.4 * k });
  },
  2.8,
  { oneShot: true },
);

addProc(
  'sig.nimbus.drift',
  (pose, t, p) => {
    base(pose, p);
    rest(pose, p.seated);
    const k = bump(t, 0, 5.2, 1.0);
    // a slow sway, the head lagging behind the body and turning up toward the ceiling
    const sway = Math.sin(t * 1.2) * k;
    pose.rot('spine', 0, 0, sway * 0.08);
    pose.rot('chest', -0.04 * k, 0, sway * 0.06);
    pose.rot('head', -0.22 * k, Math.sin(t * 0.7) * 0.15 * k, -Math.sin(t * 1.2 - 0.6) * 0.14 * k);
  },
  5.4,
  { oneShot: true },
);

addProc(
  'sig.nimbus.daydream',
  (pose, t, p) => {
    base(pose, p);
    const k = bump(t, 0, 5, 0.8);
    // chin in both mittens, rocking a little
    for (const side of ['left', 'right'] as const) {
      pose.arm(side, {
        down: lerp(p.seated ? 1.05 : 1.2, 0.5, k),
        fwd: lerp(0.4, 1.05, k),
        elbow: lerp(0.9, 2.35, k),
        pronate: lerp(0.5, -0.3, k),
      });
    }
    const rock = Math.sin(t * 1.4) * k;
    pose.rot('head', -0.1 * k, rock * 0.08, rock * 0.12);
    pose.rot('spine', 0.12 * k, 0, rock * 0.03);
  },
  5.2,
  { oneShot: true },
);

addProc(
  'sig.nimbus.float',
  (pose, t, p) => {
    base(pose, p);
    const k = bump(t, 0, 3.0, 0.4);
    // one long, slow hop with the arms floating out, like it weighs nothing
    const air = Math.sin(Math.min(1, Math.max(0, (t - 0.4) / 2.0)) * Math.PI);
    pose.hips.y += air * (p.seated ? 0.03 : 0.1);
    for (const side of ['left', 'right'] as const) {
      pose.arm(side, { down: lerp(p.seated ? 1.05 : 1.2, 0.25, k), fwd: 0.15 * k, elbow: 0.3 });
    }
    if (!p.seated) {
      pose.leg('left', { flex: air * 0.35, knee: air * 0.7 });
      pose.leg('right', { flex: air * 0.2, knee: air * 0.5 });
    }
    pose.rot('head', -0.18 * air, 0, Math.sin(t * 2) * 0.05 * k);
  },
  3.1,
  { oneShot: true },
);

export const BUDDY_CLIP_IDS: readonly string[] = [
  'buddy.waddle',
  'buddy.scurry',
  'sig.toffee.ponder',
  'sig.toffee.nodAlong',
  'sig.toffee.hop',
  'sig.juniper.tidy',
  'sig.juniper.check',
  'sig.juniper.bow',
  'sig.nimbus.drift',
  'sig.nimbus.daydream',
  'sig.nimbus.float',
];
