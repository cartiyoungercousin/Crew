import { describe, expect, it } from 'vitest';
import {
  ANIMAL_FORM,
  ANIMAL_REACTIONS,
  REACTION_KINDS,
  REACTION_SECONDS,
  type ReactionKind,
} from '@shared/animationReactions';
import { procClip } from './catalogAll';
import type { ClipParams } from './clips';
import { POSE_BONES, Pose } from './pose';
import {
  LAYER_REACTIONS,
  REACTION_FACE,
  animalReactionRef,
  isClipReaction,
  reactionAmount,
  reactionClipId,
} from './reactionClips';
import { AnimalAnimator } from './animal/animalPlayer';
import { animalProc, describeAnimalRef, type AnimalPoseApi } from './animal/animalCatalog';
import { loadAnimalRig } from './animal/animalGaitCheck.testutil';
import type { RootPose } from './animal/AnimalRig';
import { ROLES } from './expressions';

const seated: ClipParams = { seated: true, sitDrop: 0.21, walkPhase: 0 };
const standing: ClipParams = { seated: false, sitDrop: 0.21, walkPhase: 0 };

const CLIP_KINDS = REACTION_KINDS.filter(isClipReaction);
const humanoidIds = [
  ...CLIP_KINDS.map((kind) => reactionClipId(kind)),
  reactionClipId('highFive', 'left'),
];

describe('reaction clips (people and anime characters)', () => {
  it('every reaction but the two layer reactions has a clip, registered as a one-shot of the shared length', () => {
    expect(LAYER_REACTIONS).toEqual(['footTap', 'watchCheck']);
    for (const kind of CLIP_KINDS) {
      const clip = procClip(reactionClipId(kind));
      expect(clip, kind).toBeDefined();
      expect(clip!.oneShot, kind).toBe(true);
      expect(clip!.duration, kind).toBe(REACTION_SECONDS[kind]);
      expect(clip!.seatedOnly, kind).toBeFalsy(); // seated or standing
    }
    expect(procClip('react.highFiveLeft')!.duration).toBe(REACTION_SECONDS.highFive);
  });

  it('writes finite, unit rotations seated and standing, over the whole length and past it', () => {
    for (const id of humanoidIds) {
      const clip = procClip(id.slice(0))!;
      for (const params of [seated, standing]) {
        for (let t = 0; t <= clip.duration + 0.5; t += 0.05) {
          const pose = new Pose();
          clip.fn(pose, t, params);
          for (const [i, q] of pose.q.entries()) {
            expect(Number.isFinite(q.x + q.y + q.z + q.w), `${id}@${t} ${POSE_BONES[i]}`).toBe(
              true,
            );
            expect(q.length(), `${id}@${t} ${POSE_BONES[i]}`).toBeCloseTo(1, 4);
          }
          expect(pose.mouth).toBeGreaterThanOrEqual(0);
          expect(pose.mouth).toBeLessThanOrEqual(1);
          for (const side of ['left', 'right'] as const) {
            expect(pose.hands[side].curl).toBeGreaterThanOrEqual(0);
            expect(pose.hands[side].curl).toBeLessThanOrEqual(1.0001);
          }
        }
      }
    }
  });

  it('starts and ends at the resting pose, so the cross-fades in and out never snap', () => {
    for (const id of humanoidIds) {
      const clip = procClip(id)!;
      for (const params of [seated, standing]) {
        const first = new Pose();
        const last = new Pose();
        clip.fn(first, 0, params);
        clip.fn(last, clip.duration, params);
        for (const [i, bone] of POSE_BONES.entries()) {
          expect(first.q[i]!.angleTo(last.q[i]!), `${id} ${bone}`).toBeLessThan(0.02);
        }
        expect(first.mouth).toBe(0);
        expect(last.mouth).toBe(0);
      }
    }
  });

  it('is smooth: no bone turns more than 0.2 rad between two 60 fps frames', () => {
    for (const id of humanoidIds) {
      const clip = procClip(id)!;
      for (const params of [seated, standing]) {
        let prev: Pose | null = null;
        for (let t = 0; t <= clip.duration; t += 1 / 60) {
          const pose = new Pose();
          clip.fn(pose, t, params);
          if (prev) {
            for (const [i, bone] of POSE_BONES.entries()) {
              expect(prev.q[i]!.angleTo(pose.q[i]!), `${id}@${t.toFixed(2)} ${bone}`).toBeLessThan(
                0.2,
              );
            }
          }
          prev = pose;
        }
      }
    }
  });

  it('does real work: each clip moves the arms or the head by a visible amount, and the face wearing it is eased in', () => {
    for (const kind of CLIP_KINDS) {
      const clip = procClip(reactionClipId(kind))!;
      const rest = new Pose();
      clip.fn(rest, 0, seated);
      let most = 0;
      for (let t = 0; t <= clip.duration; t += 0.05) {
        const pose = new Pose();
        clip.fn(pose, t, seated);
        for (const bone of [
          'leftUpperArm',
          'rightUpperArm',
          'rightLowerArm',
          'head',
          'chest',
        ] as const) {
          most = Math.max(most, pose.get(bone).angleTo(rest.get(bone)));
        }
      }
      expect(most, kind).toBeGreaterThan(0.12);
    }
    for (const [kind, face] of Object.entries(REACTION_FACE)) {
      expect(REACTION_KINDS, kind).toContain(kind);
      for (const [role, weight] of Object.entries(face)) {
        expect(ROLES, role).toContain(role);
        expect(weight).toBeGreaterThan(0);
        expect(weight).toBeLessThanOrEqual(1);
      }
    }
  });

  it('the right and the left high-five raise different arms (right hand meets left hand)', () => {
    const right = new Pose();
    const left = new Pose();
    const rest = new Pose();
    procClip('react.highFive')!.fn(right, 0.5, standing);
    procClip('react.highFiveLeft')!.fn(left, 0.5, standing);
    procClip('react.highFive')!.fn(rest, 0, standing);
    const raised = (pose: Pose, bone: 'leftUpperArm' | 'rightUpperArm') =>
      pose.get(bone).angleTo(rest.get(bone));
    expect(raised(right, 'rightUpperArm')).toBeGreaterThan(1);
    expect(raised(right, 'leftUpperArm')).toBeLessThan(0.05);
    expect(raised(left, 'leftUpperArm')).toBeGreaterThan(1);
    expect(raised(left, 'rightUpperArm')).toBeLessThan(0.05);
  });

  it('the layer reactions have a smooth 0..1 envelope that is zero at both ends', () => {
    for (const kind of LAYER_REACTIONS) {
      const total = REACTION_SECONDS[kind];
      expect(reactionAmount(kind, 0)).toBe(0);
      expect(reactionAmount(kind, total)).toBeLessThan(1e-6);
      expect(reactionAmount(kind, total / 2)).toBeCloseTo(1, 5);
      let prev = 0;
      for (let t = 0; t <= total; t += 1 / 60) {
        const a = reactionAmount(kind, t);
        expect(Math.abs(a - prev)).toBeLessThan(0.08);
        prev = a;
      }
    }
  });

  it('the refs line up with the shared vocabulary', () => {
    expect(reactionClipId('facepalm')).toBe('react.facepalm');
    expect(reactionClipId('highFive', 'left')).toBe('react.highFiveLeft');
    for (const kind of REACTION_KINDS) {
      expect(animalReactionRef(kind)).toBe(`proc:animal.react.${ANIMAL_FORM[kind]}`);
    }
  });
});

