import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  AnimationClip,
  Bone,
  Group,
  Object3D,
  Quaternion,
  QuaternionKeyframeTrack,
  Vector3,
  VectorKeyframeTrack,
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { describe, expect, it } from 'vitest';
import { PlaceholderRig } from './PlaceholderRig';
import { POSE_BONES, Pose } from './pose';
import {
  MIXAMO_MAP,
  POSE_PARENT,
  UAL_MAP,
  bakeClip,
  buildSourceRig,
  detectRigMap,
  measureTargetRig,
  plainName,
  sampleBaked,
} from './retarget';

describe('bone maps', () => {
  it('cover every posed VRM bone exactly once', () => {
    for (const map of [UAL_MAP, MIXAMO_MAP]) {
      const mapped = Object.values(map.bones).sort();
      expect(mapped).toEqual([...POSE_BONES].sort());
    }
  });

  it('knows each posed bone has a posed parent chain up to the hips', () => {
    for (const bone of POSE_BONES) {
      let b: (typeof POSE_BONES)[number] | null = bone;
      let steps = 0;
      while (b && steps++ < 10) b = POSE_PARENT[b];
      expect(b, bone).toBeNull();
    }
  });

  it('recognises each rig from its bone names (Mixamo colons are stripped like three.js does)', () => {
    expect(detectRigMap(Object.keys(UAL_MAP.bones))).toBe(UAL_MAP);
    expect(detectRigMap(Object.keys(MIXAMO_MAP.bones))).toBe(MIXAMO_MAP);
    expect(detectRigMap(['mixamorig:Hips', ...Object.keys(MIXAMO_MAP.bones)])).toBe(MIXAMO_MAP);
    expect(detectRigMap(['a', 'b'])).toBeNull();
    expect(plainName('mixamorig:Left Arm')).toBe('mixamorigLeftArm');
  });
});

function bone(name: string, parent: Object3D, x: number, y: number, z: number): Bone {
  const b = new Bone();
  b.name = name;
  b.position.set(x, y, z);
  parent.add(b);
  return b;
}

// A UE-mannequin-like skeleton (1.0 m hips, arms 45 degrees down: an A-pose), all bones
// axis-aligned locals
function sourceSkeleton(): Group {
  const scene = new Group();
  const root = bone('root', scene, 0, 0, 0);
  const pelvis = bone('pelvis', root, 0, 1, 0);
  const s1 = bone('spine_01', pelvis, 0, 0.1, 0);
  const s2 = bone('spine_02', s1, 0, 0.15, 0);
  const s3 = bone('spine_03', s2, 0, 0.15, 0);
  const neck = bone('neck_01', s3, 0, 0.15, 0);
  bone('Head', neck, 0, 0.1, 0);
  for (const [side, s] of [
    ['l', 1],
    ['r', -1],
  ] as const) {
    // A-pose arm: each segment points 45 degrees down and outward (unit steps of 0.3).
    const step = 0.3 * Math.SQRT1_2;
    const clavicle = bone(`clavicle_${side}`, s3, s * 0.05, 0.1, 0);
    const upper = bone(`upperarm_${side}`, clavicle, s * 0.1, 0, 0);
    const lower = bone(`lowerarm_${side}`, upper, s * step, -step, 0);
    const hand = bone(`hand_${side}`, lower, s * step, -step, 0);
    for (const f of ['index', 'middle', 'ring', 'pinky'])
      bone(`${f}_01_${side}`, hand, s * 0.04, -0.04, 0);
    bone(`thumb_02_${side}`, hand, s * 0.03, -0.02, 0.03);
    const thigh = bone(`thigh_${side}`, pelvis, s * 0.09, -0.05, 0);
    const calf = bone(`calf_${side}`, thigh, 0, -0.45, 0);
    const foot = bone(`foot_${side}`, calf, 0, -0.45, 0);
    bone(`ball_${side}`, foot, 0, -0.05, 0.12);
  }
  return scene;
}

