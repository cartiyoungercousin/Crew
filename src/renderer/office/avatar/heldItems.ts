// The math of holding things

import { Matrix4, Quaternion, Vector3 } from 'three';

export type Side = 'left' | 'right';

export interface BodyFrame {
  chest: Vector3;
  /** The upper body's up direction (leans back while reclining) */
  up: Vector3;
  forward: Vector3;
  height: number;
}

// Newspaper dimensions in units of the character's standing height (the paper is about 0.19 H wide
// when open).
export interface PaperSpec {
  width: number;
  /** Page height at the same reference */
  pageHeight: number;
  thickness: number;
  foldAngleDeg: number;
  /** How far the top leans back from vertical, degrees */
  tiltBackDeg: number;
}

export const REFERENCE_HEIGHT = 1.625;

export const PAPER: PaperSpec = {
  width: 0.5,
  pageHeight: 0.34,
  thickness: 0.002,
  foldAngleDeg: 160,
  tiltBackDeg: 20,
};

const AXIS_Y = new Vector3(0, 1, 0);
const _a = new Vector3();
const _b = new Vector3();
const _m = new Matrix4();

export function rightOf(forward: Vector3, up: Vector3 = AXIS_Y): Vector3 {
  return new Vector3().crossVectors(forward, up).normalize();
}

export interface PaperPose {
  center: Vector3;
  /** paper frame: x right, y up (leaning back), z toward the reader */
  quaternion: Quaternion;
  axes: { x: Vector3; y: Vector3; z: Vector3 };
}

export interface PaperHold {
  reach?: number;
  rise?: number;
  lower?: number;
  /** Extra tilt back in degrees (a shake rocks it) */
  tiltExtraDeg?: number;
  lift?: number;
}

export const BIG_HAND_MUG_SCALE = 1.4;

export function paperReach(skirted: boolean): number {
  return skirted ? 0.17 : 0.15;
}

export function paperPose(
  body: BodyFrame,
  spec: PaperSpec = PAPER,
  hold: PaperHold = {},
): PaperPose {
  const reach = (hold.reach ?? 0.15) * body.height;
  const rise = ((hold.rise ?? 0.02) - (hold.lower ?? 0) * 0.07) * body.height + (hold.lift ?? 0);
  const tilt = ((spec.tiltBackDeg + (hold.tiltExtraDeg ?? 0)) * Math.PI) / 180;
  const fwd = body.forward.clone().normalize();
  // The torso's own lean moves the paper along the chest (chest to chin)
  const up = body.up.clone().addScaledVector(fwd, -body.up.dot(fwd)).normalize();
  const x = new Vector3().crossVectors(fwd, AXIS_Y).normalize(); // right
  const y = AXIS_Y.clone()
    .multiplyScalar(Math.cos(tilt))
    .addScaledVector(fwd, Math.sin(tilt))
    .normalize();
  const z = new Vector3().crossVectors(x, y).normalize();
  const center = body.chest.clone().addScaledVector(fwd, reach).addScaledVector(up, rise);
  _m.makeBasis(x, y, z);
  const quaternion = new Quaternion().setFromRotationMatrix(_m);
  return { center, quaternion, axes: { x, y, z } };
}

export function paperGrips(
  pose: PaperPose,
  height: number,
  spec: PaperSpec = PAPER,
  openAmount = 1,
): Record<Side, Vector3> {
  const k = height / REFERENCE_HEIGHT;
  const half = (spec.width * k * openAmount) / 2;
  const phi = (180 - spec.foldAngleDeg) * (Math.PI / 180); // each panel's bend toward the reader
  const gripY = -0.1 * spec.pageHeight * k;
  const out = {} as Record<Side, Vector3>;
  for (const side of ['left', 'right'] as const) {
    const s = side === 'right' ? 1 : -1; // paper x = the character's right
    const local = _a.set(s * half * Math.cos(phi), gripY, half * Math.sin(phi));
    out[side] = local.clone().applyQuaternion(pose.quaternion).add(pose.center);
  }
  return out;
}

export function panelBend(spec: PaperSpec = PAPER): number {
  return (180 - spec.foldAngleDeg) * (Math.PI / 180);
}

/** How far the palm's centre is from the wrist along the fingers, in units of height */
export const PALM_OFFSET = 0.034;

export function wristTarget(
  grip: Vector3,
  fingerDir: Vector3,
  height: number,
  out = new Vector3(),
): Vector3 {
  return out.copy(grip).addScaledVector(fingerDir, -PALM_OFFSET * height);
}

export function edgeGripAxes(
  side: Side,
  body: Pick<BodyFrame, 'forward' | 'up'>,
): {
  fingers: Vector3;
  palm: Vector3;
} {
  const fwd = body.forward.clone().normalize();
  const up = AXIS_Y;
  const right = new Vector3().crossVectors(fwd, up).normalize();
  const inward = side === 'right' ? right.clone().negate() : right.clone();
  // a little up so the wrist is not bent back
  return { fingers: fwd.clone().addScaledVector(up, 0.25).normalize(), palm: inward };
}

