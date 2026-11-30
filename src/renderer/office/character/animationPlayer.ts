import { Euler, Quaternion, Vector3, type Object3D } from 'three';
import { procClip } from './catalogAll';
import { CLIPS, type Clip, type ClipParams } from './clips';
import { BlinkController } from './blink';
import { FidgetScheduler, type FidgetFrame } from './fidget';
import type { CharacterRig } from './CharacterRig';
import type { CharacterAnimator } from './animator';
import { POSE_BONES, Pose, poseBoneIndex, type PoseBone } from './pose';

export type PlayId = string;

const FADE_SECONDS = 0.25;

export interface Layers {
  // 0..1 weight of the idle look-around layer.
  lookAround: number;
  /** 0..1: how far the head dips in a quick nod (handoffs) */
  nod: number;
  carry: number;
  gaze: { yaw: number; pitch: number; weight: number };
  seat: { weight: number; legYaw: number };
  footTap: number;
  watch: number;
  fidget: number;
  twist: number;
}

export const SEATED_LEGS = { flex: 1.5, knee: 1.5, out: 0, foot: 0 } as const;
const SEAT_LEG_BONES: readonly PoseBone[] = [
  'leftUpperLeg',
  'leftLowerLeg',
  'leftFoot',
  'rightUpperLeg',
  'rightLowerLeg',
  'rightFoot',
];
const _yaw = new Quaternion();
const _spine = new Quaternion();
const _fix = new Quaternion();
const _up = new Vector3(0, 1, 0);
const _fidgetDelta = new Quaternion();
const _fidgetInv = new Quaternion();
const _fidgetEuler = new Euler();

const CARRY_BONES: readonly PoseBone[] = [
  'leftUpperArm',
  'leftLowerArm',
  'leftHand',
  'rightUpperArm',
  'rightLowerArm',
  'rightHand',
];

const WATCH_BONES: readonly PoseBone[] = ['leftUpperArm', 'leftLowerArm', 'leftHand'];

export class AnimationPlayer implements CharacterAnimator {
  readonly params: ClipParams = { seated: false, sitDrop: 0, walkPhase: 0 };
  readonly layers: Layers = {
    lookAround: 0,
    nod: 0,
    carry: 0,
    gaze: { yaw: 0, pitch: 0, weight: 0 },
    seat: { weight: 0, legYaw: 0 },
    footTap: 0,
    watch: 0,
    fidget: 0,
    twist: 0,
  };

  private readonly fidgets: FidgetScheduler;
  private readonly bones: (Object3D | null)[];
  private readonly restHips = new Vector3();
  private readonly from = new Pose();
  private readonly cur = new Pose();
  private readonly base = new Pose();
  private readonly final = new Pose();
  private readonly carryPose = new Pose();
  private readonly seatPose = new Pose();
  private seatWeight = 0;
  private readonly watchPose = new Pose();
  private footTapWeight = 0;
  private watchWeight = 0;
  private readonly blink: BlinkController;
  private clipId: PlayId | null = null;
  private clipFn: Clip | null = null;
  private clipTime = 0;
  private fade = 1;
  private fadeSeconds = FADE_SECONDS;
  private gazeYaw = 0;
  private gazePitch = 0;
  private gazeWeight = 0;
  private twistNow = 0;
  /** Clips registered from outside (retargeted animation-library clips), by `clip:<name>` */
  private readonly extra = new Map<string, Clip>();
  private resolver: ((name: string) => Clip | null) | null = null;
  private time = 0;
  private lookWeight = 0;

  constructor(
    private readonly rig: CharacterRig,
    random: () => number = Math.random,
    private readonly clips: Readonly<Record<string, Clip>> = CLIPS,
  ) {
    this.bones = POSE_BONES.map((name) => rig.getBone(name));
    this.restHips.copy(this.bones[0]?.position ?? this.restHips);
    this.blink = new BlinkController(random);
    // start from a settled pose: no fade on the very first clip
    this.time = random() * 10;
    // Two characters never fidget in step: the schedule is seeded from the same random source as
    // the idle clock
    this.fidgets = new FidgetScheduler(Math.floor(random() * 4294967296), 'person');
  }

  get fidgetScheduler(): FidgetScheduler {
    return this.fidgets;
  }

  get elapsed(): number {
    return this.clipTime;
  }

  get current(): PlayId | null {
    return this.clipId;
  }

  seek(seconds: number): void {
    this.clipTime = seconds;
  }

  offsetTime(seconds: number): void {
    this.time += seconds;
  }

  registerClip(name: string, clip: Clip): void {
    this.extra.set(`clip:${name}`, clip);
  }

  // Where `clip:<name>` refs come from when they are not registered by hand (the rig's retargeted
  // library).
  setClipResolver(resolver: ((name: string) => Clip | null) | null): void {
    this.resolver = resolver;
  }

  hasClip(id: PlayId): boolean {
    return this.lookup(id) !== null;
  }

