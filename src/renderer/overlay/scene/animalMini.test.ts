import { Group, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { animalProc } from '../../office/character/animal/animalCatalog';
import type { CharacterAnimator } from '../../office/character/animator';
import { GESTURES, POSE_IDS, type GestureId } from '../sim/vocab';
import {
  ANIMAL_FRONT_YAW,
  ANIMAL_MAX_YAW,
  ANIMAL_MINI_SCALE,
  ANIMAL_YAW_GAIN,
  AnimalMini,
  GAIT_REFS,
  GESTURE_REFS,
  POSE_REFS,
  STAND_IN_FOR_SIT,
  STRIDE_FIX,
  TROT_GAITS,
  animalMiniRefs,
  type AnimalMiniRig,
} from './animalMini';
import { OVERLAY_POSES } from './animalPoses';

const P_SIGH = OVERLAY_POSES.sigh;
const P_CHEER = OVERLAY_POSES.cheer;
const P_PAW_TAP = OVERLAY_POSES.pawTap;
const P_TILT = OVERLAY_POSES.tilt;

function fakeAnimator() {
  const played: string[] = [];
  const animator: CharacterAnimator & { played: string[] } = {
    played,
    params: { seated: false, sitDrop: 0, walkPhase: 0 },
    layers: {
      lookAround: 0,
      nod: 0,
      carry: 0,
      gaze: { yaw: 0, pitch: 0, weight: 0 },
      seat: { weight: 0, legYaw: 0 },
    },
    elapsed: 0,
    play: (id) => {
      if (played[played.length - 1] !== id) played.push(id);
    },
    update: () => undefined,
    setClipResolver: () => undefined,
  };
  return animator;
}

function fakeRig(species: 'pug' | 'cat', clips: string[] = ['Idle', 'Walk', 'Run']) {
  const animator = fakeAnimator();
  const rig: AnimalMiniRig = {
    root: new Group(),
    height: 0.8,
    species,
    clips: new Map(clips.map((name) => [name, {} as never])),
    update: () => undefined,
    dispose: () => undefined,
    createAnimator: () => animator,
    carryPoint: (_style, out) => out.set(0, 0.5, 0.4),
  };
  return { rig, animator };
}

const agent = { id: 'a1', name: 'Biscuit', color: '#d9a877' };
const STAND = 1.25;

function mini(species: 'pug' | 'cat' = 'pug', clips?: string[]) {
  const { rig, animator } = fakeRig(species, clips);
  return { mini: new AnimalMini(agent, rig, STAND, species), animator, rig };
}

describe('AnimalMini (the desk-buddy mini of the pug and the cat)', () => {
  it('stands as tall as the people minis report, with the animal a fraction of that', () => {
    const { mini: m, rig } = mini('pug');
    expect(m.height).toBe(STAND);
    expect(rig.root.scale.x * rig.height).toBeCloseTo(STAND * ANIMAL_MINI_SCALE.pug);
    const cat = mini('cat');
    expect(cat.rig.root.scale.x * cat.rig.height).toBeCloseTo(STAND * ANIMAL_MINI_SCALE.cat);
    expect(m.object3d.children).toContain(rig.root);
  });

  it('starts on the standing pose (not the Idle clips of the files: a mid-trot and a crouch) and never in an unposed T-pose, whatever the pose or gait', () => {
    const { mini: m, animator } = mini();
    expect(animator.played[0]).toBe('proc:animal.stand');
    const refs = new Set<string>();
    for (const id of POSE_IDS) {
      m.setPose({ id, t: 0 });
      m.update(0.05);
      refs.add(animator.played[animator.played.length - 1]!);
    }
    for (const ref of refs)
      expect(ref.startsWith('clip:') || animalProc(ref.slice(5))).toBeTruthy();
  });

  it('every ref it can ask for is a pose in the animal catalog or one of the animals own clips', () => {
    for (const ref of animalMiniRefs()) {
      expect(ref.startsWith('proc:'), ref).toBe(true);
      expect(animalProc(ref.slice(5)), ref).toBeDefined();
    }
  });

  it('maps every pose and every gesture of the buddy vocabulary to something', () => {
    for (const id of Object.keys(GESTURES)) expect(GESTURE_REFS[id as GestureId], id).toBeDefined();
    // poses left out stand and breathe (the standing pose): only the ones that look wrong standing
    // are listed
    for (const id of ['sit_kick', 'sit_type', 'think', 'slump', 'press', 'carry', 'cheer'] as const)
      expect(POSE_REFS[id], id).toBeDefined();
  });

  it('walks and runs on its own clips, and runs on the walk clip when it has no run', () => {
    const { mini: m, animator } = mini('pug');
    m.setMotion({ gait: 'walk', speed: 1.2, facing: 1 });
    m.update(0.1);
    expect(animator.played.at(-1)).toBe('clip:Walk');
    // an animal faces more side-on than a person does (so its legs show), never past a profile
    expect(m.object3d.rotation.y).toBeCloseTo(ANIMAL_YAW_GAIN);
    m.setMotion({ gait: 'walk', speed: 1.2, facing: 1.15 });
    m.update(0.1);
    expect(m.object3d.rotation.y).toBeCloseTo(Math.min(ANIMAL_MAX_YAW, 1.15 * ANIMAL_YAW_GAIN));
    m.setMotion({ gait: 'walk', speed: 1.2, facing: 1 });
    m.update(0.1);
    m.setMotion({ gait: 'run', speed: 3, facing: 1 });
    m.update(0.1);
    expect(animator.played.at(-1)).toBe('clip:Run');

    const cat = mini('cat', ['Idle', 'Walk']);
    cat.mini.setMotion({ gait: 'run', speed: 3, facing: 0 });
    cat.mini.update(0.1);
    expect(cat.animator.played.at(-1)).toBe('clip:Walk');
  });

  it('the stride follows the distance walked, in the animals own units', () => {
    const { mini: m, animator } = mini('pug');
    m.setMotion({ gait: 'walk', speed: 2, facing: 0 });
    m.update(0.5);
    const first = animator.params.walkPhase;
    expect(first).toBeGreaterThan(0);
    m.update(0.5);
    expect(animator.params.walkPhase).toBeCloseTo(first * 2, 5);
    m.setMotion({ gait: 'stand', speed: 0, facing: null });
    m.update(0.5);
    expect(animator.params.walkPhase).toBeCloseTo(first * 2, 5);
  });

  it('sits for the sitting poses and stretches the seated way only when it is sitting', () => {
    const { mini: m, animator } = mini('cat');
    m.setPose({ id: 'sit_kick', t: 0 });
    m.update(0.1);
    expect(animator.played.at(-1)).toBe('proc:animal.sit');
    m.playGesture('stretch_yawn');
    m.update(0.1);
    expect(animator.played.at(-1)).toBe('proc:animal.sitStretch');
    m.update(GESTURES.stretch_yawn.dur + 0.1);
    expect(animator.played.at(-1)).toBe('proc:animal.sit');

    m.setPose({ id: 'stand', t: 0 });
    m.playGesture('stretch_yawn');
    m.update(0.1);
    expect(animator.played.at(-1)).toBe('proc:animal.archStretch');
  });

  it('a gesture lasts as long as the vocabulary says, and faster at a higher rate', () => {
    const { mini: m, animator } = mini();
    m.playGesture('wave', 2);
    m.update(0.1);
    // a standing animal answers a wave with its tail, not by rearing up to wave a paw
    expect(animator.played.at(-1)).toBe('proc:overlay.wag');
    m.update(GESTURES.wave.dur / 2); // the rate-2 wave is over
    m.update(0.01);
    expect(animator.played.at(-1)).toBe('proc:animal.stand');
  });

  it('celebrates with a play bow, and the cat loafs where the pug lies down when dozing', () => {
    const pug = mini('pug');
    pug.mini.playGesture('signature');
    pug.mini.update(0.05);
    expect(pug.animator.played.at(-1)).toBe('proc:overlay.bow');
    const cat = mini('cat');
    cat.mini.playGesture('signature');
    cat.mini.update(0.05);
    expect(cat.animator.played.at(-1)).toBe('proc:overlay.bow');

    pug.mini.setPose({ id: 'doze', t: 0 });
    pug.mini.update(5);
    cat.mini.setPose({ id: 'doze', t: 0 });
    cat.mini.update(5);
    expect(pug.animator.played.at(-1)).toBe('proc:animal.slump');
    expect(cat.animator.played.at(-1)).toBe('proc:sig.cat.loaf');
  });

  it('a walking animal keeps its gait: a gesture never takes over the clip mid-stride', () => {
    const { mini: m, animator } = mini('cat');
    m.setMotion({ gait: 'walk', speed: 1, facing: 0.5 });
    m.update(0.1);
    m.playGesture('wave');
    m.update(0.1);
    expect(animator.played.at(-1)).toBe('clip:Walk');
  });

  it('the dog never sits or lies down (its skeleton cannot): it stands, wags, sniffs and droops instead', () => {
    const { rig, animator } = fakeRig('pug');
    const dog = new AnimalMini({ ...agent, characterId: 'dog' }, rig, STAND, 'pug');
    // it is told what its bones are: the cat's
    expect(rig.species).toBe('cat');
    dog.setPose({ id: 'sit_kick', t: 0 });
    dog.update(0.1);
    expect(animator.played.at(-1)).toBe('proc:overlay.wag');
    dog.setPose({ id: 'slump', t: 0 });
    dog.update(0.1);
    expect(animator.played.at(-1)).toBe('proc:overlay.droop');
    dog.setPose({ id: 'sit_type', t: 0 });
    dog.playGesture('stretch_yawn');
    dog.update(0.1);
    expect(animator.played.at(-1)).toBe('proc:animal.archStretch');
    for (const to of Object.values(STAND_IN_FOR_SIT)) {
      expect(to).not.toMatch(/animal\.sit|animal\.type|animal\.read|animal\.slump|loaf/);
      expect(animalProc(to.slice('proc:'.length)), to).toBeDefined();
    }
  });

  it('an animal told to face the owner turns three quarters to the camera (a front view is two thin legs), but only once it stays there, so a turn never snaps', () => {
    const { mini: m } = mini('cat');
    m.setMotion({ gait: 'stand', speed: 0, facing: 0.8 });
    m.update(0.05);
    const side = m.object3d.rotation.y;
    // the buddy turns right through the camera and keeps going: no jump at the crossing
    let prev = side;
    for (const f of [0.5, 0.25, 0.05, -0.1, -0.3, -0.6, -0.9]) {
      m.setMotion({ gait: 'stand', speed: 0, facing: f });
      m.update(0.03);
      expect(Math.abs(m.object3d.rotation.y - prev)).toBeLessThan(0.45);
      prev = m.object3d.rotation.y;
    }
    // and one that stays facing the camera settles at three quarters, on the side it came from
    m.setMotion({ gait: 'stand', speed: 0, facing: 0 });
    for (let i = 0; i < 40; i++) m.update(0.05);
    expect(Math.abs(m.object3d.rotation.y)).toBeGreaterThan(ANIMAL_FRONT_YAW * 0.9);
    expect(Math.abs(m.object3d.rotation.y)).toBeLessThanOrEqual(ANIMAL_FRONT_YAW + 1e-6);
    expect(Math.sign(m.object3d.rotation.y)).toBe(-1);
  });

  it('each of the roster animals walks on a stride of its own in the animator (strideOf), so the buddy needs no fix on top', () => {
    for (const id of ['pug', 'cat', 'dog']) expect(STRIDE_FIX[id], id).toBe(1);
  });

  it('the pug, the cat and the dog walk and run on the trot (their clips stretch legs or skate); an animal with no roster id keeps its own clips', () => {
    for (const id of ['pug', 'cat', 'dog']) {
      expect(GAIT_REFS[id], id).toEqual(TROT_GAITS);
      const { rig, animator } = fakeRig(id === 'cat' ? 'cat' : 'pug');
      const m = new AnimalMini(
        { ...agent, characterId: id },
        rig,
        STAND,
        id === 'cat' ? 'cat' : 'pug',
      );
      m.setMotion({ gait: 'walk', speed: 1.2, facing: 1 });
      m.update(0.1);
      expect(animator.played.at(-1), id).toBe('proc:animal.trot');
      const walkPhase = animator.params.walkPhase;
      // a run decodes the phase at 6 per unit walked (a walk at 8): the same distance gives 6/8 of
      // the phase
      const runner = fakeRig(id === 'cat' ? 'cat' : 'pug');
      const r = new AnimalMini(
        { ...agent, characterId: id },
        runner.rig,
        STAND,
        id === 'cat' ? 'cat' : 'pug',
      );
      r.setMotion({ gait: 'run', speed: 1.2, facing: 1 });
      r.update(0.1);
      expect(runner.animator.played.at(-1), id).toBe('proc:animal.trotRun');
      expect(runner.animator.params.walkPhase).toBeCloseTo((walkPhase / 8) * 6, 5);
      expect(animalProc('animal.trot'), id).toBeDefined();
      expect(animalProc('animal.trotRun'), id).toBeDefined();
    }
    const { mini: custom, animator } = mini('pug');
    custom.setMotion({ gait: 'walk', speed: 1.2, facing: 1 });
    custom.update(0.1);
    expect(animator.played.at(-1)).toBe('clip:Walk');
  });

  it('held by the collar it hangs limp on four legs instead of reaching up like a person', () => {
    const { mini: m, animator } = mini('pug');
    m.setHeld(true);
    m.update(0.1);
    expect(animator.played.at(-1)).toBe('proc:overlay.held');
    m.setHeld(false);
    m.update(0.1);
    expect(animator.played.at(-1)).toBe('proc:animal.stand');
  });

  it('an animal that needs the owner stands alert and wags, with the flag in its mouth', () => {
    const { mini: m, animator } = mini('pug');
    m.setPose({ id: 'stand', t: 0, upper: 'flag' });
    m.update(0.1);
    expect(animator.played.at(-1)).toBe('proc:overlay.alert');
  });

  it('carries a folder in its mouth: the hand anchors follow the rigs mouth, not a hand it does not have', () => {
    const { mini: m } = mini();
    m.setCarrying(true);
    m.update(0.05);
    const out = new Vector3();
    m.attachPoint('hands')!.getWorldPosition(out);
    expect(out.y).toBeCloseTo(0.5);
    expect(out.z).toBeCloseTo(0.4);
    for (const slot of ['handR', 'handL', 'head', 'lap', 'back', 'feet'] as const)
      expect(m.attachPoint(slot), slot).not.toBeNull();
  });

  it('nods through the shared nod layer and redraws every frame it animates', () => {
    const { mini: m, animator } = mini();
    m.nod();
    m.update(0.1);
    expect(animator.layers.nod).toBeGreaterThan(0);
    const before = m.fingerprint;
    m.update(0.1);
    expect(m.fingerprint).not.toBe(before);
    m.update(2);
    expect(animator.layers.nod).toBe(0);
  });

  it('reduced motion turns the idle look-around off, and a look target turns the gaze on', () => {
    const { mini: m, animator } = mini();
    m.setMotion({ gait: 'stand', speed: 0, facing: null, reduced: true });
    m.update(0.1);
    expect(animator.layers.lookAround).toBe(0);
    m.setMotion({ gait: 'stand', speed: 0, facing: null, look: { yaw: 0.4, pitch: 0.1 } });
    m.update(0.1);
    expect(animator.layers.gaze.weight).toBeGreaterThan(0);
    expect(animator.layers.gaze.yaw).toBeCloseTo(0.4);
  });
});

describe('the animal forms of the event reactions (a sigh-flop, a head tilt, a happy wag, a paw tap)', () => {
  const FORM_OF_GESTURE: Readonly<Record<string, string>> = {
    facepalm: P_SIGH, // a sigh-flop (a failing test)
    shake_head: P_TILT,
    fist_pump: P_CHEER, // a happy wag
    foot_tap: P_PAW_TAP, // a paw tap while it waits
    watch_check: P_TILT,
    phew: P_SIGH, // a sigh-flop (a long turn is over)
    stretch_yawn: 'proc:animal.archStretch',
    hi5_reach: 'proc:overlay.pawLift', // a lifted paw is the animal's high-five
  };

  it('every reaction gesture has a standing form that keeps all four paws down and a seated form for a buddy that sits', () => {
    for (const [gesture, standing] of Object.entries(FORM_OF_GESTURE)) {
      const entry = GESTURE_REFS[gesture as GestureId];
      expect(Array.isArray(entry), gesture).toBe(true);
      expect((entry as readonly string[])[0], gesture).toBe(standing);
      expect(animalProc(standing.slice('proc:'.length)), standing).toBeDefined();
      const seated = (entry as readonly string[])[1]!;
      expect(animalProc(seated.slice('proc:'.length)), seated).toBeDefined();
    }
  });

  it('the new poses are smooth one-shots that start and end at the standing pose (nothing snaps in or out)', () => {
    for (const ref of [P_SIGH, P_CHEER, P_PAW_TAP]) {
      const clip = animalProc(ref.slice('proc:'.length))!;
      expect(clip.oneShot, ref).toBe(true);
      expect(clip.standingOnly, ref).toBe(true);
      expect(clip.duration, ref).toBeLessThanOrEqual(3.5);
      for (const t of [0, clip.duration]) {
        let moved = 0;
        const api = {
          species: 'pug' as const,
          params: { seated: false, sitDrop: 0, walkPhase: 0 },
          root: { x: 0, y: 0, z: 0, pitch: 0, roll: 0 },
          clock: t,
          stride: { walk: 1, run: 1 },
          rump: { y: 0.2, z: -0.25 },
          core: { y: 0.1, z: 0 },
          has: () => true,
          rot: (bone: string, pitch: number, yaw = 0, roll = 0) => {
            // the bones that wag (tail, rump) are allowed to be moving; the body and legs must be
            // at rest
            if (/tail|head|neck/.test(bone)) return;
            moved = Math.max(moved, Math.abs(pitch), Math.abs(yaw), Math.abs(roll));
          },
          move: () => undefined,
        };
        clip.fn(api as never, t);
        expect(moved, `${ref} @${t}`).toBeLessThan(0.02);
        expect(Math.abs(api.root.y), `${ref} root @${t}`).toBeLessThan(0.02);
      }
    }
  });

  it('plays the animal form on a standing animal, never on a walking one, and the dog stands in for the sigh-flop', () => {
    const { mini: m, animator } = mini('cat');
    m.playGesture('facepalm');
    m.update(0.1);
    expect(animator.played.at(-1)).toBe(P_SIGH);
    const walker = mini('pug');
    walker.mini.setMotion({ gait: 'walk', speed: 1, facing: 1 });
    walker.mini.playGesture('fist_pump');
    walker.mini.update(0.1);
    expect(walker.animator.played.at(-1)).toBe('clip:Walk'); // its gait, not the gesture
    const { rig, animator: dogAnimator } = fakeRig('pug');
    const dog = new AnimalMini({ ...agent, characterId: 'dog' }, rig, STAND, 'pug');
    dog.playGesture('phew');
    dog.update(0.1);
    expect(dogAnimator.played.at(-1)).toBe('proc:overlay.droop');
  });

  it('a seated animal answers with its seated forms', () => {
    const { mini: m, animator } = mini('pug');
    m.setPose({ id: 'sit_type', t: 0 });
    m.playGesture('facepalm');
    m.update(0.1);
    expect(animator.played.at(-1)).toBe('proc:animal.shrug');
    m.playGesture('fist_pump');
    m.update(0.1);
    expect(animator.played.at(-1)).toBe('proc:animal.sitCheer');
  });
});
