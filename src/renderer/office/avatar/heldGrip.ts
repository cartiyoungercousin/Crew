import { Matrix4, Object3D, Quaternion, Vector3 } from 'three';
import type { VRMHumanBoneName } from '@pixiv/three-vrm';
import type { CharacterRig } from '../character/CharacterRig';
import { reachWith, turnBone, type ArmChain } from '../character/reachIk';
import {
  PAPER,
  REFERENCE_HEIGHT,
  edgeGripAxes,
  handTurn,
  mouthPosition,
  MOUTH_BELOW_EYES,
  paperGrips,
  paperPose,
  palmNormal,
  pageTurnShift,
  shakeGesture,
  sipFrame,
  wristTarget,
  type BodyFrame,
  type Side,
  type SipPlan,
  paperReach,
  BIG_HAND_MUG_SCALE,
} from './heldItems';

const AXIS_Y = new Vector3(0, 1, 0);
const _v = new Vector3();
const _w = new Vector3();
const _q = new Quaternion();
const _m = new Matrix4();
const _inv = new Matrix4();
const _s = new Vector3();
const _pole = new Vector3();
const _fingers = new Vector3();
const _across = new Vector3();
const _palm = new Vector3();
const _tilt = new Quaternion();

export interface PaperGripInput {
  // which hands hold the paper: both edges, or only the left edge (the right hand has the mug).
  hands: 'both' | 'left';
  paper: Object3D;
  openAmount: number;
  lower: number;
  /** 0..1 progress of a page turn (the right hand's edge shifts a little) */
  turn: number;
  shakeT: number;
}

export interface MugGripInput {
  /** The mug object to place (child of the right hand) */
  mug: Object3D;
  t: number;
  rim: { x: number; y: number; z: number };
  grip: { x: number; y: number; z: number };
}

export class HeldGrip {
  private readonly arms: Record<Side, ArmChain | null>;
  private readonly rig: CharacterRig;

  constructor(rig: CharacterRig) {
    this.rig = rig;
    const chain = (side: Side): ArmChain | null => {
      const upper = rig.getBone(`${side}UpperArm`);
      const lower = rig.getBone(`${side}LowerArm`);
      const hand = rig.getBone(`${side}Hand`);
      return upper && lower && hand ? { upper, lower, hand } : null;
    };
    this.arms = { left: chain('left'), right: chain('right') };
  }

  get hasArms(): boolean {
    return this.arms.left !== null && this.arms.right !== null;
  }

  bodyFrame(yaw: number, height: number): BodyFrame | null {
    const chest = this.rig.getBone('chest') ?? this.rig.getBone('spine');
    if (!chest) return null;
    const pos = chest.getWorldPosition(new Vector3());
    const up = AXIS_Y.clone().applyQuaternion(chest.getWorldQuaternion(_q));
    return { chest: pos, up, forward: new Vector3(Math.sin(yaw), 0, Math.cos(yaw)), height };
  }

  gripPaper(input: PaperGripInput, body: BodyFrame, weight: number): void {
    const shake =
      input.shakeT >= 0 ? shakeGesture(input.shakeT, body.height) : { lift: 0, tiltDeg: 0 };
    const pose = paperPose(body, PAPER, {
      reach: paperReach(this.rig.skirted === true),
      lower: input.lower,
      lift: shake.lift,
      tiltExtraDeg: shake.tiltDeg,
    });
    const k = body.height / REFERENCE_HEIGHT;
    const grips = paperGrips(pose, body.height, PAPER, input.openAmount);
    if (input.turn > 0) {
      grips.right.addScaledVector(pose.axes.x, pageTurnShift(input.turn, body.height));
    }
    for (const side of input.hands === 'both'
      ? (['left', 'right'] as const)
      : (['left'] as const)) {
      this.gripHand(side, grips[side], body, weight, 0);
    }
    // the paper object: placed in the world, expressed in its parent's (the hand bone's, now in
    // place) space
    this.place(input.paper, pose.center, pose.quaternion, k);
  }

