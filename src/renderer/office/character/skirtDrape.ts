import { Box3, Matrix4, Object3D, Quaternion, Vector3, type SkinnedMesh } from 'three';
import type { VRM } from '@pixiv/three-vrm';

export type SkirtPart = 'front' | 'side' | 'back';

export interface SkirtChain {
  readonly onLeg: boolean;
  readonly bones: Object3D[];
  readonly tip: Object3D | null;
  readonly rest: Quaternion[];
  readonly part: SkirtPart;
  readonly left: boolean;
  readonly centered: boolean;
}

/** What the drape needs to know about the legs and the pelvis */
export interface DrapeBody {
  hips: Object3D;
  leftHip: Object3D;
  leftKnee: Object3D;
  rightHip: Object3D;
  rightKnee: Object3D;
  thighRadius: number;
}

export const MAX_RISE = (14 * Math.PI) / 180;
export const HANG_LEAN = 0.25;
export const SURFACE_CLEARANCE = 1.12;
export const KNEE_AT = 0.93;

const SKIRT = /skirt/i;
const END = /_end$/i;
const AXIS_Y = new Vector3(0, 1, 0);
const DOWN = new Vector3(0, -1, 0);
const _a = new Vector3();
const _b = new Vector3();
const _c = new Vector3();
const _p = new Vector3();
const _hipL = new Vector3();
const _hipR = new Vector3();
const _kneeL = new Vector3();
const _kneeR = new Vector3();
const _swing = new Quaternion();
const _inv = new Matrix4();
const _wl = new Vector3();
const _cl = new Vector3();

const isLeft = (name: string): boolean => /(^|_)L(_|d|$)/.test(name) || /left/i.test(name);
const isRight = (name: string): boolean => /(^|_)R(_|d|$)/.test(name) || /right/i.test(name);

function partOf(name: string): SkirtPart {
  if (/front/i.test(name)) return 'front';
  if (/back/i.test(name)) return 'back';
  return 'side';
}

export function findSkirtChains(vrm: VRM): SkirtChain[] {
  return findSkirtChainsIn(vrm.scene, [
    vrm.humanoid.getRawBoneNode('leftUpperLeg'),
    vrm.humanoid.getRawBoneNode('rightUpperLeg'),
  ]);
}

export function findSkirtChainsIn(
  root: Object3D,
  legs: readonly (Object3D | null)[],
): SkirtChain[] {
  const chains: SkirtChain[] = [];
  root.traverse((node) => {
    if (!SKIRT.test(node.name) || END.test(node.name)) return;
    if (node.parent && SKIRT.test(node.parent.name)) return; // not a chain root
    const bones: Object3D[] = [];
    let current: Object3D | undefined = node;
    let tip: Object3D | null = null;
    while (current && SKIRT.test(current.name) && !END.test(current.name)) {
      bones.push(current);
      tip = current.children.find((c) => END.test(c.name)) ?? null;
      current = current.children.find((c) => SKIRT.test(c.name) && !END.test(c.name));
    }
    chains.push({
      onLeg: !!node.parent && legs.includes(node.parent),
      bones,
      tip,
      rest: bones.map((b) => b.quaternion.clone()),
      part: partOf(node.name),
      left: isLeft(node.name),
      centered: !isLeft(node.name) && !isRight(node.name),
    });
  });
  return chains;
}

export function estimateThighRadius(vrm: VRM): number {
  const hip = vrm.humanoid.getRawBoneNode('leftUpperLeg');
  const knee = vrm.humanoid.getRawBoneNode('leftLowerLeg');
  if (!hip || !knee) return 0.06;
  vrm.scene.updateMatrixWorld(true);
  const sceneInverse = new Matrix4().copy(vrm.scene.matrixWorld).invert();
  const h = hip.getWorldPosition(new Vector3()).applyMatrix4(sceneInverse);
  const k = knee.getWorldPosition(new Vector3()).applyMatrix4(sceneInverse);
  const axis = k.clone().sub(h);
  const len = axis.length();
  if (len < 1e-4) return 0.06;
  axis.divideScalar(len);
  const distances: number[] = [];
  const toScene = new Matrix4();
  const v = new Vector3();
  vrm.scene.traverse((o) => {
    const mesh = o as SkinnedMesh;
    if (!mesh.isSkinnedMesh) return;
    const material = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    if (!material || !/skin/i.test(material.name) || /face/i.test(material.name)) return;
    const index = (mesh.skeleton.bones as Object3D[]).indexOf(hip);
    const skinIndex = mesh.geometry.getAttribute('skinIndex');
    const skinWeight = mesh.geometry.getAttribute('skinWeight');
    const position = mesh.geometry.getAttribute('position');
    if (index < 0 || !skinIndex || !skinWeight || !position) return;
    toScene.multiplyMatrices(sceneInverse, mesh.matrixWorld);
    for (let i = 0; i < position.count; i++) {
      let w = 0;
      for (let j = 0; j < 4; j++)
        if (skinIndex.getComponent(i, j) === index) w += skinWeight.getComponent(i, j);
      if (w < 0.8) continue;
      v.fromBufferAttribute(position, i).applyMatrix4(toScene).sub(h);
      const along = v.dot(axis) / len;
      if (along < 0.25 || along > 0.75) continue; // the mid-thigh, away from the hip and the knee
      distances.push(v.addScaledVector(axis, -v.dot(axis)).length());
    }
  });
  if (distances.length < 12) return len * 0.16;
  distances.sort((x, y) => x - y);
  return distances[Math.floor(distances.length * 0.6)]!;
}

export function sceneExtent(root: Object3D): number {
  return new Box3().setFromObject(root).getSize(new Vector3()).length();
}

