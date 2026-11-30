import { Matrix4, Vector3, type Quaternion } from 'three';
import { describe, expect, it } from 'vitest';
import {
  THIGH_RADIUS,
  blendPose,
  droppedOnSeat,
  easeInOut,
  lapPaperPose,
  matrixForPose,
  poseOfMatrix,
  type LegJoints,
} from './ownerLap';

const HEIGHT = 1.495;

function seated(slopeDrop = 0.04, yaw = 0): LegJoints {
  const turn = (v: Vector3): Vector3 => v.applyAxisAngle(new Vector3(0, 1, 0), yaw);
  return {
    hipLeft: turn(new Vector3(0.095, 0.42, -0.104)),
    hipRight: turn(new Vector3(-0.095, 0.42, -0.104)),
    kneeLeft: turn(new Vector3(0.137, 0.42 - slopeDrop, 0.246)),
    kneeRight: turn(new Vector3(-0.137, 0.42 - slopeDrop, 0.246)),
  };
}

const faceNormal = (q: Quaternion): Vector3 => new Vector3(0, 0, 1).applyQuaternion(q);

describe('the owner paper in the lap', () => {
  it('lies flat, face up, whatever the chest does (the pose is made from the legs alone)', () => {
    const pose = lapPaperPose(seated(), HEIGHT);
    expect(pose).not.toBeNull();
    const n = faceNormal(pose!.quaternion);
    expect(n.y).toBeGreaterThan(0.95);
    // the top edge points away from the reader, along the thighs
    const top = new Vector3(0, 1, 0).applyQuaternion(pose!.quaternion);
    expect(top.z).toBeGreaterThan(0.9);
  });

  it('rests on top of the thighs: above the thigh axis by about a thigh radius, half way to the knee', () => {
    const legs = seated();
    const pose = lapPaperPose(legs, HEIGHT)!;
    const hip = legs.hipLeft.clone().add(legs.hipRight).multiplyScalar(0.5);
    const knee = legs.kneeLeft.clone().add(legs.kneeRight).multiplyScalar(0.5);
    const mid = hip.clone().lerp(knee, 0.5);
    expect(pose.position.x).toBeCloseTo(mid.x, 3);
    expect(pose.position.z).toBeGreaterThan(hip.z);
    expect(pose.position.z).toBeLessThan(knee.z);
    const lift = pose.position.y - mid.y;
    expect(lift).toBeGreaterThanOrEqual(HEIGHT * THIGH_RADIUS);
    expect(lift).toBeLessThan(HEIGHT * THIGH_RADIUS * 1.4);
  });

  it('follows a turned avatar and the slope of the legs', () => {
    const yaw = 0.9;
    const pose = lapPaperPose(seated(0.08, yaw), HEIGHT)!;
    const top = new Vector3(0, 1, 0).applyQuaternion(pose.quaternion);
    // facing along (sin yaw, cos yaw): the top edge points that way and slopes down with the knees
    expect(Math.abs(Math.atan2(top.x, top.z) - yaw)).toBeLessThan(0.3); // a casual twist off square
    expect(top.y).toBeLessThan(0);
    expect(faceNormal(pose.quaternion).y).toBeGreaterThan(0.9);
  });

  it('scales the paper to the character', () => {
    expect(lapPaperPose(seated(), HEIGHT)!.scale).toBeCloseTo(HEIGHT / 1.625, 5);
  });

  it('is null for legs that have collapsed to a point', () => {
    const p = new Vector3(0, 0.4, 0);
    expect(lapPaperPose({ hipLeft: p, hipRight: p, kneeLeft: p, kneeRight: p }, HEIGHT)).toBeNull();
  });

  it('is dropped onto the beanbag lower than the lap, in the same place across', () => {
    const lap = lapPaperPose(seated(), HEIGHT)!;
    const dropped = droppedOnSeat(lap, HEIGHT);
    expect(dropped.position.y).toBeLessThan(lap.position.y - HEIGHT * THIGH_RADIUS * 0.3);
    expect(dropped.position.x).toBeCloseTo(lap.position.x, 5);
    expect(dropped.position.z).toBeCloseTo(lap.position.z, 5);
  });

  it('glides between two poses without a jump and ends exactly on the target', () => {
    const a = lapPaperPose(seated(), HEIGHT)!;
    const b = droppedOnSeat(a, HEIGHT);
    expect(blendPose(a, b, 0).position.distanceTo(a.position)).toBeLessThan(1e-9);
    expect(blendPose(a, b, 1).position.distanceTo(b.position)).toBeLessThan(1e-9);
    const mid = blendPose(a, b, easeInOut(0.5));
    expect(mid.position.y).toBeCloseTo((a.position.y + b.position.y) / 2, 5);
  });

  it('round-trips a pose through a parent matrix', () => {
    const pose = lapPaperPose(seated(), HEIGHT)!;
    const parent = new Matrix4()
      .makeTranslation(3, 0, -2)
      .multiply(new Matrix4().makeRotationY(1.1));
    const local = matrixForPose(pose, parent);
    const back = poseOfMatrix(parent.clone().multiply(local));
    expect(back.position.distanceTo(pose.position)).toBeLessThan(1e-6);
    expect(back.scale).toBeCloseTo(pose.scale, 6);
  });
});
