// how a character sits on the lounge's furniture.

import { Quaternion, Vector3, type Object3D } from 'three';
import type { LoungeKind } from '../scene/deskLayout';
import type { CharacterRig } from './CharacterRig';
import { reachWith, type ArmChain } from './reachIk';
import type { RigMetrics } from './rigMetrics';

export interface SeatShape {
  top: number;
  /** From the seat spot forward to the cushion's front edge */
  front: number;
  sink: number;
  footrest: number;
  // How far in front of the knees the ankles are (legs stretched out a little on a low seat).
  legsOut: number;
}

export const SEAT_SHAPES: Readonly<Record<LoungeKind, SeatShape>> = {
  sofa: { top: 0.37, front: 0.33, sink: 0.03, footrest: 0, legsOut: 0.03 },
  beanbag: { top: 0.34, front: 0.33, sink: 0.04, footrest: 0, legsOut: 0.1 },
  coffee: { top: 0.65, front: 0.18, sink: 0.01, footrest: 0.24, legsOut: 0.0 },
  window: { top: 0.47, front: 0.18, sink: 0.02, footrest: 0, legsOut: 0.02 },
};

const SHIN_RADIUS = 0.035;
const HIPS_BACK = -0.1;
/** A small body (a buddy's stubby legs, an animal) sits this far behind the edge, its feet over it */
const SMALL_BEHIND_EDGE = 0.17;
const SHORT_LEGS = 0.35;
const MAX_TURN = 0.32;

export interface LegLengths {
  thigh: number;
  shin: number;
  ankle: number;
}

export function legLengths(rig: CharacterRig, metrics: RigMetrics): LegLengths | null {
  const upper = rig.getBone('leftUpperLeg');
  const lower = rig.getBone('leftLowerLeg');
  const foot = rig.getBone('leftFoot');
  if (!upper || !lower || !foot) return null;
  const thigh = lower.position.length() * rig.scale;
  const shin = foot.position.length() * rig.scale;
  const ankle = metrics.hipsY - Math.abs(upper.position.y) * rig.scale - thigh - shin;
  return { thigh, shin, ankle: Math.max(0.02, ankle) };
}

export interface SeatOffset {
  up: number;
  forward: number;
}

export function seatOffset(
  shape: SeatShape,
  height: number,
  seatY: number,
  legs: LegLengths | null,
): SeatOffset {
  const up = shape.top - shape.sink - seatY;
  if (!legs || legs.thigh + legs.shin < SHORT_LEGS) {
    return { up: up + shape.sink, forward: Math.max(HIPS_BACK, shape.front - SMALL_BEHIND_EDGE) };
  }
  const knee = shape.front + SHIN_RADIUS * height;
  return { up, forward: Math.min(shape.front, Math.max(HIPS_BACK, knee - legs.thigh)) };
}

export function seatedYaw(want: number, seatYaw: number): number {
  const off = Math.atan2(Math.sin(want - seatYaw), Math.cos(want - seatYaw));
  return seatYaw + Math.max(-MAX_TURN, Math.min(MAX_TURN, off));
}

export function restWeight(wristY: number, lapY: number, shoulderY: number): number {
  const t = (wristY - lapY) / Math.max(0.05, shoulderY - lapY);
  const k = Math.min(1, Math.max(0, (t - 0.45) / 0.35));
  return 1 - k * k * (3 - 2 * k);
}

const SIDES = ['left', 'right'] as const;
type Side = (typeof SIDES)[number];

const _fwd = new Vector3();
const _lat = new Vector3();
const _hip = new Vector3();
const _knee = new Vector3();
const _target = new Vector3();
const _pole = new Vector3();
const _wrist = new Vector3();
const _shoulder = new Vector3();
const _q = new Quaternion();
const _root = new Quaternion();
const _parent = new Quaternion();
const _want = new Quaternion();
const UP = new Vector3(0, 1, 0);

/** The seated body of one rig: its limbs' bones, found once */
export class LoungeSitter {
  readonly legs: LegLengths | null;
  private readonly legChains: Partial<Record<Side, ArmChain>> = {};
  private readonly armChains: Partial<Record<Side, ArmChain>> = {};
  private readonly rest: Record<Side, number> = { left: 0, right: 0 };

  constructor(
    private readonly rig: CharacterRig,
    private readonly metrics: RigMetrics,
  ) {
    this.legs = legLengths(rig, metrics);
    for (const side of SIDES) {
      const leg = chain(rig, `${side}UpperLeg`, `${side}LowerLeg`, `${side}Foot`);
      const arm = chain(rig, `${side}UpperArm`, `${side}LowerArm`, `${side}Hand`);
      if (leg) this.legChains[side] = leg;
      if (arm) this.armChains[side] = arm;
    }
  }

  get canReachFloor(): boolean {
    return !!this.legs && this.legs.thigh + this.legs.shin >= SHORT_LEGS;
  }

  offset(shape: SeatShape, seatY = this.metrics.seatY): SeatOffset {
    return seatOffset(shape, this.rig.height, seatY, this.legs);
  }