export function handTurn(
  fingers: Vector3,
  palm: Vector3,
  wantFingers: Vector3,
  wantPalm: Vector3,
  out = new Quaternion(),
): Quaternion {
  const swing = new Quaternion().setFromUnitVectors(fingers, wantFingers);
  const palmAfter = palm.clone().applyQuaternion(swing);
  // roll about the wanted finger axis from palmAfter to wantPalm (both projected off the axis)
  _a.copy(palmAfter).addScaledVector(wantFingers, -palmAfter.dot(wantFingers));
  _b.copy(wantPalm).addScaledVector(wantFingers, -wantPalm.dot(wantFingers));
  if (_a.lengthSq() < 1e-8 || _b.lengthSq() < 1e-8) return out.copy(swing);
  _a.normalize();
  _b.normalize();
  const sin = new Vector3().crossVectors(_a, _b).dot(wantFingers);
  const roll = Math.atan2(sin, _a.dot(_b));
  const rollQ = new Quaternion().setFromAxisAngle(wantFingers, roll);
  return out.copy(rollQ).multiply(swing);
}

// The palm's facing, from the finger direction and the vector across the knuckles (index to little
// finger).
export function palmNormal(side: Side, fingers: Vector3, acrossKnuckles: Vector3): Vector3 {
  const n = new Vector3().crossVectors(fingers, acrossKnuckles).normalize();
  return side === 'left' ? n.negate() : n;
}

export interface SipPlan {
  rest: Vector3;
  mouth: Vector3;
  forward: Vector3;
  up: Vector3;
  height: number;
}

export interface SipFrame {
  /** Where the mug's rim centre is */
  rim: Vector3;
  tilt: number;
  /** 0..1: how raised the mug is (0 = at rest, 1 = at the lips) */
  raise: number;
}

export function ease(t: number): number {
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
}

export const SIP_TIMES = { lift: 1.1, hold: 0.6, lower: 1.1 } as const;
export const SIP_SECONDS = SIP_TIMES.lift + SIP_TIMES.hold + SIP_TIMES.lower;
export const SIP_MUG_IN = 0.25;
export const SIP_START = 0.5;
export const SIP_MUG_OUT = SIP_START + SIP_SECONDS + 0.25;
export const SIP_TILT = (35 * Math.PI) / 180;

export function sipFrame(
  plan: SipPlan,
  t: number,
  out: SipFrame = { rim: new Vector3(), tilt: 0, raise: 0 },
): SipFrame {
  let raise: number;
  if (t < SIP_TIMES.lift) raise = ease(t / SIP_TIMES.lift);
  else if (t < SIP_TIMES.lift + SIP_TIMES.hold) raise = 1;
  else raise = 1 - ease((t - SIP_TIMES.lift - SIP_TIMES.hold) / SIP_TIMES.lower);
  // the arc: the mug swings up and slightly out (away from the body) in the middle of the lift,
  // then in
  const bulge = Math.sin(Math.PI * raise) * 0.045 * plan.height;
  const right = new Vector3().crossVectors(plan.forward, plan.up).normalize();
  out.rim.lerpVectors(plan.rest, plan.mouth, raise);
  out.rim.addScaledVector(right, -bulge * 0.7).addScaledVector(plan.forward, bulge * 0.5);
  // tilt arrives in the last third of the lift
  out.tilt = SIP_TILT * ease((raise - 0.45) / 0.55);
  out.raise = raise;
  return out;
}

export const MOUTH_FROM_HEAD = { up: 0.075, forward: 0.055 } as const;

// On a rig with eye bones (the anime characters
export const MOUTH_BELOW_EYES = 0.4;

export function mouthPosition(
  headBone: Vector3,
  forward: Vector3,
  up: Vector3,
  height: number,
  out = new Vector3(),
  mouthUp = MOUTH_FROM_HEAD.up * height,
): Vector3 {
  return out
    .copy(headBone)
    .addScaledVector(up, mouthUp)
    .addScaledVector(forward, MOUTH_FROM_HEAD.forward * height);
}

export function wristBend(forearm: Vector3, hand: Vector3): number {
  return forearm.angleTo(hand);
}

// The small bounce of a "shake the paper straight" gesture at time t (0..1.2 s)
export const SHAKE_SECONDS = 1.1;
export function shakeGesture(t: number, height: number): { lift: number; tiltDeg: number } {
  if (t < 0 || t > SHAKE_SECONDS) return { lift: 0, tiltDeg: 0 };
  const env = Math.sin((Math.PI * t) / SHAKE_SECONDS);
  const wave = Math.sin(t * 22);
  return { lift: env * wave * 0.012 * height, tiltDeg: env * (6 + wave * 5) };
}

export function pageTurnShift(turn: number, height: number): number {
  return -Math.sin(Math.PI * Math.min(1, Math.max(0, turn))) * 0.05 * height;
}
