import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { procClip } from '../character/catalogAll';
import type { ClipParams } from '../character/clips';
import { POSE_BONES, Pose } from '../character/pose';
import { animalProc, type AnimalPoseApi } from '../character/animal/animalCatalog';
import type { RootPose } from '../character/animal/AnimalRig';
import {
  GAG_ANIMAL,
  GAG_PEN_SPIN_REF,
  GAG_PEN_TAP_REF,
  GAG_SIP_REF,
  GAG_SPIN_REF,
} from './gagRefs';
import './gagClips';
import { GAG_CLIP_SECONDS, WOBBLE_END, WOBBLE_START, mugWobble } from './gagClips';
import { clamp01, HopPath, hopPoint, spinYaw, TAU } from './gagMath';

const seated: ClipParams = { seated: true, sitDrop: 0.21, walkPhase: 0 };

describe("the people's gag clips", () => {
  const refs = [GAG_SPIN_REF, GAG_PEN_TAP_REF, GAG_PEN_SPIN_REF, GAG_SIP_REF];

  it.each(refs)('%s is registered, seated-only and finite along its whole length', (ref) => {
    const id = ref.slice('proc:'.length);
    const clip = procClip(id);
    expect(clip, id).toBeDefined();
    expect(clip!.seatedOnly).toBe(true);
    expect(clip!.oneShot).toBe(true);
    const pose = new Pose();
    for (let t = 0; t <= clip!.duration + 0.5; t += 0.05) {
      pose.reset();
      clip!.fn(pose, t, seated);
      for (const bone of POSE_BONES) {
        const q = pose.get(bone);
        expect(Number.isFinite(q.x + q.y + q.z + q.w), `${id} ${bone} t=${t}`).toBe(true);
        expect(Math.abs(q.length() - 1), `${id} ${bone}`).toBeLessThan(1e-3);
      }
      expect(Number.isFinite(pose.hips.y)).toBe(true);
      expect(pose.mouth).toBeGreaterThanOrEqual(0);
      expect(pose.mouth).toBeLessThanOrEqual(1);
    }
  });

  it('the clips run as long as the director holds them', () => {
    expect(procClip('gag.chairSpin')!.duration).toBeCloseTo(GAG_CLIP_SECONDS.chairSpin, 6);
    expect(procClip('gag.penTap')!.duration).toBeCloseTo(GAG_CLIP_SECONDS.penTap, 6);
    expect(procClip('gag.penSpin')!.duration).toBeCloseTo(GAG_CLIP_SECONDS.penSpin, 6);
    expect(procClip('gag.coffeeWobble')!.duration).toBeCloseTo(GAG_CLIP_SECONDS.coffeeWobble, 6);
  });

  it("the near-miss clip keeps the idle sip's right arm (so the held mug follows the same hand)", () => {
    const sip = procClip('idle.sip')!;
    const wobble = procClip('gag.coffeeWobble')!;
    for (const t of [0.3, 1.0, 1.6, 2.0]) {
      const a = new Pose();
      const b = new Pose();
      sip.fn(a, t, seated);
      wobble.fn(b, t, seated);
      const qa = a.get('rightUpperArm');
      const qb = b.get('rightUpperArm');
      expect(Math.abs(qa.dot(qb)), `t=${t}`).toBeGreaterThan(0.999);
      expect(b.hands.right.curl).toBeCloseTo(a.hands.right.curl, 6);
    }
  });

  it('the other hand comes up to steady the cup while it wobbles', () => {
    const idle = new Pose();
    const steady = new Pose();
    const clip = procClip('gag.coffeeWobble')!;
    clip.fn(idle, 0.2, seated);
    clip.fn(steady, WOBBLE_START + 0.6, seated);
    expect(Math.abs(idle.get('leftUpperArm').dot(steady.get('leftUpperArm')))).toBeLessThan(0.99);
  });

  it("no character's own animation list contains a gag clip (only a gag plays them)", () => {
    const root = resolve(import.meta.dirname, '../../../../assets/characters');
    for (const id of readdirSync(root)) {
      const text = readFileSync(join(root, id, `${id}.char.json`), 'utf8');
      expect(text, id).not.toContain('gag.');
    }
  });
});

