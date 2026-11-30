import { addProc } from '../catalog';
import { base, bump, lerp } from '../clips';
import type { Pose } from '../pose';

// Steps per unit walked, relative to a person's walk phase: short legs take quicker, shorter steps.
const WADDLE_CADENCE = 1.8;

/** Both hands resting in the lap (seated) or at the sides */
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
    pose.rot('hips', 0, s * 0.08, s * 0.07);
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

// The cycle position 0..1 of a walk phase (radians).
const cycle = (ph: number): number => {
  const u = ph / (Math.PI * 2);
  return u - Math.floor(u);
};

/** Maple: a light, springy trot, the head held up and alert, the mittens tucked */
addProc(
  'buddy.trot',
  (pose, _t, p) => {
    const ph = p.walkPhase * 2.0;
    const s = Math.sin(ph);
    const c = Math.cos(ph);
    pose.hips.y = Math.abs(s) * 0.024 - 0.004;
    pose.rot('hips', 0, s * 0.05, s * 0.03);
    pose.rot('spine', 0.08, 0, -s * 0.02);
    pose.rot('head', -0.06, 0, s * 0.02);
    pose.leg('left', { flex: 0.6 * s, knee: 0.15 + 0.8 * Math.max(0, c) });
    pose.leg('right', { flex: -0.6 * s, knee: 0.15 + 0.8 * Math.max(0, -c) });
    pose.arm('left', { down: 1.0, fwd: 0.25 - 0.35 * s, elbow: 0.9 });
    pose.arm('right', { down: 1.0, fwd: 0.25 + 0.35 * s, elbow: 0.9 });
  },
  4,
);

addProc(
  'buddy.shuffle',
  (pose, _t, p) => {
    const ph = p.walkPhase * 2.1;
    const s = Math.sin(ph);
    const c = Math.cos(ph);
    pose.hips.y = Math.abs(s) * 0.008 - 0.002;
    pose.rot('hips', 0, s * 0.05, s * 0.17);
    pose.rot('spine', 0.02, 0, -s * 0.07);
    pose.rot('head', 0.02, 0, -s * 0.09);
    pose.leg('left', { flex: 0.32 * s, knee: 0.05 + 0.25 * Math.max(0, c), out: 0.05 });
    pose.leg('right', { flex: -0.32 * s, knee: 0.05 + 0.25 * Math.max(0, -c), out: 0.05 });
    // flippers out and a little back, tipping with the rock
    pose.arm('left', { down: 0.78 - s * 0.12, fwd: -0.12, elbow: 0.12 });
    pose.arm('right', { down: 0.78 + s * 0.12, fwd: -0.12, elbow: 0.12 });
  },
  4,
);

addProc(
  'buddy.hop',
  (pose, _t, p) => {
    const u = cycle(p.walkPhase * 0.9);
    const air = Math.sin(u * Math.PI);
    const crouch = 1 - air;
    pose.hips.y = air * 0.055 - crouch * 0.018;
    pose.rot('spine', 0.14 * crouch - 0.04 * air, 0, 0);
    pose.rot('head', -0.1 * crouch + 0.05 * air, 0, 0);
    const leg = { flex: 0.55 * crouch - 0.25 * air, knee: 1.0 * crouch + 0.45 * air, out: 0.08 };
    pose.leg('left', leg);
    pose.leg('right', leg);
    pose.arm('left', { down: 1.15 - 0.55 * air, fwd: 0.35 * crouch, elbow: 0.5 });
    pose.arm('right', { down: 1.15 - 0.55 * air, fwd: 0.35 * crouch, elbow: 0.5 });
  },
  4,
);

// Posy: a bouncy skip, high off the floor on every step, mittens held up in front like paws.
addProc(
  'buddy.bounce',
  (pose, _t, p) => {
    const ph = p.walkPhase * 1.7;
    const s = Math.sin(ph);
    const c = Math.cos(ph);
    pose.hips.y = Math.abs(s) * 0.05 - 0.004;
    pose.rot('hips', 0, s * 0.06, s * 0.04);
    pose.rot('spine', 0.04, 0, -s * 0.03);
    pose.rot('head', -0.04 + Math.abs(s) * 0.06, 0, -s * 0.05);
    pose.leg('left', { flex: 0.5 * s, knee: 0.3 + 0.7 * Math.max(0, c) });
    pose.leg('right', { flex: -0.5 * s, knee: 0.3 + 0.7 * Math.max(0, -c) });
    pose.arm('left', { down: 0.95, fwd: 0.55 + 0.1 * s, elbow: 1.3, pronate: 0.4 });
    pose.arm('right', { down: 0.95, fwd: 0.55 - 0.1 * s, elbow: 1.3, pronate: 0.4 });
  },
  4,
);

