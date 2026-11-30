import { Matrix4, Quaternion, Vector3 } from 'three';

export type Side = 'left' | 'right';
export type Vec3 = readonly [number, number, number];

/** Where something is: a position and an orientation (world space unless a function says otherwise) */
export interface Placement {
  position: Vector3;
  quaternion: Quaternion;
}

export function placement(): Placement {
  return { position: new Vector3(), quaternion: new Quaternion() };
}

export interface BodyFrame {
  forward: Vector3;
  left: Vector3;
  up: Vector3;
}

export const PALM = 0.06;

export const BLEND_SECONDS = 0.3;

const _a = new Vector3();
const _b = new Vector3();
const _c = new Vector3();
const _m = new Matrix4();
const _q = new Quaternion();
const _q2 = new Quaternion();

const smooth01 = (x: number): number => {
  const k = Math.min(1, Math.max(0, x));
  return k * k * (3 - 2 * k);
};

// 0 -> 1 over `seconds` (eased): how far a blend that started `age` seconds ago has come.
export function blendWeight(age: number, seconds = BLEND_SECONDS): number {
  return seconds <= 0 ? 1 : smooth01(age / seconds);
}

/** 1 -> 0 over `seconds` (eased): `left` seconds before the end of a blend-out */
export function blendOutWeight(left: number, seconds = BLEND_SECONDS): number {
  return seconds <= 0 ? 0 : smooth01(left / seconds);
}

/** The world position of a point given in a placement's own frame */
export function gripWorld(at: Placement, local: Vec3, out = new Vector3()): Vector3 {
  return out.set(local[0], local[1], local[2]).applyQuaternion(at.quaternion).add(at.position);
}

export function wristTarget(
  grip: Vector3,
  shoulder: Vector3,
  palm = PALM,
  out = new Vector3(),
): Vector3 {
  _a.copy(grip).sub(shoulder);
  const d = _a.length();
  if (d < 1e-6) return out.copy(grip);
  return out.copy(grip).addScaledVector(_a, -Math.min(palm, d * 0.5) / d);
}

// Where the palm's middle is, from the wrist and the elbow: the wrist plus `palm` along the
// forearm.
export function palmPoint(
  wrist: Vector3,
  elbow: Vector3,
  palm = PALM,
  out = new Vector3(),
): Vector3 {
  _a.copy(wrist).sub(elbow);
  const d = _a.length();
  if (d < 1e-6) return out.copy(wrist);
  return out.copy(wrist).addScaledVector(_a, palm / d);
}

export function frameQuaternion(
  finger: Vector3,
  back: Vector3,
  out = new Quaternion(),
): Quaternion {
  const x = _a.copy(finger).normalize();
  const y = _b.copy(back).addScaledVector(x, -back.dot(x));
  if (y.lengthSq() < 1e-8) y.set(0, 1, 0).addScaledVector(x, -x.y);
  if (y.lengthSq() < 1e-8) y.set(0, 0, 1);
  y.normalize();
  const z = _c.crossVectors(x, y);
  return out.setFromRotationMatrix(_m.makeBasis(x, y, z));
}

/** The rotation that takes the hand frame (`fromFinger`, `fromBack`) onto (`toFinger`, `toBack`) */
export function turnBetween(
  fromFinger: Vector3,
  fromBack: Vector3,
  toFinger: Vector3,
  toBack: Vector3,
  out = new Quaternion(),
): Quaternion {
  frameQuaternion(fromFinger, fromBack, _q);
  frameQuaternion(toFinger, toBack, _q2);
  return out.copy(_q2).multiply(_q.invert());
}

export function handFrameFromKnuckles(
  side: Side,
  wrist: Vector3,
  middle: Vector3,
  index: Vector3,
  little: Vector3,
): { finger: Vector3; back: Vector3 } {
  const finger = new Vector3().subVectors(middle, wrist).normalize();
  const across = new Vector3().subVectors(index, little).normalize();
  const back = (
    side === 'left' ? across.clone().cross(finger) : finger.clone().cross(across)
  ).normalize();
  return { finger, back };
}

