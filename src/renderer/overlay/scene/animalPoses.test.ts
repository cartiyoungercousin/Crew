import { describe, expect, it } from 'vitest';
import { animalProc, type AnimalPoseApi } from '../../office/character/animal/animalCatalog';
import type { AnimalBone } from '../../office/character/animal/AnimalRig';
import { makeSim, run } from '../sim/simTestKit';
import { GESTURES, POSE_IDS, type GestureId, type PoseId } from '../sim/vocab';
import {
  GESTURE_REFS,
  POSE_REFS,
  SEATED_POSES,
  animalMiniRefs,
  animalRefFor,
  baseRefFor,
  gestureRefFor,
  isSeatedPose,
} from './animalMini';
import { MAX_STAND_PITCH, OVERLAY_POSES } from './animalPoses';

interface Metrics {
  corePitch: number;
  // The most the whole animal is pitched, rad.
  rootPitch: number;
  rootRoll: number;
}

const CORES: readonly AnimalBone[] = ['body', 'hips'];

function measure(ref: string): Metrics {
  const out: Metrics = { corePitch: 0, rootPitch: 0, rootRoll: 0 };
  if (ref.startsWith('clip:')) return out; // the animal's own clips are its own gait
  const clip = animalProc(ref.slice('proc:'.length))!;
  for (const species of ['pug', 'cat'] as const) {
    for (let t = 0; t <= clip.duration + 1e-6; t += 0.05) {
      const api: AnimalPoseApi = {
        species,
        params: { seated: false, sitDrop: 0, walkPhase: 0 },
        root: { x: 0, y: 0, z: 0, pitch: 0, roll: 0 },
        clock: t,
        rump: { y: 0.2, z: -0.25 },
        core: { y: 0.1, z: 0 },
        has: () => true,
        rot(bone, pitch) {
          if (CORES.includes(bone)) out.corePitch = Math.max(out.corePitch, Math.abs(pitch));
        },
        move: () => undefined,
      };
      clip.fn(api, t);
      out.rootPitch = Math.max(out.rootPitch, Math.abs(api.root.pitch));
      out.rootRoll = Math.max(out.rootRoll, Math.abs(api.root.roll));
    }
  }
  return out;
}

const cache = new Map<string, Metrics>();
const metrics = (ref: string): Metrics => {
  let m = cache.get(ref);
  if (!m) cache.set(ref, (m = measure(ref)));
  return m;
};

/** A pose that sits the animal up on its haunches: the core pitched well nose-up */
const sitsUp = (ref: string): boolean => metrics(ref).corePitch > 0.5;

const HAS_ALL = (): boolean => true;
const NO_RUN = (name: string): boolean => name !== 'Run';
const ANIMAL_REF = /^(clip:(Idle|Walk|Run)|proc:(animal|sig|overlay)\.[A-Za-z.]+)$/;

describe('an animal never gets a humanoid clip', () => {
  it('every ref the animal mini can ask for is one of its own clips or a pose of the animal catalog', () => {
    for (const ref of animalMiniRefs()) {
      expect(ref, ref).toMatch(ANIMAL_REF);
      expect(animalProc(ref.slice('proc:'.length)), ref).toBeDefined();
    }
    for (const ref of Object.values(OVERLAY_POSES)) {
      expect(ref.startsWith('proc:overlay.'), ref).toBe(true);
      expect(animalProc(ref.slice('proc:'.length)), ref).toBeDefined();
    }
  });

  it('every pose, gait, carry and held state of the vocabulary picks a quadruped ref', () => {
    for (const pose of [null, ...POSE_IDS]) {
      for (const gait of ['stand', 'walk', 'run'] as const) {
        for (const upper of [null, 'flag', 'think', 'carry'] as const) {
          for (const held of [false, true]) {
            for (const has of [HAS_ALL, NO_RUN]) {
              const ref = baseRefFor(
                { gait, pose, upper, carrying: false, held, species: 'cat' },
                has,
              );
              expect(ref, `${pose}/${gait}/${upper}/${held}`).toMatch(ANIMAL_REF);
            }
          }
        }
      }
    }
  });

  it('walking and running are the animals own Walk and Run clips, whatever pose or upper pose the buddy is in', () => {
    for (const pose of [null, ...POSE_IDS]) {
      for (const upper of [null, 'flag', 'carry'] as const) {
        const walk = baseRefFor(
          { gait: 'walk', pose, upper, carrying: false, held: false, species: 'pug' },
          HAS_ALL,
        );
        const runRef = baseRefFor(
          { gait: 'run', pose, upper, carrying: true, held: false, species: 'pug' },
          HAS_ALL,
        );
        expect(walk).toBe('clip:Walk');
        expect(runRef).toBe('clip:Run');
      }
    }
  });

  it('a gesture never plays on a walking animal', () => {
    for (const id of Object.keys(GESTURES) as GestureId[]) {
      const ref = animalRefFor(
        {
          gait: 'walk',
          pose: 'stand',
          upper: null,
          carrying: false,
          held: false,
          species: 'dog' as never,
          gesture: id,
        },
        HAS_ALL,
      );
      expect(ref, id).toBe('clip:Walk');
    }
  });
});

