// The one interface every character implements

import type { Object3D, Vector3 } from 'three';
import type { HandoffStyle } from '@shared/character';
import type { CharacterAnimator } from './animator';
import type { ClipInfo } from './variants';
import type { RigMetrics } from './rigMetrics';
import type { VRMHumanBoneName } from '@pixiv/three-vrm';
import type { ExpressionTarget } from './expressions';
import type { HandShape } from './pose';

export interface CharacterRig {
  readonly root: Object3D;
  readonly height: number;
  readonly scale: number;
  // True for VRM 0.x models, whose normalized bones have X and Z flipped.
  readonly flipXZ: boolean;
  readonly bubbleOffset?: readonly [number, number, number];
  /** The node the humanoid bones hang from (its transform is not part of the skeleton) */
  readonly boneRoot?: Object3D;
  getBone(name: VRMHumanBoneName): Object3D | null;
  // 0 = eyes open, 1 = closed.
  setBlink(amount: number): void;
  update(dt: number): void;
  dispose(): void;

  setFace?(target: ExpressionTarget): void;
  setFingers?(left: HandShape, right: HandShape): void;
  setMouth?(amount: number): void;
  lookAt?(world: Vector3 | null): void;
  setHover?(amount: number): void;
  setLegCollision?(on: boolean): void;
  setSeated?(seated: boolean): void;
  readonly skirted?: boolean;
  readonly bigHands?: boolean;
  /** Spring bones (hair, skirt) off = frozen: desk mode and other low-power modes */
  setSpringsActive?(on: boolean): void;

  // A rig that is not driven by the humanoid Pose system
  createAnimator?(): CharacterAnimator;
  describeRef?(ref: string): ClipInfo | null;
  readonly metrics?: RigMetrics;
  readonly seat?: AnimalSeatSpec;
  carryPoint?(style: HandoffStyle, out: Vector3): Vector3 | null;
  readonly animal?: boolean;
}

export interface AnimalSeatSpec {
  mode: 'chair' | 'desk';
  lift: number;
  side: number;
  // World units the sitting animal sits toward the desk from the seat spot (positive = closer to
  // the desk).
  forward: number;
  hop: number;
}