export function placeFromTwoGrips(
  palmLeft: Vector3,
  palmRight: Vector3,
  gripLeft: Vec3,
  gripRight: Vec3,
  upHint: Vector3,
  out: Placement,
): Placement {
  const local = new Vector3(
    gripLeft[0] - gripRight[0],
    gripLeft[1] - gripRight[1],
    gripLeft[2] - gripRight[2],
  );
  const world = new Vector3().subVectors(palmLeft, palmRight);
  if (local.lengthSq() < 1e-10 || world.lengthSq() < 1e-10) {
    out.position.copy(palmLeft).add(palmRight).multiplyScalar(0.5);
    return out;
  }
  local.normalize();
  world.normalize();
  const swing = new Quaternion().setFromUnitVectors(local, world);
  // Roll about the palms' line until the prop's up leans to the hint.
  const up = new Vector3(0, 1, 0).applyQuaternion(swing);
  const want = new Vector3().copy(upHint).addScaledVector(world, -upHint.dot(world));
  if (want.lengthSq() > 1e-8) {
    want.normalize();
    const cross = new Vector3().crossVectors(up, want);
    const angle = Math.atan2(cross.dot(world), up.dot(want));
    swing.premultiply(new Quaternion().setFromAxisAngle(world, angle));
  }
  out.quaternion.copy(swing);
  const mid = new Vector3(
    (gripLeft[0] + gripRight[0]) / 2,
    (gripLeft[1] + gripRight[1]) / 2,
    (gripLeft[2] + gripRight[2]) / 2,
  ).applyQuaternion(swing);
  out.position.copy(palmLeft).add(palmRight).multiplyScalar(0.5).sub(mid);
  return out;
}

// A prop held with one hand: keep the wanted orientation and put the grip point (prop frame) in the
// palm
export function placeFromOneGrip(
  palm: Vector3,
  grip: Vec3,
  quaternion: Quaternion,
  out: Placement,
): Placement {
  out.quaternion.copy(quaternion);
  out.position.copy(palm).sub(_a.set(grip[0], grip[1], grip[2]).applyQuaternion(quaternion));
  return out;
}

/** Blend two placements (a eased by `k`): position by lerp, orientation by slerp */
export function blendPlacement(
  a: Placement,
  b: Placement,
  k: number,
  out: Placement = placement(),
): Placement {
  out.position.lerpVectors(a.position, b.position, k);
  out.quaternion.slerpQuaternions(a.quaternion, b.quaternion, k);
  return out;
}

export function elbowPole(
  side: Side,
  frame: BodyFrame,
  out = new Vector3(),
  outward = 0.5,
  back = 0.25,
): Vector3 {
  const s = side === 'left' ? 1 : -1;
  return out
    .set(0, 0, 0)
    .addScaledVector(frame.up, -1)
    .addScaledVector(frame.left, s * outward)
    .addScaledVector(frame.forward, -back);
}

/** A body frame from a yaw (radians, about +y; 0 faces +z) */
export function bodyFrameFromYaw(yaw: number): BodyFrame {
  const s = Math.sin(yaw);
  const c = Math.cos(yaw);
  return {
    forward: new Vector3(s, 0, c),
    left: new Vector3(c, 0, -s),
    up: new Vector3(0, 1, 0),
  };
}

export function inBodyFrame(
  origin: Vector3,
  frame: BodyFrame,
  x: number,
  y: number,
  z: number,
  out = new Vector3(),
): Vector3 {
  return out
    .copy(origin)
    .addScaledVector(frame.left, x)
    .addScaledVector(frame.up, y)
    .addScaledVector(frame.forward, z);
}

export function bodyQuaternion(frame: BodyFrame, out = new Quaternion()): Quaternion {
  return out.setFromRotationMatrix(_m.makeBasis(frame.left, frame.up, frame.forward));
}

export function heldOrientation(
  frame: BodyFrame,
  pitch: number,
  roll = 0,
  yaw = 0,
  out = new Quaternion(),
): Quaternion {
  bodyQuaternion(frame, out);
  out.multiply(_q.setFromAxisAngle(_a.set(1, 0, 0), -pitch));
  if (roll) out.multiply(_q.setFromAxisAngle(_a.set(0, 0, 1), roll));
  if (yaw) out.premultiply(_q.setFromAxisAngle(_a.set(0, 1, 0), yaw));
  return out;
}

const _pos = new Vector3();
const _pq = new Quaternion();

export function applyWorldPlacement(
  object: { parent: { matrixWorld: Matrix4 } | null; position: Vector3; quaternion: Quaternion },
  at: Placement,
): void {
  const parent = object.parent;
  if (!parent) {
    object.position.copy(at.position);
    object.quaternion.copy(at.quaternion);
    return;
  }
  _m.copy(parent.matrixWorld).invert();
  object.position.copy(_pos.copy(at.position).applyMatrix4(_m));
  parent.matrixWorld.decompose(_a, _pq, _b);
  object.quaternion.copy(_pq.invert().multiply(at.quaternion));
}

// An object's world placement (matrices must be current).
export function worldPlacementOf(
  object: { matrixWorld: Matrix4 },
  out: Placement = placement(),
): Placement {
  object.matrixWorld.decompose(out.position, out.quaternion, _a);
  return out;
}

export function lookAlong(direction: Vector3, upHint: Vector3, out = new Quaternion()): Quaternion {
  const z = _a.copy(direction).normalize();
  const x = _b.crossVectors(upHint, z);
  if (x.lengthSq() < 1e-8) x.set(1, 0, 0);
  x.normalize();
  const y = _c.crossVectors(z, x);
  return out.setFromRotationMatrix(_m.makeBasis(x, y, z));
}
