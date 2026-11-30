// Where the user's newspaper lies when it is not in the hands

import { Matrix4, Quaternion, Vector3 } from 'three';
import { REFERENCE_HEIGHT } from './heldItems';

export interface WorldPose {
  position: Vector3;
  quaternion: Quaternion;
  scale: number;
}

/** The leg joints of a seated person, in world units */
export interface LegJoints {
  hipLeft: Vector3;
  hipRight: Vector3;
  kneeLeft: Vector3;
  kneeRight: Vector3;
}

// The thigh's radius as a fraction of the standing height (the seat metrics use the same figure).
export const THIGH_RADIUS = 0.042;
const LAP_CLEARANCE = 0.004;
const LAP_TWIST = 0.2;
// where along the thigh (hip 0, knee 1) the middle of the sheet lies.
const LAP_ALONG = 0.5;

const UP = new Vector3(0, 1, 0);

export function lapPaperPose(legs: LegJoints, height: number): WorldPose | null {
  const hip = legs.hipLeft.clone().add(legs.hipRight).multiplyScalar(0.5);
  const knee = legs.kneeLeft.clone().add(legs.kneeRight).multiplyScalar(0.5);
  const axis = knee.clone().sub(hip);
  if (axis.lengthSq() < 1e-8) return null;
  axis.normalize();
  // the sheet's face normal: as close to straight up as the thigh axis allows
  const normal = UP.clone().addScaledVector(axis, -UP.dot(axis));
  if (normal.lengthSq() < 1e-6) return null;
  normal.normalize();
  const lift = height * (THIGH_RADIUS + LAP_CLEARANCE);
  const position = hip.clone().lerp(knee, LAP_ALONG).addScaledVector(normal, lift);
  const y = axis.clone();
  const z = normal.clone();
  const x = new Vector3().crossVectors(y, z).normalize();
  const basis = new Matrix4().makeBasis(x, y, z);
  const quaternion = new Quaternion().setFromRotationMatrix(basis);
  // a casual twist about the face normal
  quaternion.premultiply(new Quaternion().setFromAxisAngle(normal, LAP_TWIST));
  return { position, quaternion, scale: height / REFERENCE_HEIGHT };
}

/** The paper left on the beanbag when the avatar gets up */
export function droppedOnSeat(lap: WorldPose, height: number): WorldPose {
  const down = new Vector3(0, -height * (0.4 * THIGH_RADIUS), 0);
  return {
    position: lap.position.clone().add(down),
    quaternion: lap.quaternion.clone(),
    scale: lap.scale,
  };
}

export function easeInOut(t: number): number {
  const k = Math.min(1, Math.max(0, t));
  return k * k * (3 - 2 * k);
}

export function blendPose(from: WorldPose, to: WorldPose, t: number): WorldPose {
  return {
    position: from.position.clone().lerp(to.position, t),
    quaternion: from.quaternion.clone().slerp(to.quaternion, t),
    scale: from.scale + (to.scale - from.scale) * t,
  };
}

export function poseOfMatrix(m: Matrix4): WorldPose {
  const position = new Vector3();
  const quaternion = new Quaternion();
  const scale = new Vector3();
  m.decompose(position, quaternion, scale);
  return { position, quaternion, scale: scale.x };
}

// The matrix that puts an object at a world pose, expressed in its parent's space (`parentWorld`
// null
export function matrixForPose(pose: WorldPose, parentWorld: Matrix4 | null): Matrix4 {
  const m = new Matrix4().compose(
    pose.position,
    pose.quaternion,
    new Vector3(pose.scale, pose.scale, pose.scale),
  );
  if (parentWorld) m.premultiply(parentWorld.clone().invert());
  return m;
}
