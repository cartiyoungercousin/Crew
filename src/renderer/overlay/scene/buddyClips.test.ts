import { describe, expect, it } from 'vitest';
import { GESTURES, POSE_IDS, type GestureId, type PoseId } from '../sim/vocab';
import { gaitFrame } from '../world/gait';
import { GESTURE_CLIPS, POSE_CLIPS, SLEEPY_POSES, type ClipCtx } from './buddyClips';
import {
  IDX,
  MASK_RANGES,
  N,
  applyGestureMask,
  applyVec,
  envelope,
  keyframes,
  layerVec,
  mixVec,
  newVec,
  toVec,
} from './clipMath';
import { REACTION_KINDS, REACTION_SECONDS } from '@shared/animationReactions';
import { Pose } from '../../office/character/pose';

const DIMS = { thigh: 0.184, shin: 0.176, ankle: 0.028 };
const CTX: ClipCtx = { amount: 0.7, phase: 0.3, swing: 0.4, dims: DIMS, hipsRest: 0.408 };

describe('pose vectors', () => {
  it('an empty spec is the relaxed standing pose', () => {
    const v = toVec({});
    expect(v.length).toBe(N);
    expect(v[IDX.L]).toBeCloseTo(1.25); // arm down
    expect(v[IDX.R + 4]).toBeCloseTo(0.35);
    expect(v[IDX.LL]).toBe(0);
  });

  it('mixVec and layerVec blend numbers; a masked layer leaves the other indices alone', () => {
    const a = toVec({ head: [0, 0, 0], LL: { flex: 1 } });
    const b = toVec({ head: [1, 0, 0], LL: { flex: 0 } });
    const mid = mixVec(a, b, 0.5, newVec());
    expect(mid[IDX.head]).toBeCloseTo(0.5);
    expect(mid[IDX.LL]).toBeCloseTo(0.5);
    const base = toVec({ LL: { flex: 1 } });
    layerVec(base, b, 1, 6, 32); // upper body only
    expect(base[IDX.head]).toBe(1);
    expect(base[IDX.LL]).toBe(1); // legs untouched
  });

  it('keyframes ease between keys and hold the last one', () => {
    const clip = keyframes([
      [0, { head: [0, 0, 0] }],
      [1, { head: [1, 0, 0] }],
    ]);
    const out = newVec();
    clip(-1, out);
    expect(out[IDX.head]).toBe(0);
    clip(0.5, out);
    expect(out[IDX.head]).toBeCloseTo(0.5);
    clip(5, out);
    expect(out[IDX.head]).toBe(1);
  });

  it('a gesture envelope eases in and out (no snaps) and is 1 in between', () => {
    expect(envelope(0, 2)).toBe(0);
    expect(envelope(1, 2)).toBe(1);
    expect(envelope(2, 2)).toBe(0);
    expect(envelope(0.06, 2)).toBeGreaterThan(0);
    expect(envelope(0.06, 2)).toBeLessThan(1);
  });

  it('applies to a Pose without NaNs', () => {
    const pose = new Pose();
    applyVec(
      pose,
      toVec({
        rot: [1.5, 0, 0],
        head: [0.4, 0.2, 0.1],
        L: { down: -1.4 },
        LL: { flex: 1.5, knee: 2 },
      }),
    );
    for (const q of pose.q) expect([q.x, q.y, q.z, q.w].every(Number.isFinite)).toBe(true);
  });
});

describe('every pose and gesture of the vocabulary has a clip', () => {
  it('POSE_IDS and POSE_CLIPS agree', () => {
    expect(Object.keys(POSE_CLIPS).sort()).toEqual([...POSE_IDS].sort());
  });
  it('GESTURES and GESTURE_CLIPS agree', () => {
    expect(Object.keys(GESTURE_CLIPS).sort()).toEqual(Object.keys(GESTURES).sort());
  });
  it('sleepy poses exist', () => {
    for (const id of SLEEPY_POSES) expect(POSE_IDS).toContain(id);
  });
});

