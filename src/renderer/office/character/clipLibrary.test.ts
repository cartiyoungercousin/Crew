import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Vector3 } from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { describe, expect, it } from 'vitest';
import { ClipLibrary, LOCOMOTION_STRIDE, isLoopClip, loopDwell } from './clipLibrary';
import { PlaceholderRig } from './PlaceholderRig';
import { Pose } from './pose';
import { measureRig } from './rigMetrics';
import { AnimationPlayer } from './animationPlayer';

const animDir = resolve(import.meta.dirname, '../../../../assets/animations');

async function load(id: string): Promise<GLTF | null> {
  const file = id.split('/').pop() + '.glb';
  const buf = readFileSync(join(animDir, file));
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer;
  return new GLTFLoader().parseAsync(ab, '');
}

const library = new ClipLibrary({ loadGltf: load });

describe('loop helpers', () => {
  it('knows loops by name, and lets a loop run whole cycles for at least five seconds', () => {
    expect(isLoopClip('Idle_Loop')).toBe(true);
    expect(isLoopClip('Yes')).toBe(false);
    expect(loopDwell(2.5)).toBe(5);
    expect(loopDwell(1.33)).toBeCloseTo(1.33 * 4, 5);
    expect(loopDwell(8)).toBe(8);
  });
});

describe('ClipLibrary (the real Quaternius files)', () => {
  it('loads both libraries and drops the T-pose reference clip', async () => {
    await library.load();
    expect(library.size).toBe(84);
    expect(library.has('Idle_Loop')).toBe(true);
    expect(library.has('Idle_FoldArms_Loop')).toBe(true);
    expect(library.has('A_TPose')).toBe(false);
  });

  it('says which clips need a chair and which are for standing', async () => {
    await library.load();
    expect(library.info('Sitting_Idle_Loop')).toMatchObject({
      seatedOnly: true,
      standingOnly: false,
      oneShot: false,
    });
    expect(library.info('Idle_Loop')).toMatchObject({ seatedOnly: false, standingOnly: true });
    expect(library.info('Yes')?.oneShot).toBe(true);
    expect(library.info('Nope')).toBeNull();
  });

  it('never throws for a library that is not there', async () => {
    const none = new ClipLibrary({ loadGltf: async () => null });
    await none.load();
    expect(none.size).toBe(0);
    expect(none.info('Idle_Loop')).toBeNull();
  });

  it('bakes a clip for a rig on first use and plays it through the AnimationPlayer', async () => {
    await library.load();
    const rig = new PlaceholderRig({ accent: '#ffffff' });
    const clips = library.forRig(rig);
    const player = new AnimationPlayer(rig, () => 0.5);
    player.setClipResolver((name) => clips.clip(name));
    expect(player.hasClip('clip:Idle_Loop')).toBe(true);
    expect(player.hasClip('clip:Nope')).toBe(false);
    player.params.sitDrop = measureRig(rig).sitDrop;
    player.play('clip:Idle_Loop');
    for (let i = 0; i < 40; i++) player.update(0.016);
    // The left arm hangs by the side (an idle pose), not out in a T.
    const arm = rig.getBone('leftUpperArm')!;
    const dir = new Vector3(1, 0, 0).applyQuaternion(arm.quaternion);
    expect(dir.y).toBeLessThan(-0.3);
  });

  it('puts a seated clip at the height of this rig’s chair', async () => {
    await library.load();
    const rig = new PlaceholderRig({ accent: '#ffffff' });
    const sitDrop = measureRig(rig).sitDrop;
    const clip = library.forRig(rig).clip('Sitting_Idle_Loop')!;
    const pose = new Pose();
    clip(pose, 0.4, { seated: true, sitDrop, walkPhase: 0 });
    expect(pose.hips.y).toBeCloseTo(-sitDrop, 1);
    expect(Math.abs(pose.hips.x)).toBeLessThan(0.05);
  });

  it('drives walking and running from the distance walked, not from time', async () => {
    await library.load();
    const rig = new PlaceholderRig({ accent: '#ffffff' });
    const walk = library.forRig(rig).clip('Walk_Loop')!;
    const a = new Pose();
    const b = new Pose();
    const c = new Pose();
    const { stride, phasePerUnit } = LOCOMOTION_STRIDE.Walk_Loop!;
    // The same distance walked gives the same pose whatever the clip time is
    walk(a, 0, { seated: false, sitDrop: 0, walkPhase: 2.2 });
    walk(b, 9.7, { seated: false, sitDrop: 0, walkPhase: 2.2 });
    expect(a.get('leftUpperLeg').angleTo(b.get('leftUpperLeg'))).toBeLessThan(0.005); // acos near 1 is only good to ~1e-3
    // A whole stride later it is back where it was
    walk(c, 0, { seated: false, sitDrop: 0, walkPhase: 2.2 + phasePerUnit * stride });
    expect(a.get('leftUpperLeg').angleTo(c.get('leftUpperLeg'))).toBeLessThan(0.02);
    // Halfway through a stride the legs have swapped.
    walk(c, 0, { seated: false, sitDrop: 0, walkPhase: 2.2 + (phasePerUnit * stride) / 2 });
    expect(a.get('leftUpperLeg').angleTo(c.get('leftUpperLeg'))).toBeGreaterThan(0.2);
  });

  it('reads hand shapes from the clip fingers', async () => {
    await library.load();
    const rig = new PlaceholderRig({ accent: '#ffffff' });
    const pose = new Pose();
    library.forRig(rig).clip('Idle_FoldArms_Loop')!(pose, 0.5, {
      seated: false,
      sitDrop: 0,
      walkPhase: 0,
    });
    expect(pose.hands.left.curl).toBeGreaterThan(0);
    expect(pose.hands.left.curl).toBeLessThanOrEqual(1);
  });
});