  private lookup(id: PlayId): Clip | null {
    const legacy = this.clips[id];
    if (legacy) return legacy;
    if (id.startsWith('proc:')) return procClip(id.slice(5))?.fn ?? null;
    const registered = this.extra.get(id);
    if (registered) return registered;
    if (id.startsWith('clip:') && this.resolver) return this.resolver(id.slice(5));
    return null;
  }

  play(id: PlayId, startAt = 0, fade = FADE_SECONDS): void {
    if (id === this.clipId) return;
    const fn = this.lookup(id) ?? this.lookup('idle')!;
    if (this.clipId === null) {
      this.fade = 1;
    } else {
      this.from.copy(this.base);
      this.fade = 0;
    }
    this.fadeSeconds = Math.max(0.05, fade);
    this.clipId = id;
    this.clipFn = fn;
    this.clipTime = startAt;
  }

  update(dt: number): void {
    if (this.clipId === null || this.clipFn === null) return;
    this.time += dt;
    this.clipTime += dt;
    this.fade = Math.min(1, this.fade + dt / this.fadeSeconds);

    this.cur.reset();
    this.clipFn(this.cur, this.clipTime, this.params);
    if (this.fade < 1) {
      const k = this.fade * this.fade * (3 - 2 * this.fade);
      this.base.blend(this.from, this.cur, k);
    } else {
      this.base.copy(this.cur);
    }

    // Additive layers go on a copy so the cross-fade source stays clean.
    const f = this.final.copy(this.base);
    const carry = this.layers.carry;
    if (carry > 0.001) {
      this.carryPose.reset();
      this.carryPose.arm('left', { down: 0.75, fwd: 1.05, yaw: -0.42, elbow: 1.0, pronate: 1.1 });
      this.carryPose.arm('right', { down: 0.75, fwd: 1.05, yaw: 0.42, elbow: 1.0, pronate: 1.1 });
      for (const bone of CARRY_BONES) {
        const i = poseBoneIndex(bone);
        f.q[i].slerp(this.carryPose.q[i], Math.min(1, carry));
      }
      // fingers wrap around the folder.
      const grip = Math.min(1, carry);
      f.hands.left.curl += (0.45 - f.hands.left.curl) * grip;
      f.hands.right.curl += (0.45 - f.hands.right.curl) * grip;
      f.hands.left.thumb += (0.4 - f.hands.left.thumb) * grip;
      f.hands.right.thumb += (0.4 - f.hands.right.thumb) * grip;
    }
    // Seated: the same modest lower body for every clip (see Layers.seat).
    const seat = this.layers.seat;
    this.seatWeight += (seat.weight - this.seatWeight) * Math.min(1, dt * 8);
    if (this.seatWeight > 0.002) {
      const w = this.seatWeight;
      this.seatPose.reset();
      this.seatPose.leg('left', SEATED_LEGS);
      this.seatPose.leg('right', SEATED_LEGS);
      for (const bone of SEAT_LEG_BONES) {
        const i = poseBoneIndex(bone);
        f.q[i].slerp(this.seatPose.q[i], w);
      }
      const yaw = seat.legYaw * w;
      if (Math.abs(yaw) > 1e-4) {
        // The hips (and so the legs) turn right, the waist takes part of the turn back
        const iHips = poseBoneIndex('hips');
        const iSpine = poseBoneIndex('spine');
        const iChest = poseBoneIndex('chest');
        _spine.copy(f.q[iSpine]);
        f.q[iHips].premultiply(_yaw.setFromAxisAngle(_up, -yaw));
        f.q[iSpine].premultiply(_yaw.setFromAxisAngle(_up, yaw * 0.55));
        _fix
          .copy(_spine)
          .invert()
          .multiply(_yaw.setFromAxisAngle(_up, yaw * 0.45))
          .multiply(_spine);
        f.q[iChest].premultiply(_fix);
      }
    }
    // Waiting for the user (src/shared/animationReactions.ts)
    this.footTapWeight += (this.layers.footTap - this.footTapWeight) * Math.min(1, dt * 12);
    if (this.footTapWeight > 0.002) {
      const w = this.footTapWeight;
      const beat = Math.max(0, Math.sin(this.time * Math.PI * 4));
      f.add('rightFoot', -0.3 * beat * w);
      f.add('rightLowerLeg', 0.05 * beat * w);
      // the desk hides the legs from the camera
      f.add('chest', 0.014 * beat * w);
      f.add('head', 0.02 * beat * w, Math.sin(this.time * 0.9) * 0.22 * w, 0);
      f.hips.y += 0.004 * beat * w;
    }
    this.watchWeight += (this.layers.watch - this.watchWeight) * Math.min(1, dt * 12);
    if (this.watchWeight > 0.002) {
      const w = this.watchWeight;
      this.watchPose.reset();
      this.watchPose.arm('left', {
        down: 0.9,
        fwd: 0.8,
        yaw: -0.3,
        elbow: 1.75,
        pronate: 1.2,
        wrist: -0.25,
      });
      for (const bone of WATCH_BONES) {
        const i = poseBoneIndex(bone);
        f.q[i].slerp(this.watchPose.q[i], w);
      }
      f.hands.left.curl += (0.35 - f.hands.left.curl) * w;
      f.add('head', 0.3 * w, 0.3 * w, 0);
      f.add('neck', 0.08 * w, 0.1 * w, 0);
    }
    const nod = this.layers.nod;
    if (nod > 0.001) {
      f.add('head', nod * 0.42);
      f.add('neck', nod * 0.14);
      f.add('chest', nod * 0.06);
    }
    const t = this.time;
    const breathe = Math.sin(t * 1.9);
    f.add('chest', breathe * 0.014);
    f.add('spine', breathe * 0.006);
    f.hips.y += breathe * 0.004;
    f.add('leftUpperArm', 0, 0, breathe * 0.01);
    f.add('rightUpperArm', 0, 0, -breathe * 0.01);
    const fidget = this.fidgets.step(dt, {
      weight: this.layers.fidget,
      seated: this.params.seated,
    });
    if (fidget.active) this.applyFidget(f, fidget);

    this.lookWeight += (this.layers.lookAround - this.lookWeight) * Math.min(1, dt * 3);
    if (this.lookWeight > 0.001) {
      const w = this.lookWeight;
      f.add(
        'head',
        Math.sin(t * 0.7) * 0.06 * w,
        (Math.sin(t * 0.45) * 0.45 + Math.sin(t * 1.1) * 0.12) * w,
        0,
      );
      f.add('neck', 0, Math.sin(t * 0.45) * 0.15 * w, 0);
    }

    // Where the head turns to look (toward the monitor, the camera...): head and neck share it.
    const gaze = this.layers.gaze;
    const k = Math.min(1, dt * 5);
    this.gazeYaw += (gaze.yaw - this.gazeYaw) * k;
    this.gazePitch += (gaze.pitch - this.gazePitch) * k;
    this.gazeWeight += (gaze.weight - this.gazeWeight) * Math.min(1, dt * 3);
    if (this.gazeWeight > 0.001) {
      const w = this.gazeWeight;
      f.add('head', this.gazePitch * 0.6 * w, this.gazeYaw * 0.62 * w, 0);
      f.add('neck', this.gazePitch * 0.3 * w, this.gazeYaw * 0.3 * w, 0);
    }
    this.twistNow += (this.layers.twist - this.twistNow) * Math.min(1, dt * 6);
    if (Math.abs(this.twistNow) > 0.001) {
      f.add('chest', 0, this.twistNow * 0.65, 0);
      f.add('spine', 0, this.twistNow * 0.35, 0);
    }

    this.rig.setBlink(this.blink.update(dt));
    this.rig.setFingers?.(f.hands.left, f.hands.right);
    this.rig.setMouth?.(f.mouth);
    this.write(f);
  }