export interface DrapeLeg {
  hip: Vector3;
  knee: Vector3;
}

export function segmentDirection(
  part: SkirtPart,
  start: Vector3,
  length: number,
  leg: DrapeLeg,
  pelvis: Vector3,
  radius: number,
  out = new Vector3(),
): Vector3 {
  const thigh = _a.copy(leg.knee).sub(leg.hip);
  const thighLen = Math.max(1e-6, thigh.length());
  const thighDir = thigh.clone().divideScalar(thighLen);
  // the horizontal direction the thighs point (where the character faces)
  const facing = new Vector3(thighDir.x, 0, thighDir.z);
  if (facing.lengthSq() < 1e-6) facing.set(0, 0, 1);
  facing.normalize();
  if (part === 'front') {
    const along = _b.copy(start).sub(leg.hip).dot(thighDir);
    if (along < thighLen * KNEE_AT) {
      const end = _c.copy(start).addScaledVector(thighDir, length);
      const t = Math.min(thighLen, Math.max(0, _p.copy(end).sub(leg.hip).dot(thighDir)));
      const surfaceY = leg.hip.y + thighDir.y * t + radius * SURFACE_CLEARANCE;
      const maxUp = Math.sin(Math.asin(Math.max(-1, Math.min(1, thighDir.y))) + MAX_RISE) * length;
      end.y = Math.min(Math.max(surfaceY, start.y - length * 0.95), start.y + maxUp);
      return out.copy(end).sub(start).normalize();
    }
    // past the knee: gravity, a little forward
    return out.copy(DOWN).addScaledVector(facing, 0.18).normalize();
  }
  if (part === 'back') {
    return out.copy(DOWN).addScaledVector(facing, -HANG_LEAN).normalize();
  }
  // side: straight down, leaning outward from the pelvis
  const outward = _p.copy(start).sub(pelvis);
  outward.y = 0;
  if (outward.lengthSq() < 1e-8) outward.copy(facing);
  outward.normalize();
  return out.copy(DOWN).addScaledVector(outward, HANG_LEAN).normalize();
}

function aimBone(bone: Object3D, child: Object3D, want: Vector3): void {
  bone.parent?.updateWorldMatrix(true, false);
  _inv.identity();
  if (bone.parent) _inv.copy(bone.parent.matrixWorld).invert();
  const wantLocal = _wl.copy(want).transformDirection(_inv);
  // the segment's direction now, in the parent's frame: the child's offset turned by the bone's
  // rotation
  const cur = _cl.copy(child.position).multiply(bone.scale).applyQuaternion(bone.quaternion);
  if (cur.lengthSq() < 1e-14) return;
  cur.normalize();
  _swing.setFromUnitVectors(cur, wantLocal);
  bone.quaternion.premultiply(_swing);
  bone.updateMatrix();
  bone.updateMatrixWorld(true);
}

export function applyDrape(chains: readonly SkirtChain[], amount: number, body: DrapeBody): void {
  if (amount <= 0.0005) return;
  body.hips.updateWorldMatrix(true, true);
  const leftLeg: DrapeLeg = {
    hip: body.leftHip.getWorldPosition(_hipL).clone(),
    knee: body.leftKnee.getWorldPosition(_kneeL).clone(),
  };
  const rightLeg: DrapeLeg = {
    hip: body.rightHip.getWorldPosition(_hipR).clone(),
    knee: body.rightKnee.getWorldPosition(_kneeR).clone(),
  };
  const pelvis = leftLeg.hip.clone().add(rightLeg.hip).multiplyScalar(0.5);
  const want = new Vector3();
  const start = new Vector3();
  for (const chain of chains) {
    const before = chain.bones.map((b) => b.quaternion.clone());
    // the chain's leg: its own side; a middle chain takes the nearer thigh
    let leg = chain.left ? leftLeg : rightLeg;
    if (chain.centered) {
      chain.bones[0]!.getWorldPosition(start);
      leg = start.distanceTo(leftLeg.hip) < start.distanceTo(rightLeg.hip) ? leftLeg : rightLeg;
    }
    for (let i = 0; i < chain.bones.length; i++) {
      const bone = chain.bones[i]!;
      const child = chain.bones[i + 1] ?? chain.tip;
      bone.quaternion.copy(chain.rest[i]!);
      bone.updateMatrix();
      bone.updateMatrixWorld(true);
      if (!child) continue;
      bone.getWorldPosition(start);
      const length = child.getWorldPosition(_c).distanceTo(start);
      segmentDirection(chain.part, start, length, leg, pelvis, body.thighRadius, want);
      aimBone(bone, child, want);
    }
    if (amount < 0.999) {
      for (let i = 0; i < chain.bones.length; i++) {
        const solved = chain.bones[i]!.quaternion.clone();
        chain.bones[i]!.quaternion.copy(before[i]!).slerp(solved, amount);
        chain.bones[i]!.updateMatrix();
      }
      chain.bones[0]!.updateMatrixWorld(true);
    }
  }
}

export function segmentDirections(chains: readonly SkirtChain[]): {
  chain: SkirtChain;
  index: number;
  dir: Vector3;
  start: Vector3;
}[] {
  const out: { chain: SkirtChain; index: number; dir: Vector3; start: Vector3 }[] = [];
  for (const chain of chains) {
    chain.bones[0]!.updateWorldMatrix(true, true);
    chain.bones.forEach((bone, index) => {
      const child = chain.bones[index + 1] ?? chain.tip;
      if (!child) return;
      const start = bone.getWorldPosition(new Vector3());
      const dir = child.getWorldPosition(new Vector3()).sub(start).normalize();
      out.push({ chain, index, dir, start });
    });
  }
  return out;
}

export { AXIS_Y as WORLD_UP };