addProc(
  'buddy.sneak',
  (pose, _t, p) => {
    const ph = p.walkPhase * 1.5;
    const s = Math.sin(ph);
    const c = Math.cos(ph);
    pose.hips.y = Math.abs(s) * 0.01 - 0.012;
    pose.rot('hips', 0, s * 0.06, s * 0.04);
    pose.rot('spine', 0.16, 0, -s * 0.03);
    pose.rot('chest', 0.05, 0, 0);
    pose.rot('head', -0.14, Math.sin(ph * 0.25) * 0.28, -s * 0.03);
    pose.leg('left', { flex: 0.6 * s, knee: 0.35 + 0.75 * Math.max(0, c), foot: 0.25 * Math.max(0, c) });
    pose.leg('right', { flex: -0.6 * s, knee: 0.35 + 0.75 * Math.max(0, -c), foot: 0.25 * Math.max(0, -c) });
    pose.arm('left', { down: 0.8, fwd: 0.75 + 0.08 * s, elbow: 1.45, pronate: 0.5 });
    pose.arm('right', { down: 0.8, fwd: 0.75 - 0.08 * s, elbow: 1.45, pronate: 0.5 });
  },
  4,
);

addProc(
  'sig.maple.snuggle',
  (pose, t, p) => {
    base(pose, p);
    rest(pose, p.seated);
    const k = bump(t, 0, 3.8, 0.5);
    // both mittens tug the scarf up to the chin, and the head nuzzles down into it, side to side
    const nuzzle = Math.sin(t * 5) * 0.08 * bump(t, 1.0, 3.0, 0.3);
    for (const [side, s] of [
      ['left', 1],
      ['right', -1],
    ] as const) {
      pose.arm(side, {
        down: lerp(p.seated ? 1.05 : 1.2, 0.7, k),
        fwd: lerp(0.4, 1.1, k),
        yaw: s * 0.25 * k,
        elbow: lerp(0.9, 2.3, k),
        pronate: lerp(0.5, -0.3, k),
      });
      pose.hand(side, 0.85 * k + 0.28 * (1 - k));
    }
    pose.rot('head', 0.16 * k, nuzzle, nuzzle * 1.2);
    pose.rot('chest', 0.04 * k, 0, 0);
    pose.rot('spine', 0.04 * k, 0, -nuzzle * 0.3);
  },
  3.9,
  { oneShot: true },
);

addProc(
  'sig.maple.listen',
  (pose, t, p) => {
    base(pose, p);
    rest(pose, p.seated);
    // the fox head-tilt: a sharp cock to one side, a hold, then the other side, curious
    const a = bump(t, 0.1, 1.7, 0.18);
    const b = bump(t, 1.8, 3.3, 0.18);
    pose.rot('head', -0.06 * (a + b), 0.08 * (a - b), 0.32 * a - 0.28 * b);
    pose.rot('chest', 0, 0, 0.04 * (a - b));
  },
  3.5,
  { oneShot: true },
);

addProc(
  'sig.maple.pounce',
  (pose, t, p) => {
    base(pose, p);
    // a crouch, then a spring forward and up with both paws out, and a bouncy landing
    const crouch = bump(t, 0, 0.9, 0.3);
    const air = Math.sin(Math.min(1, Math.max(0, (t - 0.7) / 0.8)) * Math.PI);
    const settle = bump(t, 1.4, 2.4, 0.25);
    pose.hips.y += air * (p.seated ? 0.03 : 0.09) - crouch * (p.seated ? 0 : 0.03);
    pose.rot('spine', 0.28 * crouch - 0.1 * air, 0, 0);
    pose.rot('head', -0.2 * crouch - 0.1 * air, 0, Math.sin(t * 7) * 0.05 * settle);
    for (const side of ['left', 'right'] as const) {
      pose.arm(side, {
        down: lerp(lerp(p.seated ? 1.05 : 1.2, 0.95, crouch), 0.35, air),
        fwd: 0.6 * crouch + 1.2 * air + 0.3 * settle,
        elbow: lerp(0.9, 0.3, air),
        pronate: 0.6,
      });
    }
    if (!p.seated) {
      const tuck = crouch * 0.7 + air * 0.4;
      pose.leg('left', { flex: tuck, knee: tuck * 1.5 });
      pose.leg('right', { flex: tuck, knee: tuck * 1.5 });
    }
  },
  2.5,
  { oneShot: true },
);