  private applyFidget(f: Pose, z: FidgetFrame): void {
    if ((z.hipsRoll !== 0 || z.hipsPitch !== 0) && !this.params.seated) {
      _fidgetDelta.setFromEuler(_fidgetEuler.set(z.hipsPitch, 0, z.hipsRoll));
      f.q[poseBoneIndex('hips')].multiply(_fidgetDelta);
      _fidgetInv.copy(_fidgetDelta).invert();
      f.q[poseBoneIndex('leftUpperLeg')].premultiply(_fidgetInv);
      f.q[poseBoneIndex('rightUpperLeg')].premultiply(_fidgetInv);
    }
    if (z.spinePitch !== 0 || z.spineRoll !== 0) f.add('spine', z.spinePitch, 0, z.spineRoll);
    if (z.chestPitch !== 0 || z.chestRoll !== 0 || z.chestYaw !== 0)
      f.add('chest', z.chestPitch, z.chestYaw, z.chestRoll);
    if (z.headPitch !== 0 || z.headYaw !== 0 || z.headRoll !== 0) {
      f.add('head', z.headPitch * 0.7, z.headYaw * 0.65, z.headRoll * 0.7);
      f.add('neck', z.headPitch * 0.3, z.headYaw * 0.35, z.headRoll * 0.3);
    }
    if (z.armLeft !== 0 || z.armRight !== 0) {
      f.add('leftUpperArm', 0, 0, z.armLeft);
      f.add('rightUpperArm', 0, 0, -z.armRight);
    }
    if (z.curl !== 0) {
      for (const side of ['left', 'right'] as const) {
        const hand = f.hands[side];
        hand.curl = Math.min(1, Math.max(0, hand.curl + z.curl));
      }
    }
  }

  private write(pose: Pose): void {
    const sx = this.rig.flipXZ ? -1 : 1;
    for (let i = 0; i < this.bones.length; i++) {
      const bone = this.bones[i];
      if (!bone) continue;
      const q = pose.q[i];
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
