// The pure grip and hand math (fix2)

import { describe, expect, it } from 'vitest';
import { Euler, Object3D, Quaternion, Vector3 } from 'three';
import { reachWith } from '../../office/character/reachIk';
import {
  PALM,
  applyWorldPlacement,
  blendOutWeight,
  blendPlacement,
  blendWeight,
  bodyFrameFromYaw,
  elbowPole,
  frameQuaternion,
  gripWorld,
  handFrameFromKnuckles,
  heldOrientation,
  inBodyFrame,
  lookAlong,
  palmPoint,
  placeFromOneGrip,
  placeFromTwoGrips,
  placement,
  turnBetween,
  wristTarget,
} from './grip';

const near = (a: Vector3, b: Vector3, eps = 1e-5): void => {
  expect(a.distanceTo(b)).toBeLessThan(eps);
};

describe('blends', () => {
  it('ease from 0 to 1 over the blend time and back', () => {
    expect(blendWeight(0)).toBe(0);
    expect(blendWeight(0.3)).toBe(1);
    expect(blendWeight(1)).toBe(1);
    expect(blendWeight(0.15)).toBeCloseTo(0.5, 5);
    let last = -1;
    for (let t = 0; t <= 0.3; t += 0.03) {
      const w = blendWeight(t);
      expect(w).toBeGreaterThanOrEqual(last);
      last = w;
    }
    expect(blendOutWeight(0.3)).toBe(1);
    expect(blendOutWeight(0)).toBe(0);
    expect(blendWeight(0.1, 0)).toBe(1);
  });
});

describe('grip points', () => {
  it('puts a prop-local point in the world', () => {
    const at = placement();
    at.position.set(1, 2, 3);
    at.quaternion.setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 2);
    // the prop's +z points along world +x after a quarter turn about y
    near(gripWorld(at, [0, 0, 1]), new Vector3(2, 2, 3));
    near(gripWorld(at, [1, 0, 0]), new Vector3(1, 2, 2));
  });

  it('backs the wrist off the grip toward the shoulder by the palm length', () => {
    const shoulder = new Vector3(0, 1.3, 0);
    const grip = new Vector3(0, 1.3, 0.6);
    const wrist = wristTarget(grip, shoulder);
    near(wrist, new Vector3(0, 1.3, 0.6 - PALM));
    // the palm is back at the grip when measured from the elbow: wrist + palm along the forearm
    near(palmPoint(wrist, new Vector3(0, 1.3, 0.3)), grip);
    // a grip right at the shoulder never pushes the wrist behind it
    const close = wristTarget(new Vector3(0, 1.3, 0.05), shoulder);
    expect(close.z).toBeGreaterThan(0);
  });
});

describe('hand frames', () => {
  it('reads the back of the hand from the knuckles, left and right', () => {
    // T-pose, facing +z, left arm out along +x, palm down (back of the hand up), thumb side (index)
    // toward +z
    const left = handFrameFromKnuckles(
      'left',
      new Vector3(0.6, 1.4, 0),
      new Vector3(0.7, 1.4, 0),
      new Vector3(0.7, 1.4, 0.02),
      new Vector3(0.7, 1.4, -0.02),
    );
    near(left.finger, new Vector3(1, 0, 0));
    near(left.back, new Vector3(0, 1, 0));
    const right = handFrameFromKnuckles(
      'right',
      new Vector3(-0.6, 1.4, 0),
      new Vector3(-0.7, 1.4, 0),
      new Vector3(-0.7, 1.4, 0.02),
      new Vector3(-0.7, 1.4, -0.02),
    );
    near(right.finger, new Vector3(-1, 0, 0));
    near(right.back, new Vector3(0, 1, 0));
  });

  it('builds an orthonormal frame from a finger and a back direction, and turns one hand frame onto another', () => {
    const q = frameQuaternion(new Vector3(0, 0, 1), new Vector3(0, 1, 0.3));
    near(new Vector3(1, 0, 0).applyQuaternion(q), new Vector3(0, 0, 1));
    near(new Vector3(0, 1, 0).applyQuaternion(q), new Vector3(0, 1, 0));
    const turn = turnBetween(
      new Vector3(1, 0, 0),
      new Vector3(0, 1, 0),
      new Vector3(0, 0, 1),
      new Vector3(0, 1, 0),
    );
    near(new Vector3(1, 0, 0).applyQuaternion(turn), new Vector3(0, 0, 1));
    near(new Vector3(0, 1, 0).applyQuaternion(turn), new Vector3(0, 1, 0));
  });
});