describe('the clips stay finite and sane over time', () => {
  const out = newVec();
  const check = (label: string, v: Float64Array) => {
    for (let i = 0; i < N; i++) {
      expect(Number.isFinite(v[i]), `${label}[${i}]`).toBe(true);
      expect(Math.abs(v[i]!), `${label}[${i}] = ${v[i]}`).toBeLessThan(4);
    }
  };
  it('all poses, 0 to 12 s', () => {
    for (const id of POSE_IDS) {
      for (let t = 0; t < 12; t += 0.37) {
        POSE_CLIPS[id as PoseId](t, CTX, out);
        check(`${id}@${t.toFixed(1)}`, out);
      }
    }
  });
  it('all gestures over their duration', () => {
    for (const [id, def] of Object.entries(GESTURES)) {
      for (let t = 0; t <= def.dur + 0.01; t += def.dur / 20) {
        GESTURE_CLIPS[id as GestureId](t, CTX, out);
        check(`${id}@${t.toFixed(2)}`, out);
      }
    }
  });
  it('gestures start and end near the pose they blend from (small arms and head values at the ends)', () => {
    // the envelope fades them in and out
    const rest = toVec({});
    for (const id of [
      'wave',
      'nod',
      'shrug',
      'salute',
      'dust_off',
      'thumbs_up',
      'clap',
      'look_around',
    ] as GestureId[]) {
      GESTURE_CLIPS[id](0, CTX, out);
      for (let i = IDX.L; i < IDX.LL; i++)
        expect(Math.abs(out[i]! - rest[i]!), `${id}[${i}]`).toBeLessThan(0.35);
    }
  });
  it('a pose never puts the hips below the floor: the lowest hips are a sitting pelvis', () => {
    for (const id of POSE_IDS) {
      POSE_CLIPS[id as PoseId](1, CTX, out);
      // hips y offset may drop by at most the hips height (the pelvis sits on the floor)
      expect(out[1]!, id).toBeGreaterThanOrEqual(-CTX.hipsRest - 1e-9);
    }
  });
});

describe('the walk cycle feeds the pose', () => {
  it('turns the IK frame into leg values the Pose accepts', () => {
    const f = gaitFrame(DIMS, 0.3, 0.8);
    const v = toVec({ hips: [0, f.hipsY, 0], LL: f.left, RL: f.right });
    expect(v[IDX.LL]).toBeCloseTo(f.left.flex);
    expect(v[IDX.RL + 1]).toBeCloseTo(f.right.knee);
  });
});