addProc(
  'sig.flurry.warmUp',
  (pose, t, p) => {
    base(pose, p);
    rest(pose, p.seated);
    const k = bump(t, 0, 4.4, 0.45);
    // mittens together in front: a quick rub, then cupped at the beak for a warm breath
    const rub = Math.sin(t * 16) * 0.12 * bump(t, 0.4, 2.2, 0.2);
    const blow = bump(t, 2.4, 4.0, 0.35);
    for (const [side, s] of [
      ['left', 1],
      ['right', -1],
    ] as const) {
      pose.arm(side, {
        down: lerp(p.seated ? 1.05 : 1.2, lerp(0.95, 0.55, blow), k),
        fwd: lerp(0.4, lerp(0.95, 1.15, blow), k) + rub * s,
        yaw: s * 0.3 * k,
        elbow: lerp(0.9, lerp(1.9, 2.4, blow), k),
        pronate: lerp(0.5, -0.1, k),
      });
    }
    pose.rot('head', 0.12 * k + 0.12 * blow, 0, 0);
    pose.rot('chest', 0.05 * k, 0, 0);
  },
  4.5,
  { oneShot: true },
);

addProc(
  'sig.flurry.shiver',
  (pose, t, p) => {
    base(pose, p);
    const k = bump(t, 0, 2.0, 0.25);
    // a quick brrr: arms hugging the tummy, a fast little shake through the whole body
    const shake = Math.sin(t * 42) * k * bump(t, 0.3, 1.6, 0.15);
    for (const [side, s] of [
      ['left', 1],
      ['right', -1],
    ] as const) {
      pose.arm(side, {
        down: lerp(p.seated ? 1.05 : 1.2, 1.1, k),
        fwd: lerp(0.4, 0.85, k),
        yaw: s * 0.45 * k,
        elbow: lerp(0.9, 1.9, k),
        pronate: 0.5,
      });
    }
    pose.rot('spine', 0.04 * k, 0, shake * 0.05);
    pose.rot('chest', 0.03 * k, 0, -shake * 0.04);
    pose.rot('head', 0.08 * k, shake * 0.05, shake * 0.07);
  },
  2.1,
  { oneShot: true },
);

addProc(
  'sig.flurry.flap',
  (pose, t, p) => {
    base(pose, p);
    const k = bump(t, 0, 2.4, 0.2);
    // flippers flapping fast at the sides, a happy bounce on the toes
    const flap = Math.sin(t * 18) * 0.35 * k;
    pose.hips.y += Math.abs(Math.sin(t * 9)) * k * (p.seated ? 0.012 : 0.03);
    pose.arm('left', { down: lerp(p.seated ? 1.05 : 1.2, 0.55, k) + flap, fwd: -0.1 * k, elbow: 0.1 });
    pose.arm('right', { down: lerp(p.seated ? 1.05 : 1.2, 0.55, k) + flap, fwd: -0.1 * k, elbow: 0.1 });
    pose.rot('head', -0.15 * k, 0, Math.sin(t * 6) * 0.06 * k);
  },
  2.5,
  { oneShot: true },
);

addProc(
  'sig.puddle.ribbit',
  (pose, t, p) => {
    base(pose, p);
    rest(pose, p.seated);
    const k = bump(t, 0, 2.6, 0.35);
    // chin up and chest out for a croak, two little bounces with it
    const croak = bump(t, 0.5, 1.0, 0.15) + bump(t, 1.3, 1.8, 0.15);
    pose.rot('head', -0.18 * k - 0.06 * croak, 0, 0);
    pose.rot('spine', -0.08 * k, 0, 0);
    pose.hips.y += croak * (p.seated ? 0.01 : 0.02);
  },
  2.7,
  { oneShot: true },
);

