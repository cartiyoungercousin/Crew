import { Quaternion, Vector3, type Object3D } from 'three';

export interface ArmChain {
  upper: Object3D;
  lower: Object3D;
  hand: Object3D;
}

const _s = new Vector3();
const _e = new Vector3();
const _w = new Vector3();
const _n = new Vector3();
const _p = new Vector3();
const _newE = new Vector3();
const _newW = new Vector3();
const _a = new Vector3();
const _b = new Vector3();
const _delta = new Quaternion();
const _world = new Quaternion();
const _parent = new Quaternion();
const _id = new Quaternion();

export function turnBone(bone: Object3D, delta: Quaternion, weight: number): void {
  _delta.copy(_id.identity()).slerp(delta, weight);
  bone.getWorldQuaternion(_world);
  if (bone.parent) bone.parent.getWorldQuaternion(_parent);
  else _parent.identity();
  _world.premultiply(_delta);
  bone.quaternion.copy(_parent.invert().multiply(_world));
  bone.updateMatrixWorld(true);
}

export interface ReachResult {
  /** Distance from the wrist to the target after solving (0 = reached) */
  error: number;
  stretched: boolean;
}

export function reachWith(
  arm: ArmChain,
  target: Vector3,
  pole: Vector3,
  weight: number,
): ReachResult {
  if (weight <= 0.001) return { error: 0, stretched: false };
  arm.upper.getWorldPosition(_s);
  arm.lower.getWorldPosition(_e);
  arm.hand.getWorldPosition(_w);
  const l1 = _s.distanceTo(_e);
  const l2 = _e.distanceTo(_w);
  _n.copy(target).sub(_s);
  const dist = _n.length();
  if (dist < 1e-5 || l1 < 1e-5 || l2 < 1e-5) return { error: 0, stretched: false };
  _n.divideScalar(dist);
  const maxReach = (l1 + l2) * 0.997;
  const minReach = Math.abs(l1 - l2) * 1.02 + 1e-3;
  const d = Math.min(maxReach, Math.max(minReach, dist));

  // Elbow: on the circle of points l1 from the shoulder and l2 from the wrist target, on the side
  // of the pole
  const along = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const height = Math.sqrt(Math.max(0, l1 * l1 - along * along));
  _p.copy(pole).addScaledVector(_n, -pole.dot(_n));
  if (_p.lengthSq() < 1e-8) _p.set(0, -1, 0).addScaledVector(_n, _n.y);
  _p.normalize();
  _newE.copy(_s).addScaledVector(_n, along).addScaledVector(_p, height);
  _newW.copy(_s).addScaledVector(_n, d);

  // Upper arm: swing S->E onto S->newE
  _a.copy(_e).sub(_s).normalize();
  _b.copy(_newE).sub(_s).normalize();
  turnBone(arm.upper, _delta.setFromUnitVectors(_a, _b).clone(), weight);

  // Forearm: swing E->W (with the upper arm turned) onto E->newW.
  arm.lower.getWorldPosition(_e);
  arm.hand.getWorldPosition(_w);
  _a.copy(_w).sub(_e).normalize();
  _newE.copy(_e);
  _b.copy(_newW).sub(_newE).normalize();
  turnBone(arm.lower, _delta.setFromUnitVectors(_a, _b).clone(), weight);

  arm.hand.getWorldPosition(_w);
  return { error: _w.distanceTo(target), stretched: dist > maxReach };
}