describe('retargeting an A-pose source onto a T-pose VRM-style skeleton', () => {
  const source = buildSourceRig(sourceSkeleton())!;
  const placeholder = new PlaceholderRig({ accent: '#ffffff' });
  const target = measureTargetRig((name) => placeholder.getBone(name as never), placeholder.scale, {
    stopAt: placeholder.boneRoot,
  });
  const restClip = new AnimationClip('rest', 1, []);

  it('builds a source rig and measures the target from local positions', () => {
    expect(source).not.toBeNull();
    expect(source.map).toBe(UAL_MAP);
    expect(target.pos.hips.y).toBeCloseTo(0.5, 5);
    expect(target.pos.leftUpperArm.x).toBeGreaterThan(0.1);
    expect(target.pos.rightUpperArm.x).toBeLessThan(-0.1);
  });

  it('bakes the rest pose as the source arm direction, not as a T-pose', () => {
    const baked = bakeClip(restClip, source, target, true);
    expect(baked.frames).toBe(30);
    const pose = new Pose();
    sampleBaked(baked, 0, pose);
    // The left upper arm points along +X in the VRM T-pose; the A-pose source points down and out
    const q = pose.get('leftUpperArm');
    const dir = new Vector3(1, 0, 0).applyQuaternion(q);
    expect(dir.x).toBeCloseTo(Math.SQRT1_2, 2);
    expect(dir.y).toBeCloseTo(-Math.SQRT1_2, 2);
    // Mirror image on the other side
    const dirR = new Vector3(-1, 0, 0).applyQuaternion(pose.get('rightUpperArm'));
    expect(dirR.x).toBeCloseTo(-Math.SQRT1_2, 2);
    expect(dirR.y).toBeCloseTo(-Math.SQRT1_2, 2);
    // Upright bones stay (nearly) at identity
    expect(pose.get('spine').angleTo(new Quaternion())).toBeLessThan(0.05);
    expect(pose.get('head').angleTo(new Quaternion())).toBeLessThan(0.05);
    // No hips movement at rest.
    expect(pose.hips.length()).toBeLessThan(1e-4);
  });

  it('transfers a rotation of a source bone to the same world-space motion', () => {
    // Bend the left forearm 90 degrees about the world Z axis (a forward/back swing in the arm
    // plane).
    const lower = source.restQuat.get('lowerarm_l')!;
    const bent = lower
      .clone()
      .multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), Math.PI / 2));
    const track = new QuaternionKeyframeTrack(
      'lowerarm_l.quaternion',
      [0, 1],
      [lower.x, lower.y, lower.z, lower.w, bent.x, bent.y, bent.z, bent.w],
    );
    const clip = new AnimationClip('bend', 1, [track]);
    const baked = bakeClip(clip, source, target, false);
    const a = new Pose();
    const b = new Pose();
    sampleBaked(baked, 0, a);
    sampleBaked(baked, 1, b);
    // The forearm's local rotation changed by about 90 degrees; every other bone did not move
    expect(a.get('leftLowerArm').angleTo(b.get('leftLowerArm'))).toBeCloseTo(Math.PI / 2, 1);
    expect(a.get('leftUpperArm').angleTo(b.get('leftUpperArm'))).toBeLessThan(0.01);
    expect(a.get('rightLowerArm').angleTo(b.get('rightLowerArm'))).toBeLessThan(0.01);
  });

  it('scales the hips offset to the target leg length', () => {
    // The source pelvis rises 0.2 m (it stands 1.0 m up); the target's hips stand 0.5 up: half the
    // rise
    const rest = source.restPos.get('pelvis')!;
    const track = new VectorKeyframeTrack(
      'pelvis.position',
      [0, 1],
      [rest.x, rest.y, rest.z, rest.x, rest.y + 0.2, rest.z],
    );
    const baked = bakeClip(new AnimationClip('rise', 1, [track]), source, target, false);
    const pose = new Pose();
    sampleBaked(baked, 1, pose);
    expect(pose.hips.y).toBeCloseTo(0.2 * (0.5 / 1.0) * target.scale, 3);
  });

  it('keeps loops seamless by not storing the duplicated last frame', () => {
    const baked = bakeClip(restClip, source, target, true);
    expect(baked.frames).toBe(30);
    const pose = new Pose();
    sampleBaked(baked, 0.99, pose);
    for (const q of pose.q) expect(q.length()).toBeCloseTo(1, 4);
  });

  it('writes unit quaternions for every bone', () => {
    const baked = bakeClip(restClip, source, target, false);
    for (let i = 0; i < baked.frames * POSE_BONES.length; i++) {
      const l = Math.hypot(
        baked.q[i * 4]!,
        baked.q[i * 4 + 1]!,
        baked.q[i * 4 + 2]!,
        baked.q[i * 4 + 3]!,
      );
      expect(l).toBeCloseTo(1, 4);
    }
  });
});

const animDir = resolve(import.meta.dirname, '../../../../assets/animations');

async function loadGlb(name: string) {
  const buf = readFileSync(join(animDir, name));
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer;
  return new GLTFLoader().parseAsync(ab, '');
}

describe('the Quaternius Universal Animation Library files', () => {
  it('have a skeleton we recognise, and bake onto a VRM-style rig', async () => {
    for (const file of ['ual1.glb', 'ual2.glb']) {
      const gltf = await loadGlb(file);
      const rig = buildSourceRig(gltf.scene);
      expect(rig, file).not.toBeNull();
      expect(rig!.map).toBe(UAL_MAP);
      expect(gltf.animations.length).toBeGreaterThan(30);
      const idle = gltf.animations.find((c) => c.name.endsWith('Idle_Loop'))!;
      const placeholder = new PlaceholderRig({ accent: '#ffffff' });
      const target = measureTargetRig((n) => placeholder.getBone(n as never), placeholder.scale, {
        stopAt: placeholder.boneRoot,
      });
      const baked = bakeClip(idle, rig!, target, true);
      expect(baked.frames).toBeGreaterThan(20);
      expect(Number.isFinite(baked.q[0]! + baked.hips[1]!)).toBe(true);
    }
  });
});