addProc(
  'sig.puddle.raindrop',
  (pose, t, p) => {
    base(pose, p);
    rest(pose, p.seated);
    const k = bump(t, 0, 4.4, 0.5);
    // looks up and holds one mitten out, palm up, to catch a drop; then a slow, pleased nod
    const nod = bump(t, 2.9, 3.9, 0.3);
    pose.arm('right', {
      down: lerp(p.seated ? 1.05 : 1.2, 0.75, k),
      fwd: lerp(0.4, 0.95, k),
      elbow: lerp(0.9, 0.7, k),
      pronate: lerp(0.5, -1.2, k),
    });
    pose.hand('right', 0.1 * k + 0.28 * (1 - k));
    pose.rot('head', -0.3 * k * (1 - nod) + 0.15 * nod, 0.1 * k, 0.05 * k);
    pose.rot('chest', -0.05 * k, 0, 0);
  },
  4.5,
  { oneShot: true },
);

addProc(
  'sig.puddle.leap',
  (pose, t, p) => {
    base(pose, p);
    // a deep crouch, then a big froggy leap with the arms flung up and the legs kicked out
    const crouch = bump(t, 0, 0.8, 0.25);
    const air = Math.sin(Math.min(1, Math.max(0, (t - 0.6) / 1.0)) * Math.PI);
    pose.hips.y += air * (p.seated ? 0.035 : 0.12) - crouch * (p.seated ? 0 : 0.035);
    pose.rot('spine', 0.2 * crouch - 0.12 * air, 0, 0);
    pose.rot('head', -0.15 * air, 0, 0);
    for (const side of ['left', 'right'] as const) {
      pose.arm(side, {
        down: lerp(lerp(p.seated ? 1.05 : 1.2, 1.25, crouch), -0.4, air),
        fwd: 0.3 * crouch + 0.2 * air,
        elbow: 0.3,
      });
    }
    if (!p.seated) {
      const leg = { flex: crouch * 0.8 - air * 0.2, knee: crouch * 1.4 + air * 0.3, out: 0.3 * air };
      pose.leg('left', leg);
      pose.leg('right', leg);
    }
  },
  2.0,
  { oneShot: true },
);

addProc(
  'sig.smudge.groove',
  (pose, t, p) => {
    base(pose, p);
    rest(pose, p.seated);
    const k = bump(t, 0, 4.2, 0.5);
    // into the track: nods on the beat, the shoulders shimmy, one mitten taps along
    const beat = Math.abs(Math.sin(t * Math.PI * 1.8));
    const shimmy = Math.sin(t * Math.PI * 1.8) * k;
    pose.rot('head', 0.14 * beat * k, 0, shimmy * 0.05);
    pose.rot('chest', 0, shimmy * 0.12, shimmy * 0.04);
    pose.rot('spine', 0.02 * beat * k, 0, 0);
    pose.arm('right', {
      down: lerp(p.seated ? 1.05 : 1.2, 0.95, k),
      fwd: lerp(0.4, 0.7, k),
      elbow: lerp(0.9, 1.3, k) + beat * 0.25 * k,
      pronate: 0.6,
    });
  },
  4.3,
  { oneShot: true },
);

addProc(
  'sig.smudge.listen',
  (pose, t, p) => {
    base(pose, p);
    rest(pose, p.seated);
    const k = bump(t, 0, 3.6, 0.45);
    // one mitten up to its headphone, the head leaning into it: listening for something in the mix
    pose.arm('left', {
      down: lerp(p.seated ? 1.05 : 1.2, -0.55, k),
      fwd: lerp(0.4, 0.2, k),
      elbow: lerp(0.9, 1.2, k),
      pronate: lerp(0.5, -0.6, k),
    });
    pose.rot('head', 0.05 * k, -0.1 * k, 0.22 * k);
    pose.rot('chest', 0, 0, 0.05 * k);
  },
  3.7,
  { oneShot: true },
);

addProc(
  'sig.smudge.rub',
  (pose, t, p) => {
    base(pose, p);
    const k = bump(t, 0, 2.8, 0.3);
    // paws together in front, rubbing fast: a sly, very pleased little scheme
    const rub = Math.sin(t * 20) * 0.14 * bump(t, 0.35, 2.4, 0.2);
    for (const [side, s] of [
      ['left', 1],
      ['right', -1],
    ] as const) {
      pose.arm(side, {
        down: lerp(p.seated ? 1.05 : 1.2, 0.9, k),
        fwd: lerp(0.4, 1.0, k) + rub * s,
        yaw: s * 0.32 * k,
        elbow: lerp(0.9, 1.95, k),
        pronate: lerp(0.5, -0.1, k),
      });
    }
    pose.rot('head', 0.1 * k, 0, Math.sin(t * 3) * 0.08 * k);
    pose.rot('spine', 0.06 * k, Math.sin(t * 3) * 0.05 * k, 0);
  },
  2.9,
  { oneShot: true },
);

