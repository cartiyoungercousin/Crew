import { describe, expect, it } from 'vitest';
import { VISUAL_STATES } from '@shared/agent';
import { procClip } from '../character/catalogAll';
import { animalProc } from '../character/animal/animalCatalog';
import '../character/animal/animalReactions';
import { Pose, POSE_BONES } from '../character/pose';
import { rest } from '../character/reactionClips';
import {
  ACTIVITIES,
  ACTIVITY_BY_ID,
  ACTIVITY_FACE,
  FILE_WINDOW,
  TRIP_PLACES,
  activitySeconds,
  spotsNeeded,
} from './activityCatalog';
import { MICRO_REFS, microDelay } from './helperMicro';

const name = (ref: string): string => ref.slice('proc:'.length);

describe('the repertoire is well formed', () => {
  it('has unique ids, a body, states from the real list and beats that add up', () => {
    expect(new Set(ACTIVITIES.map((a) => a.id)).size).toBe(ACTIVITIES.length);
    for (const a of ACTIVITIES) {
      expect(ACTIVITY_BY_ID.get(a.id)).toBe(a);
      expect(['person', 'animal']).toContain(a.body);
      expect(a.states.length, a.id).toBeGreaterThan(0);
      for (const s of a.states) expect(VISUAL_STATES, `${a.id} ${s}`).toContain(s);
      expect(a.steps.length, a.id).toBeGreaterThan(0);
      expect(activitySeconds(a), a.id).toBeGreaterThan(1);
      expect(a.weight, a.id).toBeGreaterThan(0);
      expect(a.cooldownS, a.id).toBeGreaterThanOrEqual(30);
    }
  });

  it('never starts in a state where the owner has to find the character', () => {
    for (const a of ACTIVITIES)
      for (const bad of ['needs_approval', 'error', 'blocked', 'web'] as const)
        expect(a.states, `${a.id} may start in ${bad}`).not.toContain(bad);
  });

  it('every trip names a place that exists, a chat is a pair at a place with room for two, a desk activity has no place', () => {
    for (const a of ACTIVITIES) {
      if (a.kind === 'trip') {
        expect(TRIP_PLACES, a.id).toContain(a.place);
        expect(activitySeconds(a), a.id).toBeLessThanOrEqual(12);
      } else {
        expect(a.place, a.id).toBeUndefined();
        expect(activitySeconds(a), a.id).toBeLessThanOrEqual(7);
      }
      if (a.pair) {
        expect(a.kind).toBe('trip');
        expect(a.steps.length).toBeGreaterThanOrEqual(2);
        expect(spotsNeeded(a)).toBe(2);
      } else expect(spotsNeeded(a)).toBe(1);
    }
  });

  it('a layer activity (a glance) holds no clip, and everything that uses hands is a person’s', () => {
    for (const a of ACTIVITIES) {
      if (a.gaze) for (const s of a.steps) expect(s.ref, a.id).toBeNull();
      if (a.hands) expect(a.body, a.id).toBe('person');
    }
  });

  it('every clip an activity plays exists, for the body it is written for, and lasts as long as its beat', () => {
    for (const a of ACTIVITIES) {
      for (const s of a.steps) {
        if (s.ref === null) continue;
        expect(s.ref.startsWith('proc:'), `${a.id} ${s.ref}`).toBe(true);
        const clip = a.body === 'person' ? procClip(name(s.ref)) : animalProc(name(s.ref));
        expect(clip, `${a.id}: ${s.ref}`).toBeDefined();
        expect(
          Math.abs(clip!.duration - s.seconds),
          `${a.id}: ${s.ref} lasts ${clip!.duration}`,
        ).toBeLessThanOrEqual(0.5);
        // a standing trip never plays a clip made for the chair (the animal sitting poses are for
        // the desk activities)
        if (a.kind === 'trip' && 'seatedOnly' in clip!)
          expect(clip.seatedOnly, `${a.id}: ${s.ref}`).toBeFalsy();
      }
    }
  });

  it('a face and a file window refer to real activities', () => {
    for (const id of Object.keys(ACTIVITY_FACE))
      expect(ACTIVITY_BY_ID.has(id as never), id).toBe(true);
    for (const [id, w] of Object.entries(FILE_WINDOW)) {
      const a = ACTIVITY_BY_ID.get(id as never)!;
      expect(a, id).toBeDefined();
      expect(w![0]).toBeLessThan(w![1]);
      expect(w![1]).toBeLessThanOrEqual(activitySeconds(a));
    }
  });

  it('the helpers’ small things are clips that exist and the delay is 12 to 30 s', () => {
    for (const ref of MICRO_REFS) expect(procClip(name(ref)), ref).toBeDefined();
    expect(microDelay(() => 0)).toBe(12);
    expect(microDelay(() => 0.999999)).toBeCloseTo(30, 1);
  });
});