  // The mug at the lips (or on its way) with the right hand around its handle.
  gripMug(input: MugGripInput, body: BodyFrame, plan: SipPlan, weight: number): number {
    const frame = sipFrame(plan, input.t);
    const k = (body.height / REFERENCE_HEIGHT) * (this.rig.bigHands ? BIG_HAND_MUG_SCALE : 1);
    const right = new Vector3().crossVectors(body.forward, AXIS_Y).normalize();
    // upright, handle toward the character's right
    _m.makeBasis(right, AXIS_Y, body.forward.clone().negate());
    const upright = new Quaternion().setFromRotationMatrix(_m);
    _tilt.setFromAxisAngle(right, frame.tilt);
    const q = _tilt.clone().multiply(upright);
    // the mug's origin so that its rim centre is at frame.rim
    const origin = _v
      .set(input.rim.x, input.rim.y, input.rim.z)
      .multiplyScalar(k)
      .applyQuaternion(q)
      .multiplyScalar(-1)
      .add(frame.rim)
      .clone();
    // the hand: palm on the handle
    const handle = _w
      .set(input.grip.x - input.rim.x, input.grip.y - input.rim.y, input.grip.z - input.rim.z)
      .multiplyScalar(k)
      .applyQuaternion(q)
      .add(frame.rim)
      .clone();
    this.gripHand('right', handle, body, weight, frame.tilt);
    this.place(input.mug, origin, q, k);
    return frame.raise;
  }

  sipPlan(body: BodyFrame): SipPlan | null {
    const head = this.rig.getBone('head');
    if (!head) return null;
    const headPos = head.getWorldPosition(new Vector3());
    const right = new Vector3().crossVectors(body.forward, AXIS_Y).normalize();
    // where this face has its eyes says where its mouth is; a face without eye bones uses the
    // common proportion
    const eye = this.rig.getBone('leftEye');
    const eyesUp = eye ? eye.getWorldPosition(_w).y - headPos.y : 0;
    const mouth = mouthPosition(
      headPos,
      body.forward,
      AXIS_Y,
      body.height,
      new Vector3(),
      eyesUp > 0.02 * body.height ? eyesUp * MOUTH_BELOW_EYES : undefined,
    );
    const rest = body.chest
      .clone()
      .addScaledVector(body.forward, 0.13 * body.height)
      .addScaledVector(right, 0.03 * body.height)
      .addScaledVector(body.up, -0.1 * body.height);
    return { rest, mouth, forward: body.forward, up: AXIS_Y.clone(), height: body.height };
  }

  private gripHand(side: Side, grip: Vector3, body: BodyFrame, weight: number, tilt: number): void {
    const arm = this.arms[side];
    if (!arm) return;
    arm.upper.updateWorldMatrix(true, true);
    const want = edgeGripAxes(side, body);
    if (tilt !== 0) {
      const right = new Vector3().crossVectors(body.forward, AXIS_Y).normalize();
      _tilt.setFromAxisAngle(right, tilt);
      want.fingers.applyQuaternion(_tilt);
      want.palm.applyQuaternion(_tilt);
    }
    const target = wristTarget(grip, want.fingers, body.height, _s).clone();
    // the elbow hangs down and a little outward
    const out = new Vector3()
      .crossVectors(body.forward, AXIS_Y)
      .normalize()
      .multiplyScalar(side === 'right' ? 1 : -1);
    _pole.set(0, -1, 0).addScaledVector(out, 0.5).addScaledVector(body.forward, -0.25);
    reachWith(arm, target, _pole, weight);
    // wrap the hand
    const now = this.handAxes(side, arm.hand);
    if (now) {
      const turn = handTurn(now.fingers, now.palm, want.fingers, want.palm, _q);
      turnBone(arm.hand, turn, weight);
    }
  }

  private handAxes(side: Side, hand: Object3D): { fingers: Vector3; palm: Vector3 } | null {
    const mid = this.rig.getBone(`${side}MiddleProximal` as VRMHumanBoneName);
    const idx = this.rig.getBone(`${side}IndexProximal` as VRMHumanBoneName);
    const lit = this.rig.getBone(`${side}LittleProximal` as VRMHumanBoneName);
    if (!mid || !idx || !lit) return null;
    hand.updateWorldMatrix(true, true);
    hand.getWorldPosition(_v);
    mid.getWorldPosition(_fingers).sub(_v);
    if (_fingers.lengthSq() < 1e-10) return null;
    _fingers.normalize();
    lit.getWorldPosition(_across).sub(idx.getWorldPosition(_w));
    if (_across.lengthSq() < 1e-10) return null;
    _across.normalize();
    _palm.copy(palmNormal(side, _fingers, _across));
    return { fingers: _fingers.clone(), palm: _palm.clone() };
  }

  private place(obj: Object3D, position: Vector3, quaternion: Quaternion, scale: number): void {
    obj.matrixAutoUpdate = false;
    const parent = obj.parent;
    _m.compose(position, quaternion, _w.set(scale, scale, scale));
    if (parent) {
      parent.updateWorldMatrix(true, false);
      _inv.copy(parent.matrixWorld).invert();
      _m.premultiply(_inv);
    }
    obj.matrix.copy(_m);
    obj.matrixWorldNeedsUpdate = true;
  }
}
