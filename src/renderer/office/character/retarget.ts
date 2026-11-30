import { Quaternion, Vector3, type AnimationClip, type KeyframeTrack, type Object3D } from 'three';
import { POSE_BONES, type Pose, type PoseBone } from './pose';

export const BAKE_FPS = 30;

export const UAL_BONES: Readonly<Record<string, PoseBone>> = {
  pelvis: 'hips',
  spine_01: 'spine',
  spine_02: 'chest',
  neck_01: 'neck',
  Head: 'head',
  upperarm_l: 'leftUpperArm',
  lowerarm_l: 'leftLowerArm',
  hand_l: 'leftHand',
  upperarm_r: 'rightUpperArm',
  lowerarm_r: 'rightLowerArm',
  hand_r: 'rightHand',
  thigh_l: 'leftUpperLeg',
  calf_l: 'leftLowerLeg',
  foot_l: 'leftFoot',
  thigh_r: 'rightUpperLeg',
  calf_r: 'rightLowerLeg',
  foot_r: 'rightFoot',
};

export const MIXAMO_BONES: Readonly<Record<string, PoseBone>> = {
  mixamorigHips: 'hips',
  mixamorigSpine: 'spine',
  mixamorigSpine1: 'chest',
  mixamorigNeck: 'neck',
  mixamorigHead: 'head',
  mixamorigLeftArm: 'leftUpperArm',
  mixamorigLeftForeArm: 'leftLowerArm',
  mixamorigLeftHand: 'leftHand',
  mixamorigRightArm: 'rightUpperArm',
  mixamorigRightForeArm: 'rightLowerArm',
  mixamorigRightHand: 'rightHand',
  mixamorigLeftUpLeg: 'leftUpperLeg',
  mixamorigLeftLeg: 'leftLowerLeg',
  mixamorigLeftFoot: 'leftFoot',
  mixamorigRightUpLeg: 'rightUpperLeg',
  mixamorigRightLeg: 'rightLowerLeg',
  mixamorigRightFoot: 'rightFoot',
};

export function plainName(name: string): string {
  return name.replace(/[:\s]/g, '');
}

export interface FingerNames {
  fingers: readonly string[];
  thumb: string;
}
export interface RigMap {
  bones: Readonly<Record<string, PoseBone>>;
  endpoints: Readonly<Partial<Record<PoseBone, string>>>;
  left: FingerNames;
  right: FingerNames;
}

export const UAL_MAP: RigMap = {
  bones: UAL_BONES,
  endpoints: {
    leftHand: 'middle_01_l',
    rightHand: 'middle_01_r',
    leftFoot: 'ball_l',
    rightFoot: 'ball_r',
  },
  left: { fingers: ['index_01_l', 'middle_01_l', 'ring_01_l', 'pinky_01_l'], thumb: 'thumb_02_l' },
  right: { fingers: ['index_01_r', 'middle_01_r', 'ring_01_r', 'pinky_01_r'], thumb: 'thumb_02_r' },
};

export const MIXAMO_MAP: RigMap = {
  bones: MIXAMO_BONES,
  endpoints: {
    leftHand: 'mixamorigLeftHandMiddle1',
    rightHand: 'mixamorigRightHandMiddle1',
    leftFoot: 'mixamorigLeftToeBase',
    rightFoot: 'mixamorigRightToeBase',
  },
  left: {
    fingers: [
      'mixamorigLeftHandIndex1',
      'mixamorigLeftHandMiddle1',
      'mixamorigLeftHandRing1',
      'mixamorigLeftHandPinky1',
    ],
    thumb: 'mixamorigLeftHandThumb2',
  },
  right: {
    fingers: [
      'mixamorigRightHandIndex1',
      'mixamorigRightHandMiddle1',
      'mixamorigRightHandRing1',
      'mixamorigRightHandPinky1',
    ],
    thumb: 'mixamorigRightHandThumb2',
  },
};

export function detectRigMap(boneNames: Iterable<string>): RigMap | null {
  const names = new Set([...boneNames].map(plainName));
  const covers = (map: RigMap) => Object.keys(map.bones).every((n) => names.has(n));
  if (covers(UAL_MAP)) return UAL_MAP;
  if (covers(MIXAMO_MAP)) return MIXAMO_MAP;
  return null;
}