describe('animal reaction forms', () => {
  const ids = ANIMAL_REACTIONS.map((form) => `animal.react.${form}`);

  it('exist, are one-shots and are short', () => {
    for (const id of ids) {
      const clip = animalProc(id);
      expect(clip, id).toBeDefined();
      expect(clip!.oneShot, id).toBe(true);
      expect(clip!.duration, id).toBeGreaterThan(1);
      expect(clip!.duration, id).toBeLessThanOrEqual(3.5);
    }
  });

  function stub(species: 'pug' | 'cat', seatedNow: boolean): AnimalPoseApi & { written: number[] } {
    const written: number[] = [];
    const root: RootPose = { x: 0, y: 0, z: 0, pitch: 0, roll: 0 };
    return {
      species,
      params: { seated: seatedNow, sitDrop: 0, walkPhase: 0 },
      stride: { walk: 0.6, run: 1 },
      root,
      clock: 1,
      rump: { y: 0.4, z: -0.3 },
      core: { y: 0.45, z: 0 },
      written,
      has: () => true,
      rot: (_bone, pitch, yaw = 0, roll = 0) => void written.push(pitch, yaw, roll),
      move: (_bone, x, y, z) => void written.push(x, y, z),
    };
  }

  it.each(ids)('%s writes finite numbers seated and standing, for both animals', (id) => {
    const clip = animalProc(id)!;
    for (const species of ['pug', 'cat'] as const) {
      for (const seatedNow of [true, false]) {
        const api = stub(species, seatedNow);
        for (let t = 0; t <= clip.duration + 0.4; t += 0.05) {
          clip.fn(api, t);
          for (const v of Object.values(api.root)) expect(Number.isFinite(v), id).toBe(true);
        }
        expect(api.written.every(Number.isFinite), id).toBe(true);
        expect(Math.max(...api.written.map(Math.abs), 0), id).toBeLessThan(4);
      }
    }
  });

  it('every kind has a form the real pug and cat rigs can play: bones stay finite and the animal is not thrown around', async () => {
    for (const species of ['pug', 'cat'] as const) {
      const rig = await loadAnimalRig(species);
      try {
        const animator = new AnimalAnimator(rig);
        animator.params.seated = true;
        animator.play('proc:animal.sit', 0, 0);
        animator.update(0.1);
        for (const kind of REACTION_KINDS) {
          const ref = animalReactionRef(kind);
          const info = describeAnimalRef(ref, rig);
          expect(info, `${species} ${ref}`).not.toBeNull();
          animator.play(ref, 0, 0.25);
          for (let t = 0; t < info!.duration + 0.3; t += 1 / 30) animator.update(1 / 30);
          rig.root.updateMatrixWorld(true);
          const pos = rig.root.position;
          expect(Number.isFinite(pos.x + pos.y + pos.z), `${species} ${ref}`).toBe(true);
          expect(Math.abs(pos.y), `${species} ${ref}`).toBeLessThan(0.5);
        }
      } finally {
        rig.dispose();
      }
    }
  });
});

describe('every reaction has a body somewhere', () => {
  it('clip, layer or animal form for each kind', () => {
    const kinds: ReactionKind[] = [...REACTION_KINDS];
    for (const kind of kinds) {
      const person = isClipReaction(kind) ? procClip(reactionClipId(kind)) : 'layer';
      expect(person, kind).toBeTruthy();
      expect(animalProc(`animal.react.${ANIMAL_FORM[kind]}`), kind).toBeDefined();
    }
  });
});