describe('an animal never stands up on its hind legs', () => {
  it('the overlay poses keep the whole body within 0.2 rad of level and the core bone nearly flat', () => {
    for (const ref of Object.values(OVERLAY_POSES)) {
      const m = metrics(ref);
      expect(m.rootPitch, ref).toBeLessThanOrEqual(MAX_STAND_PITCH);
      expect(m.corePitch, ref).toBeLessThanOrEqual(0.3);
      expect(m.rootRoll, ref).toBeLessThanOrEqual(0.1);
    }
  });

  it('a standing gesture is never a seated pose: the sit-up refs are only used for a buddy that sits', () => {
    for (const id of Object.keys(GESTURES) as GestureId[]) {
      const entry = GESTURE_REFS[id];
      if (typeof entry === 'string') {
        expect(sitsUp(entry), `${id}: ${entry}`).toBe(false);
        continue;
      }
      expect(sitsUp(entry[0]), `${id} standing: ${entry[0]}`).toBe(false);
      expect(metrics(entry[0]).rootPitch, `${id} standing`).toBeLessThanOrEqual(MAX_STAND_PITCH);
    }
  });

  it('a standing pose is level: only the sitting poses sit the animal up', () => {
    for (const pose of POSE_IDS) {
      const ref = POSE_REFS[pose];
      if (!ref) continue;
      if (SEATED_POSES.has(pose)) continue;
      expect(sitsUp(ref), `${pose}: ${ref}`).toBe(false);
      expect(metrics(ref).rootPitch, `${pose}: ${ref}`).toBeLessThanOrEqual(MAX_STAND_PITCH);
    }
  });

  it('seated variants are chosen only for a seated pose', () => {
    for (const id of Object.keys(GESTURES) as GestureId[]) {
      for (const pose of POSE_IDS) {
        const ref = gestureRefFor(id, isSeatedPose(pose));
        if (!isSeatedPose(pose)) expect(sitsUp(ref), `${id} while ${pose}`).toBe(false);
      }
    }
  });

  it('through ten minutes of the whole crew idling, working, asking and being poked, an animal is level unless it sits', () => {
    const sim = makeSim(5, { seed: 23, hourOf: () => 14 });
    const states = [
      'idle',
      'editing',
      'thinking',
      'reading',
      'running',
      'needs_approval',
      'error',
    ] as const;
    let ticks = 0;
    let worst = 0;
    const check = () => {
      for (const b of sim.order) {
        const ref = animalRefFor(
          {
            gait: b.gait,
            pose: b.pose,
            upper: b.upper,
            carrying: b.upper === 'carry',
            held: b.held,
            species: 'pug',
            gesture: b.gesture ? b.gesture.id : null,
          },
          HAS_ALL,
        );
        expect(ref).toMatch(ANIMAL_REF);
        ticks++;
        if (sitsUp(ref)) {
          // the animal sits up only while the buddy is seated: its pose says so (a gesture plays
          // the seated variant)
          expect(isSeatedPose(b.pose), `${b.behavior}: ${ref} while ${b.pose}`).toBe(true);
        }
        worst = Math.max(worst, metrics(ref).rootPitch);
      }
    };
    for (let round = 0; round < 40; round++) {
      sim.order.forEach((b, i) => {
        const visual = states[(round + i) % states.length]!;
        sim.setAgent(b.id, {
          visual,
          label: visual,
          needsApproval: visual === 'needs_approval',
          waitingSince: null,
        });
      });
      run(sim, 15, check);
    }
    expect(ticks).toBeGreaterThan(10_000);
    expect(worst).toBeLessThanOrEqual(MAX_STAND_PITCH);
  }, 120_000);

  it('picked up by the collar it is never put into a standing-up pose', () => {
    const sim = makeSim(1);
    const b = sim.order[0]!;
    b.x = 600;
    expect(sim.grab(b.id, 600, 500)).toBe(true);
    run(sim, 2);
    const ref = animalRefFor(
      {
        gait: b.gait,
        pose: b.pose,
        upper: b.upper,
        carrying: false,
        held: b.held,
        species: 'cat',
        gesture: b.gesture ? b.gesture.id : null,
      },
      HAS_ALL,
    );
    expect(b.held).toBe(true);
    expect(ref).toBe(OVERLAY_POSES.held);
    expect(sitsUp(ref)).toBe(false);
  });
});

describe('the pose vocabulary the animals are asked for', () => {
  it('lists every gesture, so none of them falls through to a humanoid pose', () => {
    for (const id of Object.keys(GESTURES)) expect(GESTURE_REFS[id as GestureId], id).toBeDefined();
    expect(POSE_IDS.length).toBeGreaterThan(20);
    const unused: PoseId[] = POSE_IDS.filter((p) => !POSE_REFS[p] && p !== 'stand' && p !== 'doze');
    // the poses left to the Idle clip are the ones that only mean "stand and breathe" for an animal
    expect(unused.length).toBeLessThan(8);
  });
});
