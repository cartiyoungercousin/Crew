import { Vector3, type Object3D } from 'three';
import type { VRMHumanoid } from '@pixiv/three-vrm';
import type { CharacterRig } from './CharacterRig';
import { BASE_CHARACTER_HEIGHT } from './scale';

export const CHIBI_HEADS = 2.2;
export const CHIBI_HEAD_SCALE = 1.5;
// The spine and chest are shortened to this (arms and shoulders keep their size).
export const CHIBI_TORSO_SCALE = 0.85;
export const PEOPLE_HEAD_SCALE = 2.05;
/** How tall a head is, as a fraction of a standing VRoid character (chin to top of the hair) */
const HEAD_FRACTION = 0.19;
const MIN_LEG_SCALE = 0.25;

export interface ChibiMeasure {
  hipJointY: number;
  /** Height of the head joint */
  headY: number;
  topAboveHead: number;
}

export interface ChibiOptions {
  heads?: number;
  headScale?: number;
  torsoScale?: number;
}

export interface ChibiPlan {
  headScale: number;
  torsoScale: number;
  legScale: number;
  // How far the figure is lowered so the shortened legs still reach the floor.
  drop: number;
  height: number;
  heads: number;
}

// work out the proportions: the legs take up whatever the head count leaves over.
export function planChibi(m: ChibiMeasure, options: ChibiOptions = {}): ChibiPlan {
  const headScale = options.headScale ?? CHIBI_HEAD_SCALE;
  const torsoScale = options.torsoScale ?? CHIBI_TORSO_SCALE;
  const heads = options.heads ?? CHIBI_HEADS;
  const standing = m.headY + m.topAboveHead;
  const headHeight = HEAD_FRACTION * standing * headScale;
  const torso = (m.headY - m.hipJointY) * torsoScale;
  const crown = m.topAboveHead * headScale;
  const legsWanted = heads * headHeight - torso - crown;
  const legScale = Math.min(1, Math.max(MIN_LEG_SCALE, legsWanted / m.hipJointY));
  const height = m.hipJointY * legScale + torso + crown;
  return {
    headScale,
    torsoScale,
    legScale,
    drop: m.hipJointY * (1 - legScale),
    height,
    heads: height / headHeight,
  };
}

const _v = new Vector3();

// A rig the chibi proportions can be applied to
export type ChibiSource = Pick<CharacterRig, 'root' | 'height'> & {
  vrm: { humanoid: VRMHumanoid; scene: Object3D };
};

export function chibify(
  rig: ChibiSource,
  options: ChibiOptions = {},
  standHeight: number = BASE_CHARACTER_HEIGHT,
): ChibiPlan {
  const humanoid = rig.vrm.humanoid;
  const raw = (name: Parameters<typeof humanoid.getRawBoneNode>[0]) =>
    humanoid.getRawBoneNode(name);
  rig.root.updateMatrixWorld(true);
  const world = (name: Parameters<typeof humanoid.getRawBoneNode>[0]): number =>
    raw(name)?.getWorldPosition(_v).y ?? 0;
  const hipJointY = (world('leftUpperLeg') + world('rightUpperLeg')) / 2 - rig.root.position.y;
  const headY = world('head') - rig.root.position.y;
  const plan = planChibi(
    { hipJointY, headY, topAboveHead: Math.max(0.05, rig.height - headY) },
    options,
  );

  const scaleY = (bone: Object3D | null, y: number) => bone?.scale.set(1, y, 1);
  raw('head')?.scale.setScalar(plan.headScale);
  scaleY(raw('spine'), plan.torsoScale);
  scaleY(raw('chest'), plan.torsoScale);
  scaleY(raw('leftUpperLeg'), plan.legScale);
  scaleY(raw('rightUpperLeg'), plan.legScale);

  // Lower it so the short legs reach the floor, then stand it exactly as tall as asked
  const k = standHeight / plan.height;
  rig.root.position.y -= plan.drop;
  rig.root.scale.multiplyScalar(k);
  rig.root.position.y *= k;
  return { ...plan, drop: plan.drop * k, height: standHeight };
}

export interface Resizable {
  scale: number;
  height: number;
}

export function chibifyRig<R extends ChibiSource & Resizable>(
  rig: R,
  options: ChibiOptions = {},
  standHeight: number = BASE_CHARACTER_HEIGHT,
): ChibiPlan {
  const plan = chibify(rig, options, standHeight);
  rig.scale = rig.root.scale.x;
  rig.height = plan.height;
  return plan;
}