describe('the event reaction gestures (shared/animationReactions.ts)', () => {
  const NEW: readonly GestureId[] = ['facepalm', 'fist_pump', 'foot_tap', 'watch_check', 'phew'];

  // A mini that is busy: every number distinct, so a layer that touches the wrong part shows.
  const busy = () => {
    const v = newVec();
    for (let i = 0; i < N; i++) v[i] = 0.1 + i * 0.01;
    return v;
  };
  const mine = (mask: keyof typeof MASK_RANGES): number[] =>
    MASK_RANGES[mask].flatMap(([from, to]) =>
      Array.from({ length: to - from }, (_, i) => from + i),
    );

  it('are short beats with the masks that keep them in their lane', () => {
    for (const id of NEW) expect(GESTURES[id].dur, id).toBeLessThanOrEqual(3.5);
    expect(GESTURES.facepalm.mask).toBe('torsoR');
    expect(GESTURES.fist_pump.mask).toBe('torsoR');
    expect(GESTURES.phew.mask).toBe('torsoR');
    expect(GESTURES.watch_check.mask).toBe('headL');
    expect(GESTURES.foot_tap.mask).toBe('legs');
    expect(GESTURES.shake_head.mask).toBe('head');
  });

  it('no reaction lasts longer than the shared budget for it', () => {
    const byKind = {
      facepalm: 'facepalm',
      headShake: 'shake_head',
      fistPump: 'fist_pump',
      footTap: 'foot_tap',
      watchCheck: 'watch_check',
      stretchYawn: 'stretch_yawn',
      phew: 'phew',
      highFive: 'hi5_reach',
    } as const;
    for (const kind of REACTION_KINDS) {
      expect(GESTURES[byKind[kind]].dur, kind).toBeLessThanOrEqual(REACTION_SECONDS[kind] + 1e-9);
    }
  });

  it('a masked gesture changes only its own part of the body, whatever the mini is doing', () => {
    const out = newVec();
    for (const id of ['facepalm', 'fist_pump', 'phew', 'watch_check', 'shake_head'] as const) {
      const mask = GESTURES[id].mask as keyof typeof MASK_RANGES;
      const owned = new Set(mine(mask));
      let moved = 0;
      for (let t = 0; t <= GESTURES[id].dur; t += 0.05) {
        GESTURE_CLIPS[id](t, CTX, out);
        const base = busy();
        const ref = busy();
        applyGestureMask(base, out, GESTURES[id].mask, envelope(t, GESTURES[id].dur));
        for (let i = 0; i < N; i++) {
          if (owned.has(i)) moved = Math.max(moved, Math.abs(base[i]! - ref[i]!));
          else expect(base[i], `${id}[${i}] @${t.toFixed(2)}`).toBe(ref[i]);
        }
      }
      expect(moved, `${id} does something`).toBeGreaterThan(0.2);
    }
  });

  it('the left hand keeps typing while the right one faces palm, and the flag arm is untouched by the watch glance', () => {
    expect(mine('torsoR')).not.toContain(IDX.L);
    expect(mine('torsoR')).toContain(IDX.R);
    expect(mine('headL')).toContain(IDX.L);
    expect(mine('headL')).not.toContain(IDX.R);
    for (const mask of ['torsoR', 'headL', 'head'] as const)
      for (let i = IDX.LL; i < N; i++) expect(mine(mask), `${mask} leg ${i}`).not.toContain(i);
  });

  it('they start and end at rest on the part they own (nothing pops in or out)', () => {
    const rest = toVec({});
    const out = newVec();
    for (const id of ['facepalm', 'fist_pump', 'phew', 'watch_check'] as const) {
      const owned = mine(GESTURES[id].mask as keyof typeof MASK_RANGES);
      for (const t of [0, GESTURES[id].dur]) {
        GESTURE_CLIPS[id](t, CTX, out);
        for (const i of owned)
          expect(Math.abs(out[i]! - rest[i]!), `${id}[${i}]@${t}`).toBeLessThan(0.02);
      }
    }
  });

  it('the foot tap is a delta on the right leg only and lands back at zero', () => {
    const out = newVec();
    const rest = toVec({});
    let lift = 0;
    for (let t = 0; t <= GESTURES.foot_tap.dur + 1e-9; t += 0.02) {
      GESTURE_CLIPS.foot_tap(t, CTX, out);
      // hips, rotation, torso, head, both arms: the rest values, so nothing but the legs is ever
      // added
      for (let i = 0; i < IDX.LL; i++) expect(out[i]!, `index ${i} @${t}`).toBe(rest[i]!);
      for (let i = IDX.LL; i < IDX.RL; i++) expect(out[i]!, `left leg ${i} @${t}`).toBe(0);
      lift = Math.max(lift, Math.abs(out[IDX.RL + 1]!));
    }
    expect(lift).toBeGreaterThan(0.3);
    for (const t of [0, GESTURES.foot_tap.dur]) {
      GESTURE_CLIPS.foot_tap(t, CTX, out);
      for (let i = IDX.LL; i < N; i++) expect(Math.abs(out[i]!)).toBeLessThan(1e-9);
    }
  });

  it('the legs mask ADDS to whatever the legs are doing, and a zero weight adds nothing', () => {
    const base = busy();
    const before = Array.from(base);
    const over = newVec();
    GESTURE_CLIPS.foot_tap(0.5, CTX, over);
    applyGestureMask(base, over, 'legs', 1);
    for (let i = 0; i < N; i++) {
      if (i >= IDX.LL) expect(base[i]).toBeCloseTo(before[i]! + over[i]!);
      else expect(base[i]).toBe(before[i]);
    }
    const again = busy();
    applyGestureMask(again, over, 'legs', 0);
    expect(Array.from(again)).toEqual(Array.from(busy()));
  });
});
