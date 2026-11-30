import { Quaternion, Vector3, LoopOnce, LoopRepeat, type AnimationAction } from 'three';
import type { Layers } from '../animationPlayer';
import { FidgetScheduler } from '../fidget';
import type { CharacterAnimator } from '../animator';
import type { Clip, ClipParams } from '../clips';
import { ANIMAL_BONES, type AnimalBone, type AnimalRig, type RootPose } from './AnimalRig';
import { animalProc, type AnimalPoseApi } from './animalCatalog';
import { measureLegs, type LegTable } from './animalLegs';

const FADE_SECONDS = 0.25;

const STRIDE: Record<'pug' | 'cat', { walk: number; run: number }> = {
  pug: { walk: 0.62, run: 1.0 },
  cat: { walk: 0.7, run: 1.1 },
};

const STRIDE_OF_HEIGHT: Readonly<Record<string, { walk: number; run: number }>> = {
  pug: { walk: 0.72, run: 1.25 },
  dog: { walk: 0.76, run: 1.32 },
  cat: { walk: 0.7, run: 1.2 },
};
const WALK_PHASE_PER_UNIT = 8;
const RUN_PHASE_PER_UNIT = 6;

export function strideOf(rig: AnimalRig): { walk: number; run: number } {
  if (rig.stride) return rig.stride;
  const f = STRIDE_OF_HEIGHT[rig.kind];
  return f ? { walk: f.walk * rig.height, run: f.run * rig.height } : STRIDE[rig.species];
}

interface Snapshot {
  q: Quaternion[];
  hips: Vector3;
}

export class AnimalAnimator implements CharacterAnimator {
  readonly params: ClipParams = { seated: false, sitDrop: 0, walkPhase: 0 };
  readonly layers: Layers = {
    lookAround: 0,
    nod: 0,
    carry: 0,
    gaze: { yaw: 0, pitch: 0, weight: 0 },
    seat: { weight: 0, legYaw: 0 },
    footTap: 0,
    twist: 0,
    watch: 0,
    fidget: 0,
  };

  private readonly fidgets = new FidgetScheduler(Math.floor(Math.random() * 4294967296), 'animal');
  private clipId: string | null = null;
  private clipTime = 0;
  private fade = 1;
  private fadeSeconds = FADE_SECONDS;
  private time = 0;
  private action: AnimationAction | null = null;
  private readonly from: Snapshot;
  private readonly bones: AnimalBone[];
  private readonly rootPose: RootPose = { x: 0, y: 0, z: 0, pitch: 0, roll: 0 };
  private rootFrom: RootPose = { x: 0, y: 0, z: 0, pitch: 0, roll: 0 };
  private lookWeight = 0;
  private gazeYaw = 0;
  private gazePitch = 0;
  private gazeWeight = 0;
  /** seconds a one-shot clip (Jump, Death) has left, for the pose that holds its last frame */
  private readonly pose: PoseApiImpl;

  constructor(private readonly rig: AnimalRig) {
    this.bones = ANIMAL_BONES.filter((b) => rig.has(b));
    this.from = { q: this.bones.map(() => new Quaternion()), hips: new Vector3() };
    this.pose = new PoseApiImpl(rig, this.params);
    measureLegs(rig);
    this.time = Math.random() * 10;
  }

  get fidgetScheduler(): FidgetScheduler {
    return this.fidgets;
  }

  get elapsed(): number {
    return this.clipTime;
  }

  get current(): string | null {
    return this.clipId;
  }

  setClipResolver(resolver: ((name: string) => Clip | null) | null): void {
    void resolver;
  }

  offsetTime(seconds: number): void {
    this.time += seconds;
  }

  substituteGaits = true;

  private resolveGait(id: string): string {
    if (!this.substituteGaits || !(this.rig.kind in STRIDE_OF_HEIGHT)) return id;
    return id === 'clip:Walk' ? 'proc:animal.trot' : id === 'clip:Run' ? 'proc:animal.trotRun' : id;
  }

  play(requested: string, startAt = 0, fade = FADE_SECONDS): void {
    const id = this.resolveGait(requested);
    if (id === this.clipId) return;
    this.snapshot();
    this.fade = this.clipId === null ? 1 : 0;
    this.fadeSeconds = Math.max(0.05, fade);
    this.clipId = id;
    this.clipTime = startAt;
    this.rootFrom = { ...this.rootPose };
    this.action?.stop();
    this.action = null;
    if (id.startsWith('clip:')) {
      const clip = this.rig.clips.get(id.slice(5));
      if (clip) {
        const action = this.rig.mixer.clipAction(clip);
        action.reset();
        action.setLoop(
          clip.name === 'Jump' || clip.name === 'Death' ? LoopOnce : LoopRepeat,
          Infinity,
        );
        action.clampWhenFinished = true;
        action.enabled = true;
        action.time = startAt;
        action.play();
        this.action = action;
      }
    }
  }

  private snapshot(): void {
    this.bones.forEach((name, i) => {
      const node = this.rig.bones.get(name)!.node;
      this.from.q[i]!.copy(node.quaternion);
    });
    const hips = this.rig.bones.get('hips') ?? this.rig.bones.get('body');
    if (hips) this.from.hips.copy(hips.node.position);
  }

