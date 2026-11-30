import { Box3, Group, Object3D } from 'three';
import type { VisualState } from '@shared/agent';
import { PlaceholderRig } from '../../office/character/PlaceholderRig';
import { BuddyAnimator } from './BuddyAnimator';
import type { LegDims } from '../world/gait';
import { clamp } from '../world/math';
import { GESTURES, type AttachSlot, type GestureId, type PoseId } from '../sim/vocab';

export interface MiniAgent {
  id: string;
  name: string;
  color: string;
  helper?: boolean;
}

export type MiniGait = 'stand' | 'walk' | 'run';

export interface MiniMotion {
  gait: MiniGait;
  speed: number;
  facing: number | null;
  reduced?: boolean;
  lean?: number;
  swing?: number;
  look?: { yaw: number; pitch: number } | null;
}

export interface MiniPose {
  // A pose id from sim/vocab.ts (null or 'stand' = the plain standing pose).
  id: PoseId | null;
  t: number;
  amount?: number;
  upper?: PoseId | null;
}

export interface MiniOptions {
  // The random stream for this mini's blinks and idle phase (default Math.random).
  random?: () => number;
}

export interface Mini {
  readonly object3d: Object3D;
  // Standing height in world units at scale 1.
  readonly height: number;
  setState(visual: VisualState, label: string): void;
  setMotion(motion: MiniMotion): void;
  update(dt: number): void;
  dispose(): void;

  readonly fingerprint?: number;
  setPose?(pose: MiniPose): void;
  playGesture?(id: GestureId, rate?: number): void;
  setHeld?(held: boolean): void;
  attachPoint?(slot: AttachSlot): Object3D | null;
  setCarrying?(on: boolean): void;
  nod?(): void;
}

export const CHIBI = { head: 1.55, headLift: 0.04, leg: 0.8, arm: 0.88 } as const;

class ProceduralMini implements Mini {
  readonly object3d = new Group();
  readonly height: number;
  private readonly rig: PlaceholderRig;
  private readonly animator: BuddyAnimator;
  private readonly anchors = new Map<AttachSlot, Object3D>();
  private motion: MiniMotion = { gait: 'stand', speed: 0, facing: 0.5 };
  private pose: MiniPose = { id: 'stand', t: 0 };
  private carrying = false;

  constructor(agent: MiniAgent, options: MiniOptions = {}) {
    const random = options.random ?? Math.random;
    this.rig = new PlaceholderRig({
      accent: agent.color,
      ...(agent.helper ? { helper: true } : {}),
    });
    this.object3d.name = `Mini:${agent.name}`;
    this.object3d.add(this.rig.root);

    // Chibi proportions: bigger head, shorter legs and arms
    const head = this.rig.getBone('head');
    if (head) {
      head.scale.setScalar(CHIBI.head);
      head.position.y += CHIBI.headLift;
    }
    for (const side of ['left', 'right'] as const) {
      this.rig.getBone(`${side}UpperLeg`)?.scale.setScalar(CHIBI.leg);
      this.rig.getBone(`${side}UpperArm`)?.scale.setScalar(CHIBI.arm);
    }
    const dims = this.legDims();
    const hips = this.rig.getBone('hips');
    // Hips at the height that makes the straight legs reach the floor (hip joint is 0.02 below the
    // hips).
    const hipsRest = dims.ankle + dims.thigh + dims.shin + 0.02;
    if (hips) hips.position.y = hipsRest;
    this.rig.root.updateMatrixWorld(true);
    const box = new Box3().setFromObject(this.rig.root);
    this.height = Math.max(0.5, box.max.y);

    this.animator = new BuddyAnimator(this.rig, dims, hipsRest, random);
    this.buildAnchors();
  }

  private legDims(): LegDims {
    const s = CHIBI.leg;
    const knee = this.rig.getBone('leftLowerLeg');
    const ankle = this.rig.getBone('leftFoot');
    return {
      thigh: Math.abs(knee?.position.y ?? -0.23) * s,
      shin: Math.abs(ankle?.position.y ?? -0.22) * s,
      ankle: 0.035 * s,
    };
  }

  /** Empty anchors that cancel the bones' scale, so props keep their own size */
  private buildAnchors(): void {
    const make = (
      slot: AttachSlot,
      parent: Object3D | null,
      scale: number,
      x: number,
      y: number,
      z: number,
    ) => {
      const a = new Object3D();
      a.name = `attach:${slot}`;
      a.scale.setScalar(1 / scale);
      a.position.set(x, y, z);
      (parent ?? this.rig.root).add(a);
      this.anchors.set(slot, a);
    };
    make('handR', this.rig.getBone('rightHand'), CHIBI.arm, -0.02, 0, 0);
    make('handL', this.rig.getBone('leftHand'), CHIBI.arm, 0.02, 0, 0);
    make('head', this.rig.getBone('head'), CHIBI.head, 0, 0.55, 0);
    make('hands', this.rig.getBone('chest'), 1, 0, 0.1, 0.27);
    make('lap', this.rig.getBone('hips'), 1, 0, -0.02, 0.3);
    make('back', this.rig.getBone('chest'), 1, 0, 0.08, -0.2);
    make('feet', null, 1, 0, 0.02, 0.25);
  }

  setState(): void {
    // The engine decides what the mini does; nothing to draw per state here (the scene draws the
    // props).
  }

  setMotion(motion: MiniMotion): void {
    this.motion = motion;
  }

  setPose(pose: MiniPose): void {
    this.pose = pose;
  }

  playGesture(id: GestureId, rate = 1): void {
    this.animator.playGesture(id, rate);
  }

  setHeld(held: boolean): void {
    this.animator.setHeld(held);
  }

  setCarrying(on: boolean): void {
    this.carrying = on;
  }

  nod(): void {
    this.animator.playGesture('nod');
  }

  attachPoint(slot: AttachSlot): Object3D | null {
    return this.anchors.get(slot) ?? null;
  }

  get fingerprint(): number {
    return this.animator.fingerprint;
  }

  update(dt: number): void {
    const m = this.motion;
    this.animator.setMotion({
      gait: m.gait,
      speed: m.speed,
      lean: clamp(m.lean ?? 0, -0.5, 0.5),
      swing: m.swing ?? 0,
      look: m.look ?? null,
      reduced: m.reduced === true,
    });
    this.animator.setPose({
      id: this.pose.id ?? 'stand',
      t: this.pose.t,
      amount: this.pose.amount ?? 0,
      upper: this.pose.upper ?? (this.carrying ? 'carry' : null),
    });
    this.animator.update(dt);
    if (m.facing !== null) this.object3d.rotation.y = m.facing;
  }

  dispose(): void {
    this.rig.dispose();
    this.object3d.removeFromParent();
  }
}

export function createMini(agent: MiniAgent, options?: MiniOptions): Mini {
  return new ProceduralMini(agent, options);
}

export const gestureDuration = (id: GestureId): number => GESTURES[id].dur;
