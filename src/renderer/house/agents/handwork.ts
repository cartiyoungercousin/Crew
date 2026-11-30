import { Matrix4, Quaternion, Vector3, type Object3D } from 'three';
import {
  blendPlacement,
  gripWorld,
  palmPoint,
  placeFromOneGrip,
  placeFromTwoGrips,
  placement,
  wristTarget,
  type BodyFrame,
  type Placement,
  type Side,
} from '../../shared/anim/grip';
import type { HandFrame, HandTargets, HouseActor } from './HouseActor';
import { PROP_GRIPS, type GripSet, type HandGrip } from './grips';
import type { Prop, PropKind } from './props';

const _g = new Vector3();
const _shoulder = new Vector3();
const _wrist = new Vector3();
const _elbow = new Vector3();
const _up = new Vector3();
const _s = new Vector3();
const _p = new Vector3();

export interface Hands {
  left: boolean;
  right: boolean;
}

export const BOTH: Hands = { left: true, right: true };

// The level root's coordinates against the world's, for one actor's runs.
export class LocalSpace {
  private readonly inv = new Matrix4();
  private readonly q = new Quaternion();
  private readonly qInv = new Quaternion();

  constructor(
    readonly root: Object3D,
    readonly actor: HouseActor,
  ) {
    this.sync();
  }

  sync(): void {
    this.root.updateWorldMatrix(true, false);
    this.inv.copy(this.root.matrixWorld).invert();
    this.root.matrixWorld.decompose(_p, this.q, _s);
    this.qInv.copy(this.q).invert();
  }

  toLocal(v: Vector3): Vector3 {
    return v.applyMatrix4(this.inv);
  }
  toWorld(v: Vector3): Vector3 {
    return v.applyMatrix4(this.root.matrixWorld);
  }
  dirToLocal(v: Vector3): Vector3 {
    return v.applyQuaternion(this.qInv);
  }
  dirToWorld(v: Vector3): Vector3 {
    return v.applyQuaternion(this.q);
  }
  quatToLocal(q: Quaternion): Quaternion {
    return q.premultiply(this.qInv);
  }
  quatToWorld(q: Quaternion): Quaternion {
    return q.premultiply(this.q);
  }

  frame(
    out: BodyFrame = { forward: new Vector3(), left: new Vector3(), up: new Vector3() },
  ): BodyFrame {
    const w = this.actor.bodyFrame();
    out.forward.copy(w.forward);
    out.left.copy(w.left);
    out.up.copy(w.up);
    this.dirToLocal(out.forward);
    this.dirToLocal(out.left);
    this.dirToLocal(out.up);
    return out;
  }

  joint(side: Side, joint: 'upper' | 'lower' | 'hand', out: Vector3): Vector3 | null {
    const p = this.actor.armJoint(side, joint, out);
    return p ? this.toLocal(out) : null;
  }

  bone(name: Parameters<HouseActor['bonePosition']>[0], out: Vector3): Vector3 | null {
    const p = this.actor.bonePosition(name, out);
    return p ? this.toLocal(out) : null;
  }

  shoulders(out: Vector3): Vector3 | null {
    if (!this.joint('left', 'upper', out)) return null;
    const r = this.joint('right', 'upper', _p);
    return r ? out.add(r).multiplyScalar(0.5) : out;
  }
}

export class HeldProp {
  readonly prop: Prop;
  private readonly palm = { left: new Vector3(), right: new Vector3() };
  private readonly outW = placement();
  private readonly outL = placement();
  private readonly mixed = placement();
  private readonly wantW = placement();
  private readonly frames: { left: HandFrame; right: HandFrame } = {
    left: { finger: new Vector3(), back: new Vector3() },
    right: { finger: new Vector3(), back: new Vector3() },
  };

  constructor(
    private readonly actor: HouseActor,
    readonly kind: PropKind,
    private readonly space: LocalSpace,
    private grips: GripSet = PROP_GRIPS[kind],
  ) {
    this.prop = actor.prop(kind);
    space.root.add(this.prop.group);
  }

  // Switch to another set of grips (the dribble's palm on top of the ball, then the shot's two
  // hands)
  useGrips(grips: GripSet): void {
    this.grips = grips;
  }

  gripOf(side: Side): HandGrip | undefined {
    return this.grips[side];
  }

  hold(
    want: Placement,
    weight: number,
    hands: Hands = BOTH,
    opts: { snap?: boolean; minY?: number } = {},
  ): Placement {
    const actor = this.actor;
    const space = this.space;
    space.sync();
    this.wantW.position.copy(want.position);
    space.toWorld(this.wantW.position);
    this.wantW.quaternion.copy(want.quaternion);
    space.quatToWorld(this.wantW.quaternion);
    const wantW = this.wantW;
    const targets: HandTargets = { weight };
    const active: Side[] = [];
    for (const side of ['left', 'right'] as const) {
      const grip = this.grips[side];
      if (!grip || !hands[side]) continue;
      const target = gripWorld(wantW, grip.at, _g);
      if (opts.minY !== undefined) {
        space.toLocal(target);
        if (target.y < opts.minY) target.y = opts.minY;
        space.toWorld(target);
      }
      if (!actor.armJoint(side, 'upper', _shoulder)) continue;
      const wrist = wristTarget(target, _shoulder, undefined, new Vector3());
      const frame = this.frames[side];
      frame.finger
        .set(grip.finger[0], grip.finger[1], grip.finger[2])
        .applyQuaternion(wantW.quaternion);
      frame.back.set(grip.back[0], grip.back[1], grip.back[2]).applyQuaternion(wantW.quaternion);
      targets[side] = wrist;
      if (side === 'left') targets.leftFrame = frame;
      else targets.rightFrame = frame;
      active.push(side);
    }
    if (active.length > 0) actor.reach(targets);
    // After the solve: where are the palms?
    for (const side of active) {
      actor.armJoint(side, 'hand', _wrist);
      actor.armJoint(side, 'lower', _elbow);
      palmPoint(_wrist, _elbow, undefined, this.palm[side]);
    }
    const l = this.grips.left;
    const r = this.grips.right;
    if (opts.snap === false) {
      // The prop is not in the hands now: it stays where it is, the hands just reach for it.
      this.outW.position.copy(wantW.position);
      this.outW.quaternion.copy(wantW.quaternion);
    } else if (active.length === 2 && l && r) {
      _up.set(0, 1, 0).applyQuaternion(wantW.quaternion);
      placeFromTwoGrips(this.palm.left, this.palm.right, l.at, r.at, _up, this.outW);
    } else if (active.length === 1) {
      const side = active[0] as Side;
      const grip = this.grips[side] as HandGrip;
      placeFromOneGrip(this.palm[side], grip.at, wantW.quaternion, this.outW);
    } else {
      this.outW.position.copy(wantW.position);
      this.outW.quaternion.copy(wantW.quaternion);
    }
    // back to the level's coordinates
    this.outL.position.copy(this.outW.position);
    space.toLocal(this.outL.position);
    this.outL.quaternion.copy(this.outW.quaternion);
    space.quatToLocal(this.outL.quaternion);
    const placed =
      weight >= 0.999 || opts.snap === false
        ? this.outL
        : blendPlacement(want, this.outL, weight, this.mixed);
    this.setAt(placed);
    return placed;
  }

  /** Put the prop at a LOCAL placement without any hands (it lies on a table, or flies) */
  setAt(at: Placement): void {
    this.prop.group.position.copy(at.position);
    this.prop.group.quaternion.copy(at.quaternion);
  }

  show(on: boolean): void {
    this.prop.group.visible = on;
  }

  get local(): Placement {
    return this.outL;
  }
}
