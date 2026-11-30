// The animation layer of a desk buddy

import { Vector3, type Object3D } from 'three';
import { BlinkController } from '../../office/character/blink';
import type { CharacterRig } from '../../office/character/CharacterRig';
import { POSE_BONES, Pose } from '../../office/character/pose';
import { GESTURES, type GestureId, type PoseId } from '../sim/vocab';
import { cycleRate, gaitFrame, type LegDims } from '../world/gait';
import { Spring, approach, clamp, lerp, smooth } from '../world/math';
import { GESTURE_CLIPS, POSE_CLIPS, SLEEPY_POSES, type ClipCtx } from './buddyClips';
import {
  UPPER_END,
  UPPER_START,
  applyGestureMask,
  applyVec,
  envelope,
  layerVec,
  mixVec,
  newVec,
  toVec,
  type Spec,
} from './clipMath';

const FADE_POSE = 0.22;
const FADE_GAIT = 0.18;

export interface AnimatorMotion {
  gait: 'stand' | 'walk' | 'run';
  // ground speed in rig units per second.
  speed: number;
  lean: number;
  swing: number;
  look: { yaw: number; pitch: number } | null;
  reduced: boolean;
}

export interface AnimatorPose {
  id: PoseId;
  t: number;
  amount: number;
  upper: PoseId | null;
}

// The legs and arms of a walk or run cycle from the planted-feet gait.
function gaitSpec(dims: LegDims, phase: number, v: number, lean: number): Spec {
  const f = gaitFrame(dims, phase, v);
  const run = f.run;
  const arm = lerp(0.5, 1.0, run);
  return {
    hips: [0, f.hipsY, 0],
    spine: [0.05 + 0.12 * run + lean * 0.5, -f.armSwing * 0.12, 0],
    chest: [0.02 + 0.05 * run + lean * 0.3, f.armSwing * 0.12, 0],
    head: [-0.04 - 0.08 * run - lean * 0.4, -f.armSwing * 0.04, 0],
    LL: f.left,
    RL: f.right,
    L: { down: lerp(1.3, 1.1, run), fwd: arm * f.armSwing, elbow: lerp(0.45, 1.25, run) },
    R: { down: lerp(1.3, 1.1, run), fwd: -arm * f.armSwing, elbow: lerp(0.45, 1.25, run) },
  };
}

export class BuddyAnimator {
  private readonly bones: (Object3D | null)[];
  private readonly restHips = new Vector3();
  private readonly blink: BlinkController;
  private readonly pose = new Pose();

  private readonly base = newVec();
  private readonly fromBase = newVec();
  private readonly lastBase = newVec();
  private readonly scratch = newVec();
  private readonly layer = newVec();
  private readonly upperVec = newVec();
  private readonly fromUpper = newVec();
  private readonly lastUpper = newVec();
  private readonly final = newVec();

  private baseKey = 'stand';
  private fade = 1;
  private fadeDur = FADE_POSE;
  private upperKey: PoseId | null = null;
  private upperWeight = 0;
  private upperFade = 1;
  private upperClock = 0;
  private motion: AnimatorMotion = {
    gait: 'stand',
    speed: 0,
    lean: 0,
    swing: 0,
    look: null,
    reduced: false,
  };
  private poseState: AnimatorPose = { id: 'stand', t: 0, amount: 0, upper: null };
  private gesture: { id: GestureId; t: number; rate: number } | null = null;
  private held = false;

  private gaitPhase = 0;
  private time = 0;
  private lookYaw = new Spring(0, 14, 0.9);
  private lookPitch = new Spring(0, 14, 0.9);
  private readonly headBob = new Spring(0, 22, 0.32);
  private prevHipsY = 0;
  private sleepy = 0;
  private idleLook = 0;
  private readonly clock: number;
  private readonly ctx: ClipCtx;
  private readonly dims: LegDims;

  constructor(
    private readonly rig: CharacterRig,
    dims: LegDims,
    hipsRest: number,
    random: () => number = Math.random,
    private readonly fingerprintSteps = 60,
  ) {
    this.bones = POSE_BONES.map((n) => rig.getBone(n));
    this.restHips.copy(this.bones[0]?.position ?? this.restHips);
    this.blink = new BlinkController(random);
    this.clock = random() * 20;
    this.ctx = { amount: 0, swing: 0, dims, hipsRest };
    this.dims = dims;
    toVec({}, this.lastBase);
  }

  setMotion(m: Partial<AnimatorMotion>): void {
    this.motion = { ...this.motion, ...m };
  }

  setPose(p: AnimatorPose): void {
    this.poseState = p;
  }

  playGesture(id: GestureId, rate = 1): void {
    this.gesture = { id, t: 0, rate };
  }

  setHeld(held: boolean): void {
    this.held = held;
  }

  get stridePhase(): number {
    return this.gaitPhase - Math.floor(this.gaitPhase);
  }