export const POSE_PARENT: Readonly<Record<PoseBone, PoseBone | null>> = {
  hips: null,
  spine: 'hips',
  chest: 'spine',
  neck: 'chest',
  head: 'neck',
  leftUpperArm: 'chest',
  leftLowerArm: 'leftUpperArm',
  leftHand: 'leftLowerArm',
  rightUpperArm: 'chest',
  rightLowerArm: 'rightUpperArm',
  rightHand: 'rightLowerArm',
  leftUpperLeg: 'hips',
  leftLowerLeg: 'leftUpperLeg',
  leftFoot: 'leftLowerLeg',
  rightUpperLeg: 'hips',
  rightLowerLeg: 'rightUpperLeg',
  rightFoot: 'rightLowerLeg',
};

const POSE_CHILD: Readonly<Partial<Record<PoseBone, PoseBone>>> = {
  hips: 'spine',
  spine: 'chest',
  chest: 'neck',
  leftUpperArm: 'leftLowerArm',
  leftLowerArm: 'leftHand',
  rightUpperArm: 'rightLowerArm',
  rightLowerArm: 'rightHand',
  leftUpperLeg: 'leftLowerLeg',
  leftLowerLeg: 'leftFoot',
  rightUpperLeg: 'rightLowerLeg',
  rightLowerLeg: 'rightFoot',
};

// Rest geometry of the VRM (or placeholder) rig, in the rig's own units.
export interface TargetRig {
  pos: Readonly<Record<PoseBone, Vector3>>;
  // World position of the finger / toe joint a hand or foot points at (null when the rig has none).
  handEnd: { left: Vector3 | null; right: Vector3 | null };
  footEnd: { left: Vector3 | null; right: Vector3 | null };
  scale: number;
}

export function measureTargetRig(
  getBone: (name: string) => Object3D | null,
  scale: number,
  options: { flipXZ?: boolean; stopAt?: Object3D | null } = {},
): TargetRig {
  const flip = options.flipXZ ? -1 : 1;
  const world = (name: string): Vector3 | null => {
    let bone: Object3D | null = getBone(name);
    if (!bone) return null;
    const out = new Vector3();
    while (bone && bone !== options.stopAt) {
      out.add(bone.position);
      bone = bone.parent;
    }
    // VRM 0.x bones live in a frame facing -Z: mirror X and Z to the +Z-facing frame used here.
    out.x *= flip;
    out.z *= flip;
    return out;
  };
  const pos = {} as Record<PoseBone, Vector3>;
  for (const bone of POSE_BONES) pos[bone] = world(bone) ?? new Vector3();
  return {
    pos,
    handEnd: { left: world('leftMiddleProximal'), right: world('rightMiddleProximal') },
    footEnd: { left: world('leftToes'), right: world('rightToes') },
    scale,
  };
}

export interface SourceRig {
  names: string[];
  parent: Map<string, string | null>;
  restPos: Map<string, Vector3>;
  restQuat: Map<string, Quaternion>;
  worldPos: Map<string, Vector3>;
  worldQuat: Map<string, Quaternion>;
  map: RigMap;
}

/** Read a source skeleton (a loaded glTF scene or FBX root) at rest */
export function buildSourceRig(root: Object3D): SourceRig | null {
  const names: string[] = [];
  const parent = new Map<string, string | null>();
  const restPos = new Map<string, Vector3>();
  const restQuat = new Map<string, Quaternion>();
  const worldPos = new Map<string, Vector3>();
  const worldQuat = new Map<string, Quaternion>();
  root.updateMatrixWorld(true);
  root.traverse((node) => {
    const name = plainName(node.name);
    if (!name || parent.has(name)) return;
    names.push(name);
    parent.set(name, node.parent?.name ? plainName(node.parent.name) : null);
    restPos.set(name, node.position.clone());
    restQuat.set(name, node.quaternion.clone());
    worldPos.set(name, node.getWorldPosition(new Vector3()));
    worldQuat.set(name, node.getWorldQuaternion(new Quaternion()));
  });
  const map = detectRigMap(names);
  if (!map) return null;
  return { names, parent, restPos, restQuat, worldPos, worldQuat, map };
}

export interface BakedClip {
  name: string;
  duration: number;
  fps: number;
  frames: number;
  loop: boolean;
  // frames x POSE_BONES.length x 4 (x y z w), local rotations in the VRM 1.0 convention.
  q: Float32Array;
  hips: Float32Array;
  hands: Float32Array;
}

const _q = new Quaternion();
const _q2 = new Quaternion();
const _v = new Vector3();

function trackFor(
  clip: AnimationClip,
  bone: string,
  property: 'quaternion' | 'position',
): KeyframeTrack | null {
  const want = `${bone}.${property}`;
  return clip.tracks.find((t) => plainName(t.name) === want) ?? null;
}