describe('mugWobble', () => {
  it('is still before it starts and after it ends, and never swings wildly', () => {
    expect(mugWobble(0)).toEqual({ x: 0, z: 0 });
    expect(mugWobble(WOBBLE_START - 0.01)).toEqual({ x: 0, z: 0 });
    expect(mugWobble(WOBBLE_END + 1)).toEqual({ x: 0, z: 0 });
    let peak = 0;
    for (let t = WOBBLE_START; t <= WOBBLE_END + 0.3; t += 1 / 120) {
      const w = mugWobble(t);
      peak = Math.max(peak, Math.abs(w.x), Math.abs(w.z));
    }
    // a rock of at most about twenty degrees: never a tip over
    expect(peak).toBeGreaterThan(0.15);
    expect(peak).toBeLessThan(0.4);
    // it dies away
    const early = Math.hypot(mugWobble(WOBBLE_START + 0.15).x, mugWobble(WOBBLE_START + 0.15).z);
    const late = Math.hypot(mugWobble(WOBBLE_START + 0.95).x, mugWobble(WOBBLE_START + 0.95).z);
    expect(late).toBeLessThan(early);
  });
});

function stubApi(species: 'pug' | 'cat'): AnimalPoseApi & { written: number[] } {
  const written: number[] = [];
  const rootPose: RootPose = { x: 0, y: 0, z: 0, pitch: 0, roll: 0 };
  return {
    species,
    params: { seated: false, sitDrop: 0, walkPhase: 6 },
    stride: { walk: 0.6, run: 1 },
    root: rootPose,
    clock: 3.3,
    rump: { y: 0.4, z: -0.3 },
    core: { y: 0.45, z: 0 },
    written,
    has: () => true,
    rot: (_bone, pitch, yaw = 0, roll = 0) => void written.push(pitch, yaw, roll),
    move: (_bone, x, y, z) => void written.push(x, y, z),
  };
}

describe("the animals' gag poses", () => {
  const refs = Object.values(GAG_ANIMAL);

  it.each(refs)('%s is registered and finite along its whole length for both animals', (ref) => {
    const id = ref.slice('proc:'.length);
    const clip = animalProc(id);
    expect(clip, id).toBeDefined();
    for (const species of ['pug', 'cat'] as const) {
      const api = stubApi(species);
      for (let t = 0; t <= clip!.duration + 1; t += 0.05) {
        clip!.fn(api, t);
        for (const v of Object.values(api.root)) expect(Number.isFinite(v)).toBe(true);
      }
      expect(api.written.every(Number.isFinite), `${species} ${id}`).toBe(true);
      expect(Math.max(...api.written.map(Math.abs), 0), `${species} ${id}`).toBeLessThan(5);
    }
  });
});

describe('gagMath', () => {
  it('a hop starts and ends exactly on its points and rises by its height in the middle', () => {
    const from = { x: 0, y: 0, z: 0 };
    const to = { x: 1, y: 0.4, z: -2 };
    const out = { x: 0, y: 0, z: 0 };
    expect(hopPoint(from, to, 0, 0.3, out)).toEqual(from);
    expect(hopPoint(from, to, 1, 0.3, out)).toEqual(to);
    hopPoint(from, to, 0.5, 0.3, out);
    expect(out.y).toBeCloseTo(0.2 + 0.3, 6);
    expect(out.x).toBeCloseTo(0.5, 6);
    expect(out.z).toBeCloseTo(-1, 6);
  });

  it('a path of hops stands, hops, lands and reports when it is moving', () => {
    const path = new HopPath();
    path.reset({ x: 1, y: 0, z: 1 });
    expect(path.moving).toBe(false);
    path.start({ x: 2, y: 0.5, z: 1 }, 0.5, 0.2);
    expect(path.moving).toBe(true);
    for (let i = 0; i < 40; i++) path.step(1 / 60);
    expect(path.moving).toBe(false);
    expect(path.pos).toEqual({ x: 2, y: 0.5, z: 1 });
  });

  it('a spin is one eased turn: zero at the start, a full turn at the end, never backwards', () => {
    expect(spinYaw(0)).toBe(0);
    expect(spinYaw(1)).toBeCloseTo(TAU, 9);
    expect(spinYaw(1, 2)).toBeCloseTo(2 * TAU, 9);
    let last = 0;
    for (let x = 0; x <= 1; x += 0.01) {
      expect(spinYaw(x)).toBeGreaterThanOrEqual(last - 1e-9);
      last = spinYaw(x);
    }
    expect(clamp01(-1)).toBe(0);
    expect(clamp01(2)).toBe(1);
  });
});
