// A Pose is a full set of bone rotation targets (quaternions) plus a hips offset.

import { Euler, Quaternion, Vector3 } from 'three';

export const POSE_BONES = [
  'hips',
  'spine',
  'chest',
  'neck',
  'head',
  'leftUpperArm',
  'leftLowerArm',
  'leftHand',
  'rightUpperArm',
  'rightLowerArm',
  'rightHand',
  'leftUpperLeg',
  'leftLowerLeg',
  'leftFoot',
  'rightUpperLeg',
  'rightLowerLeg',
  'rightFoot',
] as const;

export type PoseBone = (typeof POSE_BONES)[number];
export type Side = 'left' | 'right';

export const REST_CURL = 0.28;
export const REST_THUMB = 0.25;

export interface HandShape {
  curl: number;
  thumb: number;
}

const BONE_INDEX = {} as Record<PoseBone, number>;
POSE_BONES.forEach((name, i) => {
  BONE_INDEX[name] = i;
});

export interface ArmPose {
  down: number;
  fwd?: number;
  yaw?: number;
  // twist of the upper arm about its own axis.
  twist?: number;
  // Elbow bend, radians (0 = straight).
  elbow?: number;
  /** Forearm roll: positive turns the palm toward "down" when the forearm points forward */
  pronate?: number;
  wrist?: number;
}

export interface LegPose {
  // Thigh swing forward, radians.
  flex?: number;
  knee?: number;
  out?: number;
  foot?: number;
}

const _e = new Euler();
const _q = new Quaternion();
const _up = new Vector3(0, 1, 0);

export class Pose {
  readonly q: Quaternion[] = POSE_BONES.map(() => new Quaternion());
  readonly hips = new Vector3();
  mouth = 0;
  readonly hands: Record<Side, HandShape> = {
    left: { curl: REST_CURL, thumb: REST_THUMB },
    right: { curl: REST_CURL, thumb: REST_THUMB },
  };

  reset(): this {
    for (const q of this.q) q.identity();
    this.hips.set(0, 0, 0);
    this.mouth = 0;
    this.hand('left', REST_CURL, REST_THUMB);
    this.hand('right', REST_CURL, REST_THUMB);
    return this;
  }

  copy(other: Pose): this {
    for (let i = 0; i < this.q.length; i++) this.q[i].copy(other.q[i]);
    this.hips.copy(other.hips);
    this.mouth = other.mouth;
    this.hands.left.curl = other.hands.left.curl;
    this.hands.left.thumb = other.hands.left.thumb;
    this.hands.right.curl = other.hands.right.curl;
    this.hands.right.thumb = other.hands.right.thumb;
    return this;
  }

  blend(a: Pose, b: Pose, t: number): this {
    for (let i = 0; i < this.q.length; i++) this.q[i].slerpQuaternions(a.q[i], b.q[i], t);
    this.hips.lerpVectors(a.hips, b.hips, t);
    this.mouth = a.mouth + (b.mouth - a.mouth) * t;
    for (const side of ['left', 'right'] as const) {
      this.hands[side].curl = a.hands[side].curl + (b.hands[side].curl - a.hands[side].curl) * t;
      this.hands[side].thumb =
        a.hands[side].thumb + (b.hands[side].thumb - a.hands[side].thumb) * t;
    }
    return this;
  }

  // Set one hand's finger shape.
  hand(side: Side, curl: number, thumb = REST_THUMB): this {
    this.hands[side].curl = curl;
    this.hands[side].thumb = thumb;
    return this;
  }

  rot(bone: PoseBone, x: number, y = 0, z = 0): this {
    _e.set(x, y, z, 'XYZ');
    this.q[BONE_INDEX[bone]].setFromEuler(_e);
    return this;
  }

  add(bone: PoseBone, x: number, y = 0, z = 0): this {
    _e.set(x, y, z, 'XYZ');
    _q.setFromEuler(_e);
    this.q[BONE_INDEX[bone]].multiply(_q);
    return this;
  }

  get(bone: PoseBone): Quaternion {
    return this.q[BONE_INDEX[bone]];
  }

  arm(side: Side, a: ArmPose): this {
    const s = side === 'left' ? 1 : -1;
    this.rot(`${side}UpperArm`, -(a.fwd ?? 0), s * (a.twist ?? 0), -s * a.down);
    if (a.yaw) this.q[BONE_INDEX[`${side}UpperArm`]].premultiply(_q.setFromAxisAngle(_up, a.yaw));
    // Forearm: roll about its own axis, then bend (YXZ so the roll happens before the bend)
    _e.set(s * (a.pronate ?? 0), -s * (a.elbow ?? 0), 0, 'YXZ');
    this.q[BONE_INDEX[`${side}LowerArm`]].setFromEuler(_e);
    this.rot(`${side}Hand`, 0, -s * (a.wrist ?? 0), 0);
    return this;
  }

  leg(side: Side, l: LegPose): this {
    const s = side === 'left' ? 1 : -1;
    this.rot(`${side}UpperLeg`, -(l.flex ?? 0), 0, s * (l.out ?? 0));
    this.rot(`${side}LowerLeg`, l.knee ?? 0, 0, 0);
    this.rot(`${side}Foot`, l.foot ?? 0, 0, 0);
    return this;
  }
}

export function poseBoneIndex(bone: PoseBone): number {
  return BONE_INDEX[bone];
}