/** Evaluates one keyframe track at any time into a reusable array */
function evaluator(track: KeyframeTrack | null): ((t: number) => ArrayLike<number>) | null {
  if (!track) return null;
  // createInterpolant is public at runtime but missing from the type definitions.
  const interpolant = (
    track as unknown as { createInterpolant(): { evaluate(t: number): ArrayLike<number> } }
  ).createInterpolant();
  return (t) => interpolant.evaluate(t);
}

function swing(a: Vector3, b: Vector3, out: Quaternion): Quaternion {
  if (a.lengthSq() < 1e-10 || b.lengthSq() < 1e-10) return out.identity();
  return out.setFromUnitVectors(a.clone().normalize(), b.clone().normalize());
}

export function bakeClip(
  clip: AnimationClip,
  source: SourceRig,
  target: TargetRig,
  loop: boolean,
  fps = BAKE_FPS,
): BakedClip {
  const frames = Math.max(2, Math.round(clip.duration * fps) + (loop ? 0 : 1));
  const count = POSE_BONES.length;
  const q = new Float32Array(frames * count * 4);
  const hips = new Float32Array(frames * 3);
  const hands = new Float32Array(frames * 4);

  // Per source bone: its animated local rotation / position evaluators (null = stays at rest).
  const quatAt = new Map<string, ((t: number) => ArrayLike<number>) | null>();
  const posAt = new Map<string, ((t: number) => ArrayLike<number>) | null>();
  for (const name of source.names) {
    quatAt.set(name, evaluator(trackFor(clip, name, 'quaternion')));
    posAt.set(name, evaluator(trackFor(clip, name, 'position')));
  }

  // Alignment swing for every mapped bone: target T-pose direction -> source rest direction
  const sourceOf = new Map<PoseBone, string>();
  for (const [name, bone] of Object.entries(source.map.bones)) sourceOf.set(bone, name);
  const align = new Map<PoseBone, Quaternion>();
  for (const bone of POSE_BONES) {
    const a = new Quaternion();
    const sb = sourceOf.get(bone);
    const childBone = POSE_CHILD[bone];
    let tgtEnd: Vector3 | null = null;
    let srcEnd: Vector3 | null = null;
    if (childBone && sb) {
      const sc = sourceOf.get(childBone);
      if (sc) {
        tgtEnd = target.pos[childBone];
        srcEnd = source.worldPos.get(sc) ?? null;
      }
    } else if (bone === 'leftHand' || bone === 'rightHand') {
      const side = bone === 'leftHand' ? 'left' : 'right';
      const endName = source.map.endpoints[bone];
      tgtEnd = target.handEnd[side];
      srcEnd = endName ? (source.worldPos.get(endName) ?? null) : null;
    } else if (bone === 'leftFoot' || bone === 'rightFoot') {
      const side = bone === 'leftFoot' ? 'left' : 'right';
      const endName = source.map.endpoints[bone];
      tgtEnd = target.footEnd[side];
      srcEnd = endName ? (source.worldPos.get(endName) ?? null) : null;
    }
    const srcStart = sb ? (source.worldPos.get(sb) ?? null) : null;
    if (tgtEnd && srcEnd && srcStart) {
      const tgtDir = _v.copy(tgtEnd).sub(target.pos[bone]).clone();
      const srcDir = srcEnd.clone().sub(srcStart);
      swing(tgtDir, srcDir, a);
    }
    align.set(bone, a);
  }

  const hipsSource = sourceOf.get('hips')!;
  const srcHipsRest = source.worldPos.get(hipsSource)!;
  const srcHipsHeight = Math.max(0.1, srcHipsRest.y);
  const tgtHipsHeight = Math.max(0.1, target.pos.hips.y);
  const heightRatio = tgtHipsHeight / srcHipsHeight;

  // Scratch: world rotation / position of every source bone for the current frame.
  const wq = new Map<string, Quaternion>();
  const wp = new Map<string, Vector3>();
  for (const name of source.names) {
    wq.set(name, new Quaternion());
    wp.set(name, new Vector3());
  }
  const desired = new Map<PoseBone, Quaternion>();
  for (const bone of POSE_BONES) desired.set(bone, new Quaternion());

  for (let f = 0; f < frames; f++) {
    const t = Math.min(clip.duration, f / fps);
    // source skeleton at time t, top-down
    for (const name of source.names) {
      const local = _q.copy(source.restQuat.get(name)!);
      const qe = quatAt.get(name);
      if (qe) {
        const v = qe(t);
        local.set(v[0]!, v[1]!, v[2]!, v[3]!);
      }
      const lp = _v.copy(source.restPos.get(name)!);
      const pe = posAt.get(name);
      if (pe) {
        const v = pe(t);
        lp.set(v[0]!, v[1]!, v[2]!);
      }
      const parentName = source.parent.get(name) ?? null;
      const pq = parentName ? wq.get(parentName) : null;
      const pp = parentName ? wp.get(parentName) : null;
      const outQ = wq.get(name)!;
      const outP = wp.get(name)!;
      if (pq && pp) {
        outQ.copy(pq).multiply(local);
        outP.copy(lp).applyQuaternion(pq).add(pp);
      } else {
        outQ.copy(local);
        outP.copy(lp);
      }
    }
    // desired world rotation of each posed target bone: world delta from source rest, on the
    // aligned rest.
    for (const bone of POSE_BONES) {
      const sb = sourceOf.get(bone)!;
      const delta = _q.copy(wq.get(sb)!).multiply(_q2.copy(source.worldQuat.get(sb)!).invert());
      desired.get(bone)!.copy(delta).multiply(align.get(bone)!);
    }
    // Local rotations against the target's posed parent.
    for (let i = 0; i < count; i++) {
      const bone = POSE_BONES[i]!;
      const parent = POSE_PARENT[bone];
      const local = _q.copy(desired.get(bone)!);
      if (parent) local.premultiply(_q2.copy(desired.get(parent)!).invert());
      const o = (f * count + i) * 4;
      q[o] = local.x;
      q[o + 1] = local.y;
      q[o + 2] = local.z;
      q[o + 3] = local.w;
    }
    // Hips offset from rest, scaled to the target's leg length, in office units
    const hp = wp.get(hipsSource)!;
    hips[f * 3] = (hp.x - srcHipsRest.x) * heightRatio * target.scale;
    hips[f * 3 + 1] = (hp.y - srcHipsRest.y) * heightRatio * target.scale;
    hips[f * 3 + 2] = (hp.z - srcHipsRest.z) * heightRatio * target.scale;
    // Finger shapes from how far the first finger joints bend away from rest
    for (const [h, names] of [
      [0, source.map.left],
      [2, source.map.right],
    ] as const) {
      let curl = 0;
      for (const fn of names.fingers) {
        curl += bendFrom(source, quatAt.get(fn) ?? null, fn, t);
      }
      curl /= names.fingers.length;
      const thumb = bendFrom(source, quatAt.get(names.thumb) ?? null, names.thumb, t);
      hands[f * 4 + h] = Math.min(1, 0.26 + curl / 1.15);
      hands[f * 4 + h + 1] = Math.min(1, 0.24 + thumb / 0.9);
    }
  }
  return {
    name: clip.name,
    duration: loop ? frames / fps : (frames - 1) / fps,
    fps,
    frames,
    loop,
    q,
    hips,
    hands,
  };
}