describe('the activity clips (act.*)', () => {
  const ids = ACTIVITIES.flatMap((a) => a.steps.map((s) => s.ref))
    .filter((r): r is string => !!r && r.startsWith('proc:act.'))
    .map(name);

  it('there is a clip for every act.* beat and none of them is missing', () => {
    expect(ids.length).toBeGreaterThanOrEqual(10);
    for (const id of ids) expect(procClip(id), id).toBeDefined();
  });

  const quatDot = (a: Pose, b: Pose, i: number): number => Math.abs(a.q[i]!.dot(b.q[i]!));

  it.each([true, false])(
    'each one is finite throughout and starts and ends at rest (seated: %s)',
    (seated) => {
      for (const id of ids) {
        const clip = procClip(id)!;
        expect(clip.oneShot, id).toBe(true);
        const params = { seated, sitDrop: 0.3, walkPhase: 0 };
        const resting = new Pose().reset();
        rest(resting, seated, 0.3);
        const pose = new Pose();
        for (let t = 0; t <= clip.duration + 0.01; t += 0.05) {
          pose.reset();
          clip.fn(pose, t, params);
          for (const q of pose.q) {
            expect(Number.isFinite(q.x + q.y + q.z + q.w), `${id} t=${t}`).toBe(true);
            expect(Math.abs(q.length() - 1), `${id} unit t=${t}`).toBeLessThan(1e-5);
          }
          expect(Number.isFinite(pose.hips.x + pose.hips.y + pose.hips.z)).toBe(true);
          expect(pose.mouth).toBeGreaterThanOrEqual(0);
          expect(pose.mouth).toBeLessThanOrEqual(1);
        }
        for (const t of [0, clip.duration]) {
          pose.reset();
          clip.fn(pose, t, params);
          for (const bone of [
            'leftUpperArm',
            'leftLowerArm',
            'rightUpperArm',
            'rightLowerArm',
          ] as const) {
            const i = POSE_BONES.indexOf(bone);
            expect(quatDot(pose, resting, i), `${id} ${bone} at ${t}`).toBeGreaterThan(0.995);
          }
          for (const bone of ['spine', 'chest', 'head'] as const) {
            const i = POSE_BONES.indexOf(bone);
            expect(quatDot(pose, resting, i), `${id} ${bone} at ${t}`).toBeGreaterThan(0.99);
          }
          expect(pose.mouth, `${id} mouth at ${t}`).toBeLessThan(0.05);
          expect(Math.abs(pose.hips.y - resting.hips.y), `${id} hips at ${t}`).toBeLessThan(0.002);
        }
      }
    },
  );

  it('the legs are the seat layer’s: no act clip moves a leg bone away from the rest it started with', () => {
    for (const id of ids) {
      const clip = procClip(id)!;
      for (const seated of [true, false]) {
        const params = { seated, sitDrop: 0.3, walkPhase: 0 };
        const resting = new Pose().reset();
        rest(resting, seated, 0.3);
        const pose = new Pose();
        for (let t = 0; t <= clip.duration; t += 0.2) {
          pose.reset();
          clip.fn(pose, t, params);
          for (const bone of [
            'leftUpperLeg',
            'leftLowerLeg',
            'rightUpperLeg',
            'rightLowerLeg',
          ] as const) {
            const i = POSE_BONES.indexOf(bone);
            expect(
              quatDot(pose, resting, i),
              `${id} ${bone} t=${t} seated=${seated}`,
            ).toBeGreaterThan(0.999);
          }
        }
      }
    }
  });
});