  update(dt: number): void {
    if (this.clipId === null) return;
    this.time += dt;
    this.clipTime += dt;
    this.fade = Math.min(1, this.fade + dt / this.fadeSeconds);
    const rig = this.rig;
    const id = this.clipId;

    if (id.startsWith('clip:')) {
      const name = id.slice(5);
      // A clip only writes the bones it keys
      rig.resetToRest();
      const stride = strideOf(rig);
      if (name === 'Walk' || name === 'Run' || name === 'Walking') {
        // Locomotion follows the distance walked so the paws do not slide.
        const run = name === 'Run';
        const perUnit = run ? RUN_PHASE_PER_UNIT : WALK_PHASE_PER_UNIT;
        const duration = this.action?.getClip().duration ?? 1;
        const cycles = this.params.walkPhase / perUnit / (run ? stride.run : stride.walk);
        if (this.action) {
          this.action.paused = true;
          this.action.time = (cycles % 1) * duration;
        }
        rig.mixer.update(0);
      } else {
        rig.mixer.update(dt);
      }
      this.rootPose.x =
        this.rootPose.z =
        this.rootPose.y =
        this.rootPose.pitch =
        this.rootPose.roll =
          0;
    } else {
      rig.mixer.stopAllAction();
      rig.resetToRest();
      this.pose.begin(this.clipTime, this.time);
      const fn = animalProc(id.startsWith('proc:') ? id.slice(5) : id)?.fn;
      if (fn) fn(this.pose, this.clipTime);
      rig.syncFootControllers();
      Object.assign(this.rootPose, this.pose.root);
    }

    // Additive layers: a quick nod, where the head looks, an idle look-around and breathing.
    const nod = this.layers.nod;
    if (nod > 0.001) {
      rig.addBoneRotation('head', nod * 0.5);
      rig.addBoneRotation('neck', nod * 0.16);
    }
    const k = Math.min(1, dt * 5);
    this.gazeYaw += (this.layers.gaze.yaw - this.gazeYaw) * k;
    this.gazePitch += (this.layers.gaze.pitch - this.gazePitch) * k;
    this.gazeWeight += (this.layers.gaze.weight - this.gazeWeight) * Math.min(1, dt * 3);
    if (this.gazeWeight > 0.001) {
      const w = this.gazeWeight;
      rig.addBoneRotation('head', this.gazePitch * 0.5 * w, this.gazeYaw * 0.6 * w);
      rig.addBoneRotation('neck', this.gazePitch * 0.25 * w, this.gazeYaw * 0.3 * w);
    }
    this.lookWeight += (this.layers.lookAround - this.lookWeight) * Math.min(1, dt * 3);
    if (this.lookWeight > 0.001) {
      const w = this.lookWeight;
      const t = this.time;
      rig.addBoneRotation(
        'head',
        Math.sin(t * 0.7) * 0.05 * w,
        (Math.sin(t * 0.45) * 0.42 + Math.sin(t * 1.1) * 0.1) * w,
      );
    }
    const breathe = Math.sin(this.time * 2.1);
    rig.addBoneRotation('torso', breathe * 0.012);
    // The fidget layer (fidget.ts)
    const fidget = this.fidgets.step(dt, {
      weight: this.layers.fidget,
      seated: this.params.seated,
    });
    if (fidget.active) {
      if (fidget.headPitch !== 0 || fidget.headYaw !== 0 || fidget.headRoll !== 0) {
        rig.addBoneRotation(
          'head',
          fidget.headPitch * 0.7,
          fidget.headYaw * 0.65,
          fidget.headRoll * 0.7,
        );
        rig.addBoneRotation(
          'neck',
          fidget.headPitch * 0.3,
          fidget.headYaw * 0.35,
          fidget.headRoll * 0.3,
        );
      }
      if (fidget.spineRoll !== 0) rig.addBoneRotation('torso', 0, 0, fidget.spineRoll);
      if (fidget.tailYaw !== 0) {
        for (let i = 1; i <= 4; i++)
          rig.addBoneRotation(`tail${i}` as AnimalBone, 0, fidget.tailYaw * (0.5 + i * 0.2), 0);
      }
    }

    // Cross-fade from what was on screen when the ref changed.
    if (this.fade < 1) {
      const f = this.fade * this.fade * (3 - 2 * this.fade);
      this.bones.forEach((name, i) => {
        const node = rig.bones.get(name)!.node;
        node.quaternion.copy(this.from.q[i]!).slerp(node.quaternion, f);
      });
      const r = this.rootFrom;
      const p = this.rootPose;
      rig.setRootPose({
        x: r.x + (p.x - r.x) * f,
        y: r.y + (p.y - r.y) * f,
        z: r.z + (p.z - r.z) * f,
        pitch: r.pitch + (p.pitch - r.pitch) * f,
        roll: r.roll + (p.roll - r.roll) * f,
      });
    } else {
      rig.setRootPose(this.rootPose);
    }
  }
}

class PoseApiImpl implements AnimalPoseApi {
  readonly root: RootPose = { x: 0, y: 0, z: 0, pitch: 0, roll: 0 };
  clock = 0;
  private t = 0;

  constructor(
    private readonly rig: AnimalRig,
    readonly params: ClipParams,
  ) {}

  get species(): 'pug' | 'cat' {
    return this.rig.species;
  }

  get stride(): { walk: number; run: number } {
    return strideOf(this.rig);
  }

  get size(): number {
    return this.rig.height;
  }

  get legs(): LegTable | null {
    return measureLegs(this.rig);
  }

  get rump(): { y: number; z: number } {
    return this.rig.rump;
  }

  get core(): { y: number; z: number } {
    return this.rig.core;
  }

  begin(t: number, clock: number): void {
    this.t = t;
    this.clock = clock;
    this.root.x = this.root.y = this.root.z = this.root.pitch = this.root.roll = 0;
  }

  get time(): number {
    return this.t;
  }

  has(bone: AnimalBone): boolean {
    return this.rig.has(bone);
  }

  rot(bone: AnimalBone, pitch: number, yaw = 0, roll = 0): void {
    this.rig.setBoneRotation(bone, pitch, yaw, roll);
  }

  move(bone: AnimalBone, x: number, y: number, z: number): void {
    this.rig.setBoneOffset(bone, x, y, z);
  }
}