  placeLegs(shape: SeatShape, seat: { x: number; z: number; yaw: number }, weight: number): void {
    const legs = this.legs;
    if (!legs || !this.canReachFloor || weight <= 0.001) return;
    this.rig.root.updateWorldMatrix(true, true);
    _fwd.set(Math.sin(seat.yaw), 0, Math.cos(seat.yaw));
    _lat.set(Math.cos(seat.yaw), 0, -Math.sin(seat.yaw)); // the sitter's left
    const ankleAt = shape.front + SHIN_RADIUS * this.rig.height + shape.legsOut;
    for (const side of SIDES) {
      const leg = this.legChains[side];
      if (!leg) continue;
      leg.upper.getWorldPosition(_hip);
      const s = side === 'left' ? 1 : -1;
      const across = (_hip.x - seat.x) * _lat.x + (_hip.z - seat.z) * _lat.z;
      // the feet a little apart, and not quite level with each other
      const out = across + s * 0.012 * this.rig.height;
      const ahead = ankleAt + (side === 'left' ? 0.025 : 0);
      _target
        .set(seat.x, shape.footrest + legs.ankle, seat.z)
        .addScaledVector(_fwd, ahead)
        .addScaledVector(_lat, out);
      _pole
        .copy(_fwd)
        .addScaledVector(UP, 0.8)
        .addScaledVector(_lat, s * 0.06);
      reachWith(leg, _target, _pole, weight);
      this.flatten(leg.hand, seat.yaw, weight);
    }
  }

  restHands(dt: number, yaw: number, want: number, always = false): void {
    if (!this.canReachFloor) return;
    _lat.set(Math.cos(yaw), 0, -Math.sin(yaw));
    _fwd.set(Math.sin(yaw), 0, Math.cos(yaw));
    const h = this.rig.height;
    for (const side of SIDES) {
      const arm = this.armChains[side];
      const leg = this.legChains[side];
      if (!arm || !leg) continue;
      arm.hand.getWorldPosition(_wrist);
      arm.upper.getWorldPosition(_shoulder);
      leg.upper.getWorldPosition(_hip);
      leg.lower.getWorldPosition(_knee);
      const goal = want * (always ? 1 : restWeight(_wrist.y, _hip.y, _shoulder.y));
      this.rest[side] += (goal - this.rest[side]) * Math.min(1, dt * 8);
      if (this.rest[side] < 0.004) {
        this.rest[side] = goal === 0 ? 0 : this.rest[side];
        if (this.rest[side] === 0) continue;
      }
      const s = side === 'left' ? 1 : -1;
      _target.lerpVectors(_hip, _knee, 0.6).addScaledVector(_lat, s * 0.01 * h);
      _target.y += 0.068 * h;
      _pole
        .set(0, -1, 0)
        .addScaledVector(_lat, s * 0.7)
        .addScaledVector(_fwd, -0.5);
      reachWith(arm, _target, _pole, this.rest[side]);
    }
  }

  lap(out: Vector3, along = 0.7): boolean {
    const l = this.legChains.left;
    const r = this.legChains.right;
    if (!l || !r) return false;
    l.upper.getWorldPosition(_hip);
    l.lower.getWorldPosition(_knee);
    out.lerpVectors(_hip, _knee, along);
    r.upper.getWorldPosition(_hip);
    r.lower.getWorldPosition(_knee);
    out.add(_target.lerpVectors(_hip, _knee, along)).multiplyScalar(0.5);
    out.y += 0.05 * this.rig.height;
    return true;
  }

  /** Both wrists onto two points (a tablet's sides) */
  hold(at: (side: Side, out: Vector3) => Vector3, yaw: number, weight: number): void {
    if (weight <= 0.001) return;
    _lat.set(Math.cos(yaw), 0, -Math.sin(yaw));
    _fwd.set(Math.sin(yaw), 0, Math.cos(yaw));
    for (const side of SIDES) {
      const arm = this.armChains[side];
      if (!arm) continue;
      _pole
        .set(0, -1, 0)
        .addScaledVector(_lat, side === 'left' ? 0.6 : -0.6)
        .addScaledVector(_fwd, -0.4);
      reachWith(arm, at(side, _target), _pole, weight);
    }
  }

  private flatten(foot: Object3D, yaw: number, weight: number): void {
    // the skeleton's own turn inside the character (a VRM 0.x model's bones face the other way)
    this.boneRest(_root);
    _want.setFromAxisAngle(UP, yaw).multiply(_root);
    foot.parent!.getWorldQuaternion(_parent);
    _q.copy(_parent).invert().multiply(_want);
    foot.quaternion.slerp(_q, weight);
    foot.updateMatrixWorld(true);
  }

  // The rotation of the skeleton's space inside the character's own (identity for a rig whose bones
  // face +Z)
  private boneRest(out: Quaternion): Quaternion {
    const hips = this.rig.getBone('hips');
    const group = this.rig.root.parent;
    out.identity();
    if (!hips?.parent) return out;
    hips.parent.getWorldQuaternion(out);
    if (group) out.premultiply(group.getWorldQuaternion(_q).invert());
    return out;
  }
}

function chain(
  rig: CharacterRig,
  a: Parameters<CharacterRig['getBone']>[0],
  b: Parameters<CharacterRig['getBone']>[0],
  c: Parameters<CharacterRig['getBone']>[0],
): ArmChain | null {
  const upper = rig.getBone(a);
  const lower = rig.getBone(b);
  const hand = rig.getBone(c);
  return upper && lower && hand ? { upper, lower, hand } : null;
}