addProc(
  'sig.posy.bounce',
  (pose, t, p) => {
    base(pose, p);
    const k = bump(t, 0, 2.4, 0.2);
    // three quick bouncy hops, mittens up
    const hopT = Math.min(1, Math.max(0, (t - 0.2) / 1.9));
    const hop = Math.abs(Math.sin(hopT * Math.PI * 3)) * (hopT > 0 && hopT < 1 ? 1 : 0);
    pose.hips.y += hop * (p.seated ? 0.022 : 0.08);
    for (const side of ['left', 'right'] as const) {
      pose.arm(side, { down: lerp(p.seated ? 1.05 : 1.2, -0.3, k), fwd: 0.35 * k, elbow: 0.7 * k });
    }
    if (!p.seated) {
      pose.leg('left', { flex: hop * 0.3, knee: hop * 0.8 });
      pose.leg('right', { flex: hop * 0.3, knee: hop * 0.8 });
    }
    pose.rot('head', -0.1 * k, 0, Math.sin(t * 9) * 0.06 * k);
  },
  2.5,
  { oneShot: true },
);

addProc(
  'sig.posy.earShake',
  (pose, t, p) => {
    base(pose, p);
    rest(pose, p.seated);
    // a quick shake of the head that sends the ears flopping, then a pleased little tilt
    const shake = Math.sin(t * 22) * bump(t, 0.2, 1.1, 0.12);
    const tilt = bump(t, 1.3, 2.6, 0.3);
    pose.rot('head', 0.02, shake * 0.22, shake * 0.12 + tilt * 0.16);
    pose.rot('chest', 0, shake * 0.05, 0);
  },
  2.7,
  { oneShot: true },
);

addProc(
  'sig.posy.cheer',
  (pose, t, p) => {
    base(pose, p);
    rest(pose, p.seated);
    const k = bump(t, 0, 2.6, 0.3);
    // two quick claps up by the cheek, then a tiny fist pump with the right mitten
    const clap = Math.abs(Math.sin(t * 11)) * bump(t, 0.3, 1.4, 0.15);
    const pump = bump(t, 1.5, 2.4, 0.2);
    for (const [side, s] of [
      ['left', 1],
      ['right', -1],
    ] as const) {
      const pumping = side === 'right' ? pump : 0;
      pose.arm(side, {
        down: lerp(p.seated ? 1.05 : 1.2, 0.6 - pumping * 0.9, k),
        fwd: lerp(0.4, 1.05, k),
        yaw: s * (0.15 + 0.15 * clap) * k * (1 - pumping),
        elbow: lerp(0.9, 1.9, k),
        pronate: lerp(0.5, -0.2, k),
      });
    }
    pose.hand('right', 0.28 + 0.6 * pump);
    pose.rot('head', -0.06 * k, 0, 0.08 * k);
  },
  2.7,
  { oneShot: true },
);

// The ids registered here (for the tests).
export const BUDDY_CLIP_IDS: readonly string[] = [
  'buddy.waddle',
  'buddy.scurry',
  'buddy.trot',
  'buddy.shuffle',
  'buddy.hop',
  'buddy.bounce',
  'buddy.sneak',
  'sig.toffee.ponder',
  'sig.toffee.nodAlong',
  'sig.toffee.hop',
  'sig.juniper.tidy',
  'sig.juniper.check',
  'sig.juniper.bow',
  'sig.nimbus.drift',
  'sig.nimbus.daydream',
  'sig.nimbus.float',
  'sig.maple.snuggle',
  'sig.maple.listen',
  'sig.maple.pounce',
  'sig.flurry.warmUp',
  'sig.flurry.shiver',
  'sig.flurry.flap',
  'sig.puddle.ribbit',
  'sig.puddle.raindrop',
  'sig.puddle.leap',
  'sig.smudge.groove',
  'sig.smudge.listen',
  'sig.smudge.rub',
  'sig.posy.bounce',
  'sig.posy.earShake',
  'sig.posy.cheer',
];