describe('placing a prop from the palms', () => {
  it('two hands: both grips land in the palms and the prop leans toward the up hint', () => {
    // a controller: left grip at +x, right grip at -x, 11 cm apart
    const gripL = [0.055, 0, -0.04] as const;
    const gripR = [-0.055, 0, -0.04] as const;
    const palmL = new Vector3(0.2, 1.0, 0.3);
    const palmR = new Vector3(0.09, 1.0, 0.3);
    const out = placement();
    placeFromTwoGrips(palmL, palmR, gripL, gripR, new Vector3(0, 1, 0), out);
    near(gripWorld(out, gripL), palmL, 1e-4);
    near(gripWorld(out, gripR), palmR, 1e-4);
    // its up stays up
    near(new Vector3(0, 1, 0).applyQuaternion(out.quaternion), new Vector3(0, 1, 0), 1e-4);
    // tipped hint: the prop rolls about the palms' line toward it
    const tilted = new Vector3(0, 1, -1).normalize();
    placeFromTwoGrips(palmL, palmR, gripL, gripR, tilted, out);
    near(new Vector3(0, 1, 0).applyQuaternion(out.quaternion), tilted, 1e-4);
    near(gripWorld(out, gripL), palmL, 1e-4);
  });

  it('two hands that are not as far apart as the grips still hold the prop between them', () => {
    const out = placement();
    placeFromTwoGrips(
      new Vector3(0.05, 1, 0),
      new Vector3(-0.05, 1, 0),
      [0.075, 0, 0],
      [-0.075, 0, 0],
      new Vector3(0, 1, 0),
      out,
    );
    // the middle of the grips is at the middle of the palms
    near(gripWorld(out, [0, 0, 0]), new Vector3(0, 1, 0), 1e-4);
  });

  it('one hand: keeps the wanted orientation and puts the grip in the palm', () => {
    const q = new Quaternion().setFromEuler(new Euler(0.3, 0.7, 0));
    const out = placement();
    const palm = new Vector3(0.4, 1.1, 0.5);
    placeFromOneGrip(palm, [0, 0.19, -0.09], q, out);
    near(gripWorld(out, [0, 0.19, -0.09]), palm, 1e-5);
    expect(out.quaternion.angleTo(q)).toBeLessThan(1e-6);
  });

  it('blends two placements', () => {
    const a = placement();
    const b = placement();
    b.position.set(2, 0, 0);
    b.quaternion.setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 2);
    const mid = blendPlacement(a, b, 0.5);
    near(mid.position, new Vector3(1, 0, 0));
    expect(mid.quaternion.angleTo(a.quaternion)).toBeCloseTo(Math.PI / 4, 5);
  });
});