  update(dt: number): void {
    this.time += dt;
    const m = this.motion;
    const p = this.poseState;
    const ctx = this.ctx;
    ctx.amount = p.amount;
    ctx.swing = m.swing;

    const moving = m.gait !== 'stand' && m.speed > 0.02 && !this.held;
    let key: string;
    if (this.held) key = 'dangle';
    else if (moving) key = 'gait';
    else key = p.id;
    if (key !== this.baseKey) {
      this.fromBase.set(this.lastBase);
      this.fade = 0;
      this.fadeDur = key === 'gait' || this.baseKey === 'gait' ? FADE_GAIT : FADE_POSE;
      this.baseKey = key;
    }
    if (key === 'gait') {
      this.gaitPhase += cycleRate(this.dims, m.speed) * dt;
      toVec(gaitSpec(this.dims, this.gaitPhase, m.speed, m.lean), this.base);
    } else {
      POSE_CLIPS[key as PoseId](p.t, ctx, this.base);
    }
    this.fade = Math.min(1, this.fade + dt / this.fadeDur);
    if (this.fade < 1) mixVec(this.fromBase, this.base, smooth(this.fade), this.final);
    else this.final.set(this.base);
    this.lastBase.set(this.final);

    if (p.upper !== this.upperKey) {
      if (this.upperWeight > 0.02) {
        this.fromUpper.set(this.lastUpper);
        this.upperFade = 0;
      } else this.upperFade = 1;
      this.upperKey = p.upper;
    }
    this.upperWeight = approach(this.upperWeight, p.upper ? 1 : 0, dt * 6);
    if (this.upperKey && this.upperWeight > 0.001) {
      this.upperClock += dt;
      POSE_CLIPS[this.upperKey](this.upperClock + this.clock, ctx, this.upperVec);
      this.upperFade = Math.min(1, this.upperFade + dt / FADE_POSE);
      if (this.upperFade < 1)
        mixVec(this.fromUpper, this.upperVec, smooth(this.upperFade), this.scratch);
      else this.scratch.set(this.upperVec);
      this.lastUpper.set(this.scratch);
      layerVec(this.final, this.scratch, smooth(this.upperWeight), UPPER_START, UPPER_END);
    } else if (this.upperWeight > 0.001) {
      // Fading out: blend the last upper pose away.
      layerVec(this.final, this.lastUpper, smooth(this.upperWeight), UPPER_START, UPPER_END);
    }

    const g = this.gesture;
    if (g) {
      g.t += dt * g.rate;
      const def = GESTURES[g.id];
      if (g.t >= def.dur) this.gesture = null;
      else {
        GESTURE_CLIPS[g.id](g.t, ctx, this.layer);
        const w = envelope(g.t, def.dur);
        applyGestureMask(this.final, this.layer, def.mask, w);
      }
    }

    const f = this.final;
    const t = this.time + this.clock;
    const breathe = Math.sin(t * 1.9);
    f[9] = f[9]! + breathe * 0.014;
    f[6] = f[6]! + breathe * 0.006 + m.lean * 0.5;
    f[10] = f[10]!;
    f[1] = f[1]! + breathe * 0.004;
    f[18] = f[18]! + breathe * 0.01; // left arm down
    f[25] = f[25]! - breathe * 0.01;
    // Lean: a forward lean on the hips too, so the whole body tips and the feet stay put.
    f[3] = f[3]! + m.lean * 0.5;
    // Head follow-through: it lags the body's bounce.
    const hipsY = f[1]!;
    const vy = dt > 0 ? (hipsY - this.prevHipsY) / dt : 0;
    this.prevHipsY = hipsY;
    this.headBob.step(clamp(-vy * 0.18, -0.2, 0.2), dt);
    f[15] = f[15]! + this.headBob.value;
    f[12] = f[12]! + this.headBob.value * 0.4;

    // Look: toward a target when there is one, otherwise a slow idle look-around while standing
    // calmly
    const calm = key === 'stand' && !this.gesture && !m.look && !p.upper;
    this.idleLook = approach(this.idleLook, calm && !m.reduced ? 1 : 0, dt * 3);
    const wantYaw = m.look ? m.look.yaw : 0;
    const wantPitch = m.look ? m.look.pitch : 0;
    const yaw = this.lookYaw.step(wantYaw, dt);
    const pitch = this.lookPitch.step(wantPitch, dt);
    f[16] =
      f[16]! + yaw * 0.7 + this.idleLook * (Math.sin(t * 0.45) * 0.4 + Math.sin(t * 1.1) * 0.1);
    f[13] = f[13]! + yaw * 0.3 + this.idleLook * Math.sin(t * 0.45) * 0.13;
    f[15] = f[15]! + pitch * 0.6 + this.idleLook * Math.sin(t * 0.7) * 0.05;

    // Eyes: random blinks, shut while dozing or napping.
    this.sleepy = approach(this.sleepy, SLEEPY_POSES.has(p.id) ? 1 : 0, dt * 2.5);
    this.rig.setBlink(Math.max(this.blink.update(dt), this.sleepy));

    // A cheap fingerprint of what is on screen (quantized to about a third of a pixel on a 60 px
    // mini)
    let h = 17;
    for (let i = 0; i < f.length; i++)
      h = (Math.imul(h, 31) + Math.round(f[i]! * this.fingerprintSteps)) | 0;
    this.fingerprint = h;

    applyVec(this.pose, f);
    this.write(this.pose);
  }

  /** Changes whenever the pose on screen changes by a visible amount */
  fingerprint = 0;

  private write(pose: Pose): void {
    const sx = this.rig.flipXZ ? -1 : 1;
    for (let i = 0; i < this.bones.length; i++) {
      const bone = this.bones[i];
      if (!bone) continue;
      const q = pose.q[i]!;
      bone.quaternion.set(q.x * sx, q.y, q.z * sx, q.w);
    }
    const hips = this.bones[0];
    if (hips) {
      const k = 1 / this.rig.scale;
      hips.position.set(
        this.restHips.x + pose.hips.x * k * sx,
        this.restHips.y + pose.hips.y * k,
        this.restHips.z + pose.hips.z * k * sx,
      );
    }
  }
}