/** Angle (radians) a source bone's animated local rotation is away from its rest rotation */
function bendFrom(
  source: SourceRig,
  at: ((t: number) => ArrayLike<number>) | null,
  name: string,
  t: number,
): number {
  const rest = source.restQuat.get(name);
  if (!rest || !at) return 0;
  const v = at(t);
  _q.set(v[0]!, v[1]!, v[2]!, v[3]!);
  return _q.angleTo(rest);
}

export function sampleBaked(baked: BakedClip, t: number, pose: Pose): void {
  const { frames, fps, loop } = baked;
  let x = t * fps;
  if (loop) x = ((x % frames) + frames) % frames;
  else x = Math.min(frames - 1, Math.max(0, x));
  const i0 = Math.floor(x);
  const i1 = loop ? (i0 + 1) % frames : Math.min(frames - 1, i0 + 1);
  const a = x - i0;
  const count = POSE_BONES.length;
  for (let i = 0; i < count; i++) {
    const o0 = (i0 * count + i) * 4;
    const o1 = (i1 * count + i) * 4;
    _q.set(baked.q[o0]!, baked.q[o0 + 1]!, baked.q[o0 + 2]!, baked.q[o0 + 3]!);
    _q2.set(baked.q[o1]!, baked.q[o1 + 1]!, baked.q[o1 + 2]!, baked.q[o1 + 3]!);
    pose.q[i]!.copy(_q.slerp(_q2, a));
  }
  for (let k = 0; k < 3; k++) {
    const h0 = baked.hips[i0 * 3 + k]!;
    const h1 = baked.hips[i1 * 3 + k]!;
    pose.hips.setComponent(k, h0 + (h1 - h0) * a);
  }
  const hv = (c: number): number => {
    const h0 = baked.hands[i0 * 4 + c]!;
    const h1 = baked.hands[i1 * 4 + c]!;
    return h0 + (h1 - h0) * a;
  };
  pose.hand('left', hv(0), hv(1));
  pose.hand('right', hv(2), hv(3));
}
