import { Group, Object3D, Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import type { CharacterRig } from '../character/CharacterRig';
import { HeldGrip } from './heldGrip';
import {
  MOUTH_FROM_HEAD,
  PALM_OFFSET,
  PAPER,
  REFERENCE_HEIGHT,
  SIP_SECONDS,
  SIP_TILT,
  SIP_TIMES,
  edgeGripAxes,
  handTurn,
  mouthPosition,
  pageTurnShift,
  paperGrips,
  paperPose,
  palmNormal,
  panelBend,
  shakeGesture,
  sipFrame,
  wristTarget,
  type BodyFrame,
  type SipPlan,
  paperReach,
} from './heldItems';

const UP = new Vector3(0, 1, 0);
const body = (height = 1.625, yaw = 0, lean = 0): BodyFrame => ({
  chest: new Vector3(1, 0.7 * height, 2),
  up: new Vector3(0, Math.cos(lean), -Math.sin(lean)).applyAxisAngle(UP, yaw),
  forward: new Vector3(Math.sin(yaw), 0, Math.cos(yaw)),
  height,
});
const deg = (r: number): number => (r * 180) / Math.PI;

describe('paper pose', () => {
  it('hangs in front of the chest at chest-to-chin height, facing the reader', () => {
    for (const height of [1.2, 1.625, 2]) {
      const b = body(height);
      const pose = paperPose(b);
      const rel = pose.center.clone().sub(b.chest);
      // forward by 0.15 H, a little above the chest (0.02 H)
      expect(rel.dot(b.forward)).toBeCloseTo(0.15 * height, 6);
      expect(rel.y).toBeCloseTo(0.02 * height, 6);
      // the front of the paper faces the reader: its normal points back toward the character
      expect(pose.axes.z.dot(b.forward)).toBeLessThan(0);
      // x is the reader's right
      expect(pose.axes.x.dot(new Vector3().crossVectors(b.forward, UP))).toBeCloseTo(1, 6);
    }
  });

  it('leans its top back about 20 degrees from the vertical, whatever the torso does', () => {
    for (const lean of [0, 0.4, -0.2]) {
      const pose = paperPose(body(1.625, 0.7, lean));
      const angle = deg(pose.axes.y.angleTo(UP));
      expect(angle).toBeCloseTo(PAPER.tiltBackDeg, 4);
      // the top leans away from the reader (toward where the character faces)
      expect(pose.axes.y.dot(new Vector3(Math.sin(0.7), 0, Math.cos(0.7)))).toBeGreaterThan(0);
    }
  });

  it('is a proper right-handed frame', () => {
    const { axes, quaternion } = paperPose(body(1.4, 2.1, 0.3));
    expect(axes.x.dot(axes.y)).toBeCloseTo(0, 8);
    expect(axes.x.clone().cross(axes.y).dot(axes.z)).toBeCloseTo(1, 8);
    expect(new Vector3(1, 0, 0).applyQuaternion(quaternion).distanceTo(axes.x)).toBeLessThan(1e-8);
  });

  it('comes down when lowered, and a shake rocks and lifts it', () => {
    const b = body();
    const base = paperPose(b);
    expect(paperPose(b, PAPER, { lower: 1 }).center.y).toBeLessThan(base.center.y);
    expect(paperPose(b, PAPER, { lift: 0.01 }).center.y).toBeCloseTo(base.center.y + 0.01, 8);
    const rocked = paperPose(b, PAPER, { tiltExtraDeg: 8 });
    expect(deg(rocked.axes.y.angleTo(UP))).toBeCloseTo(PAPER.tiltBackDeg + 8, 4);
  });
});

describe('paper grips', () => {
  it('puts one grip on each side edge, mirrored about the crease, level with each other', () => {
    for (const height of [1.2, 1.625, 1.9]) {
      const b = body(height);
      const pose = paperPose(b);
      const g = paperGrips(pose, height);
      const k = height / REFERENCE_HEIGHT;
      const across = g.right.clone().sub(g.left);
      // the right grip is on the reader's right
      expect(across.dot(pose.axes.x)).toBeGreaterThan(0);
      // each grip is half the (bent) width from the middle along x
      const half = (PAPER.width * k) / 2;
      expect(g.right.clone().sub(pose.center).dot(pose.axes.x)).toBeCloseTo(
        half * Math.cos(panelBend()),
        6,
      );
      expect(g.left.clone().sub(pose.center).dot(pose.axes.x)).toBeCloseTo(
        -half * Math.cos(panelBend()),
        6,
      );
      // same height as each other and the same distance from the middle
      expect(g.left.y).toBeCloseTo(g.right.y, 6);
      expect(g.left.distanceTo(pose.center)).toBeCloseTo(g.right.distanceTo(pose.center), 6);
    }
  });

  it('is V-folded: the edges sit nearer the reader than the crease, by half the width times sin(10 deg)', () => {
    const pose = paperPose(body());
    const g = paperGrips(pose, 1.625);
    const half = PAPER.width / 2;
    for (const side of ['left', 'right'] as const) {
      const towardReader = g[side].clone().sub(pose.center).dot(pose.axes.z);
      expect(towardReader).toBeCloseTo(half * Math.sin(panelBend()), 6);
      expect(towardReader).toBeGreaterThan(0.02);
    }
    expect(deg(panelBend())).toBeCloseTo(180 - PAPER.foldAngleDeg, 8);
    expect(PAPER.foldAngleDeg).toBe(160);
  });

  it('narrows with a fold, and the paper is 2 mm thin', () => {
    const pose = paperPose(body());
    const open = paperGrips(pose, 1.625, PAPER, 1);
    const folded = paperGrips(pose, 1.625, PAPER, 0.5);
    expect(folded.right.distanceTo(folded.left)).toBeCloseTo(
      open.right.distanceTo(open.left) / 2,
      6,
    );
    expect(PAPER.thickness).toBeCloseTo(0.002, 8);
  });
});

describe('hand grip math', () => {
  it('puts the wrist a palm-length behind the grip along the fingers', () => {
    const grip = new Vector3(0.2, 1.1, 0.4);
    const fingers = new Vector3(0, 0.3, 1).normalize();
    const wrist = wristTarget(grip, fingers, 1.6);
    expect(wrist.distanceTo(grip)).toBeCloseTo(PALM_OFFSET * 1.6, 8);
    expect(grip.clone().sub(wrist).normalize().distanceTo(fingers)).toBeLessThan(1e-8);
  });

  it('reads the palm normal the same way for both hands (T-pose: palms down)', () => {
    // left hand: fingers +X, index on the +Z side, little finger on -Z
    const left = palmNormal('left', new Vector3(1, 0, 0), new Vector3(0, 0, -1));
    expect(left.distanceTo(new Vector3(0, -1, 0))).toBeLessThan(1e-8);
    const right = palmNormal('right', new Vector3(-1, 0, 0), new Vector3(0, 0, -1));
    expect(right.distanceTo(new Vector3(0, -1, 0))).toBeLessThan(1e-8);
  });

  it('turns a hand to wrap an edge: fingers forward, palms toward each other, thumbs up', () => {
    const b = body(1.625, 1.1);
    const l = edgeGripAxes('left', b);
    const r = edgeGripAxes('right', b);
    expect(l.palm.dot(r.palm)).toBeCloseTo(-1, 8); // facing each other
    expect(l.fingers.dot(b.forward)).toBeGreaterThan(0.9);
    expect(l.fingers.dot(r.fingers)).toBeCloseTo(1, 8);
    // the left hand's palm faces the character's right (toward the middle of the paper)
    expect(l.palm.dot(new Vector3().crossVectors(b.forward, UP))).toBeCloseTo(1, 8);
  });

  it('handTurn maps the current fingers and palm onto the wanted ones', () => {
    const cases = [
      [new Vector3(1, 0, 0), new Vector3(0, -1, 0), new Vector3(0, 0.2, 1), new Vector3(1, 0, 0.1)],
      [
        new Vector3(-1, 0, 0),
        new Vector3(0, -1, 0),
        new Vector3(0.3, 0.1, 1),
        new Vector3(-1, 0.2, 0),
      ],
      [new Vector3(0, 0, 1), new Vector3(1, 0, 0), new Vector3(0, 1, 0), new Vector3(0, 0, -1)],
    ] as const;
    for (const [f, p, wf, wp] of cases) {
      const fingers = f.clone().normalize();
      const palm = p.clone().normalize();
      const wantF = wf.clone().normalize();
      const wantP = wp
        .clone()
        .sub(wantF.clone().multiplyScalar(wp.dot(wantF)))
        .normalize();
      const q = handTurn(
        fingers,
        palm
          .clone()
          .sub(fingers.clone().multiplyScalar(palm.dot(fingers)))
          .normalize(),
        wantF,
        wantP,
      );
      expect(fingers.clone().applyQuaternion(q).distanceTo(wantF)).toBeLessThan(1e-6);
      const palmPerp = palm
        .clone()
        .sub(fingers.clone().multiplyScalar(palm.dot(fingers)))
        .normalize();
      expect(palmPerp.applyQuaternion(q).distanceTo(wantP)).toBeLessThan(1e-6);
    }
  });
});

describe('the sip', () => {
  const plan = (height = 1.625): SipPlan => {
    const rest = new Vector3(-0.1, 0.8 * height, 0.3);
    const mouth = mouthPosition(new Vector3(0, 0.9 * height, 0), new Vector3(0, 0, 1), UP, height);
    return { rest, mouth, forward: new Vector3(0, 0, 1), up: UP, height };
  };

  it('rests, rises on an arc to the mouth, holds 0.6 s tilted about 35 degrees, lowers back to rest', () => {
    const p = plan();
    expect(SIP_TIMES.hold).toBeCloseTo(0.6, 8);
    expect(deg(SIP_TILT)).toBeCloseTo(35, 8);
    const start = sipFrame(p, 0);
    expect(start.rim.distanceTo(p.rest)).toBeLessThan(1e-9);
    expect(start.tilt).toBe(0);
    const end = sipFrame(p, SIP_SECONDS);
    expect(end.rim.distanceTo(p.rest)).toBeLessThan(1e-9);
    // the rim meets the mouth for the whole hold, at the full tilt
    for (const t of [SIP_TIMES.lift, SIP_TIMES.lift + 0.3, SIP_TIMES.lift + SIP_TIMES.hold]) {
      const f = sipFrame(p, t);
      expect(f.rim.distanceTo(p.mouth)).toBeLessThan(1e-9);
      expect(deg(f.tilt)).toBeCloseTo(35, 6);
    }
  });

  it('never tips past the 30 to 40 degree window while at the lips, and rises monotonically', () => {
    const p = plan();
    let prev = -1;
    for (let t = 0; t <= SIP_TIMES.lift; t += 0.02) {
      const f = sipFrame(p, t);
      expect(f.raise).toBeGreaterThanOrEqual(prev - 1e-12);
      prev = f.raise;
      expect(deg(f.tilt)).toBeLessThanOrEqual(35 + 1e-6);
      expect(deg(f.tilt)).toBeGreaterThanOrEqual(0);
    }
    let maxTilt = 0;
    for (let t = SIP_TIMES.lift; t <= SIP_TIMES.lift + SIP_TIMES.hold; t += 0.02) {
      maxTilt = Math.max(maxTilt, deg(sipFrame(p, t).tilt));
    }
    expect(maxTilt).toBeGreaterThanOrEqual(30);
    expect(maxTilt).toBeLessThanOrEqual(40);
  });

  it('takes an arc, not a straight line: the middle of the lift bulges away from the chord', () => {
    const p = plan();
    const mid = sipFrame(p, SIP_TIMES.lift / 2);
    const chordMid = p.rest.clone().lerp(p.mouth, mid.raise);
    expect(mid.rim.distanceTo(chordMid)).toBeGreaterThan(0.01);
    const down = sipFrame(p, SIP_SECONDS - SIP_TIMES.lower / 2);
    expect(down.rim.distanceTo(p.rest.clone().lerp(p.mouth, down.raise))).toBeGreaterThan(0.01);
  });

  it('scales with the character and finds the mouth just above and in front of the head bone', () => {
    for (const height of [1.2, 1.625, 2]) {
      const head = new Vector3(2, 1.4 * height, 3);
      const mouth = mouthPosition(head, new Vector3(0, 0, 1), UP, height);
      expect(mouth.y - head.y).toBeCloseTo(MOUTH_FROM_HEAD.up * height, 8);
      expect(mouth.z - head.z).toBeCloseTo(MOUTH_FROM_HEAD.forward * height, 8);
    }
  });
});

describe('gestures', () => {
  it('a shake is a short bounce that starts and ends at rest', () => {
    expect(shakeGesture(0, 1.6)).toEqual({ lift: 0, tiltDeg: 0 });
    expect(Math.abs(shakeGesture(2, 1.6).lift)).toBe(0);
    let max = 0;
    for (let t = 0; t < 1.1; t += 0.01) max = Math.max(max, Math.abs(shakeGesture(t, 1.6).lift));
    expect(max).toBeGreaterThan(0.005);
    expect(max).toBeLessThan(0.03);
  });

  it('a page turn nudges the right hand toward the middle and back', () => {
    expect(pageTurnShift(0, 1.6)).toBeCloseTo(0, 10);
    expect(pageTurnShift(1, 1.6)).toBeCloseTo(0, 10);
    expect(pageTurnShift(0.5, 1.6)).toBeLessThan(-0.05);
  });
});

function armature(s: number, turn = 0): { rig: CharacterRig; root: Group; height: number } {
  const root = new Group();
  root.rotation.y = turn;
  root.scale.setScalar(s);
  const bone = (name: string, parent: Object3D, x: number, y: number, z = 0): Object3D => {
    const o = new Object3D();
    o.name = name;
    o.position.set(x, y, z);
    parent.add(o);
    return o;
  };
  const hips = bone('hips', root, 0, 0.9);
  const spine = bone('spine', hips, 0, 0.15);
  const chest = bone('chest', spine, 0, 0.18);
  const neck = bone('neck', chest, 0, 0.2);
  const head = bone('head', neck, 0, 0.08);
  const bones: Record<string, Object3D> = { hips, spine, chest, neck, head };
  for (const [side, sx] of [
    ['left', 1],
    ['right', -1],
  ] as const) {
    const upper = bone(`${side}UpperArm`, chest, sx * 0.17, 0.15);
    const lower = bone(`${side}LowerArm`, upper, sx * 0.28, 0);
    const hand = bone(`${side}Hand`, lower, sx * 0.26, 0);
    bones[`${side}UpperArm`] = upper;
    bones[`${side}LowerArm`] = lower;
    bones[`${side}Hand`] = hand;
    // fingers along the arm, index toward the front (+z), little toward the back
    bones[`${side}MiddleProximal`] = bone(`${side}MiddleProximal`, hand, sx * 0.08, 0, 0);
    bones[`${side}IndexProximal`] = bone(`${side}IndexProximal`, hand, sx * 0.08, 0, 0.03);
    bones[`${side}LittleProximal`] = bone(`${side}LittleProximal`, hand, sx * 0.07, 0, -0.03);
  }
  const height = 1.625 * s;
  const rig = {
    root,
    height,
    scale: s,
    flipXZ: false,
    getBone: (name: string) => bones[name] ?? null,
  } as unknown as CharacterRig;
  return { rig, root, height };
}

describe('HeldGrip on a bone chain', () => {
  for (const [s, turn] of [
    [1, 0],
    [0.75, 0.9],
    [1.3, -2.2],
  ] as const) {
    it(`puts both wrists on the paper's edges (scale ${s}, turned ${turn})`, () => {
      const { rig, root, height } = armature(s, turn);
      const grip = new HeldGrip(rig);
      expect(grip.hasArms).toBe(true);
      const paper = new Object3D();
      rig.getBone('rightHand')!.add(paper);
      root.updateWorldMatrix(true, true);
      const yaw = turn;
      const b = grip.bodyFrame(yaw, height)!;
      grip.gripPaper({ hands: 'both', paper, openAmount: 1, lower: 0, turn: 0, shakeT: -1 }, b, 1);
      root.updateWorldMatrix(true, true);
      const pose = paperPose(b);
      const grips = paperGrips(pose, height);
      for (const side of ['left', 'right'] as const) {
        const hand = rig.getBone(`${side}Hand`)!.getWorldPosition(new Vector3());
        const want = wristTarget(grips[side], edgeGripAxes(side, b).fingers, height);
        // reachable: the wrist lands within a centimetre of where the palm needs it
        expect(hand.distanceTo(want), side).toBeLessThan(0.01 * Math.max(1, s));
      }
      // the paper object sits exactly at the paper pose in the world
      paper.updateWorldMatrix(true, false);
      const pos = new Vector3().setFromMatrixPosition(paper.matrixWorld);
      expect(pos.distanceTo(pose.center)).toBeLessThan(1e-6);
      const q = new Quaternion();
      paper.matrixWorld.decompose(new Vector3(), q, new Vector3());
      expect(Math.abs(q.dot(pose.quaternion))).toBeGreaterThan(0.999999);
      // fingers wrap forward: the hand's finger direction ends up along the wanted one
      for (const side of ['left', 'right'] as const) {
        const hand = rig.getBone(`${side}Hand`)!.getWorldPosition(new Vector3());
        const mid = rig.getBone(`${side}MiddleProximal`)!.getWorldPosition(new Vector3());
        const dir = mid.sub(hand).normalize();
        expect(dir.distanceTo(edgeGripAxes(side, b).fingers)).toBeLessThan(0.05);
      }
    });
  }

  it('does nothing at zero weight', () => {
    const { rig, root, height } = armature(1);
    const grip = new HeldGrip(rig);
    const before = rig.getBone('leftHand')!.getWorldPosition(new Vector3());
    const paper = new Object3D();
    rig.getBone('rightHand')!.add(paper);
    root.updateWorldMatrix(true, true);
    grip.gripPaper(
      { hands: 'both', paper, openAmount: 1, lower: 0, turn: 0, shakeT: -1 },
      grip.bodyFrame(0, height)!,
      0,
    );
    root.updateWorldMatrix(true, true);
    expect(
      rig.getBone('leftHand')!.getWorldPosition(new Vector3()).distanceTo(before),
    ).toBeLessThan(1e-9);
  });

  it('the right hand follows the mug to the lips and the mug sits rim-to-mouth, tilted', () => {
    const { rig, root, height } = armature(1);
    const grip = new HeldGrip(rig);
    const mug = new Object3D();
    rig.getBone('rightHand')!.add(mug);
    root.updateWorldMatrix(true, true);
    const b = grip.bodyFrame(0, height)!;
    const plan = grip.sipPlan(b)!;
    const input = {
      mug,
      t: SIP_TIMES.lift + 0.2,
      rim: { x: 0, y: 0.085, z: 0 },
      grip: { x: 0.049, y: 0.045, z: 0 },
    };
    grip.gripMug(input, b, plan, 1);
    root.updateWorldMatrix(true, true);
    // the mug's rim centre is at the mouth
    const rim = new Vector3(0, 0.085, 0).applyMatrix4(mug.matrixWorld);
    expect(rim.distanceTo(plan.mouth)).toBeLessThan(1e-6);
    // and the mug is tilted toward the face by about 35 degrees (its up leans toward the reader)
    const up = new Vector3(0, 1, 0).transformDirection(mug.matrixWorld);
    expect(deg(up.angleTo(UP))).toBeCloseTo(35, 3);
    expect(up.z).toBeLessThan(0);
    // the wrist is where the palm on the handle needs it (within what the arm can reach)
    const handle = new Vector3(0.049, 0.045, 0).applyMatrix4(mug.matrixWorld);
    const wrist = rig.getBone('rightHand')!.getWorldPosition(new Vector3());
    expect(wrist.distanceTo(handle)).toBeLessThan(PALM_OFFSET * height * 1.6);
  });
});

describe('paperReach', () => {
  it('holds the paper about 3 cm further out for a skirted rig (1.6 m tall)', () => {
    expect((paperReach(true) - paperReach(false)) * 1.6).toBeGreaterThan(0.02);
    expect((paperReach(true) - paperReach(false)) * 1.6).toBeLessThan(0.04);
  });
});