describe('body frames and held orientations', () => {
  it('a yaw gives forward, left and up (left is +x when facing +z)', () => {
    const f = bodyFrameFromYaw(0);
    near(f.forward, new Vector3(0, 0, 1));
    near(f.left, new Vector3(1, 0, 0));
    const g = bodyFrameFromYaw(Math.PI);
    near(g.forward, new Vector3(0, 0, -1));
    near(g.left, new Vector3(-1, 0, 0));
    near(inBodyFrame(new Vector3(1, 1, 1), g, 0.5, 0.2, 0.3), new Vector3(0.5, 1.2, 0.7));
  });

  it('tips a held prop so its top turns toward the person with a positive pitch', () => {
    const f = bodyFrameFromYaw(0);
    const flat = heldOrientation(f, 0);
    near(new Vector3(0, 1, 0).applyQuaternion(flat), new Vector3(0, 1, 0));
    near(new Vector3(0, 0, 1).applyQuaternion(flat), new Vector3(0, 0, 1));
    const tipped = heldOrientation(f, 0.6);
    const normal = new Vector3(0, 1, 0).applyQuaternion(tipped);
    expect(normal.z).toBeLessThan(-0.5); // toward the person (behind its front)
    expect(normal.y).toBeGreaterThan(0.5);
    // a quarter turn makes the prop's z axis point up (a cue standing on the floor)
    near(
      new Vector3(0, 0, 1).applyQuaternion(heldOrientation(f, Math.PI / 2)),
      new Vector3(0, 1, 0),
    );
  });

  it('lays a prop along a line with its y toward the hint', () => {
    const q = lookAlong(new Vector3(1, 0, 0), new Vector3(0, 1, 0));
    near(new Vector3(0, 0, 1).applyQuaternion(q), new Vector3(1, 0, 0));
    near(new Vector3(0, 1, 0).applyQuaternion(q), new Vector3(0, 1, 0));
  });

  it('puts the elbows down, out and back', () => {
    const f = bodyFrameFromYaw(0);
    const l = elbowPole('left', f);
    const r = elbowPole('right', f);
    expect(l.y).toBeLessThan(0);
    expect(l.x).toBeGreaterThan(0); // the left side is +x
    expect(r.x).toBeLessThan(0);
    expect(l.z).toBeLessThan(0);
  });
});

describe('world placements under a parent', () => {
  it('computes the local transform that puts an object at a world placement', () => {
    const parent = new Object3D();
    parent.position.set(10, 0, 5);
    parent.rotation.y = Math.PI / 2;
    parent.updateMatrixWorld(true);
    const child = new Object3D();
    parent.add(child);
    const at = placement();
    at.position.set(11, 1, 5);
    at.quaternion.setFromAxisAngle(new Vector3(0, 1, 0), Math.PI);
    applyWorldPlacement(child, at);
    child.updateMatrixWorld(true);
    near(child.getWorldPosition(new Vector3()), at.position, 1e-5);
    expect(child.getWorldQuaternion(new Quaternion()).angleTo(at.quaternion)).toBeLessThan(1e-5);
  });
});

describe('the two-bone arm solve those targets feed', () => {
  function arm() {
    const upper = new Object3D();
    const lower = new Object3D();
    const hand = new Object3D();
    upper.add(lower);
    lower.add(hand);
    lower.position.set(0.3, 0, 0);
    hand.position.set(0.27, 0, 0);
    const root = new Object3D();
    root.add(upper);
    root.updateMatrixWorld(true);
    return { upper, lower, hand, root };
  }

  it('lands the wrist on a reachable target, keeping the bone lengths', () => {
    const a = arm();
    const target = new Vector3(0.3, -0.25, 0.25);
    const result = reachWith(a, target, new Vector3(0, -1, 0), 1);
    expect(result.stretched).toBe(false);
    near(a.hand.getWorldPosition(new Vector3()), target, 2e-3);
    expect(a.lower.getWorldPosition(new Vector3()).length()).toBeCloseTo(0.3, 4);
    expect(
      a.lower.getWorldPosition(new Vector3()).distanceTo(a.hand.getWorldPosition(new Vector3())),
    ).toBeCloseTo(0.27, 4);
  });

  it('points the elbow toward the pole', () => {
    const down = arm();
    reachWith(down, new Vector3(0.35, 0, 0.3), new Vector3(0, -1, 0), 1);
    const up = arm();
    reachWith(up, new Vector3(0.35, 0, 0.3), new Vector3(0, 1, 0), 1);
    expect(down.lower.getWorldPosition(new Vector3()).y).toBeLessThan(-0.05);
    expect(up.lower.getWorldPosition(new Vector3()).y).toBeGreaterThan(0.05);
  });

  it('stretches toward a target that is too far, and blends from the pose by weight', () => {
    const a = arm();
    const far = new Vector3(0, 1.5, 0);
    expect(reachWith(a, far, new Vector3(0, -1, 0), 1).stretched).toBe(true);
    const b = arm();
    const before = b.hand.getWorldPosition(new Vector3());
    reachWith(b, new Vector3(0.3, -0.25, 0.25), new Vector3(0, -1, 0), 0);
    near(b.hand.getWorldPosition(new Vector3()), before);
  });
});
