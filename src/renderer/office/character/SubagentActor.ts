// A subagent's mini character

import { Group, Mesh, MeshBasicMaterial, PlaneGeometry, Vector3, type Object3D } from 'three';
import type { SubagentInfo } from '@shared/agent';
import type { VariantTint } from '@shared/character';
import { applyVariantTints } from './variantTint';
import { DESK_TOP_Y, type Placement } from '../scene/deskLayout';
import { MINI_SCALE } from '../scene/layout';
import { FolderProp } from './folder';
import { StatusLabel } from '../scene/StatusLabel';
import type { ActorContext, MovementEnv } from './CharacterActor';
import { AnimationPlayer } from './animationPlayer';
import { turnToward } from './locomotion';
import type { CharacterRig } from './CharacterRig';
import { HelperRig, HELPER_RIG_HEIGHT } from './HelperRig';
import { HELPER_CLIPS, TABLET_STATES } from './helperClips';
import { HelperTablet } from './helperTablet';
import { HELPER_HEIGHT, armChain, rawBone } from './helperLoad';
import { reachWith, type ArmChain } from './reachIk';
import { clipForMotion, type Motion } from './stateMap';
import type { ExpressionTarget } from './expressions';
import { procClip } from './catalogAll';
import { ANIMAL_MICRO_REFS, MICRO_REFS, microDelay } from '../lively/helperMicro';
import { animalProc } from './animal/animalCatalog';
import type { CharacterAnimator } from './animator';

type Phase = 'popping' | 'out' | 'working' | 'back' | 'giving' | 'vanishing' | 'finished';

/** What the mini needs from its parent when it hands the folder over */
export interface ParentHooks {
  nod(): void;
  lively(): boolean;
  // World position in front of the parent's chest (where the folder goes).
  anchor(out: Vector3): Vector3;
}

const SIZE = MINI_SCALE;

const FACE_WORKING: ExpressionTarget = { happy: 0.4, relaxed: 0.2 };
const FACE_WALKING: ExpressionTarget = { happy: 0.45 };
const FACE_GIVING: ExpressionTarget = { happy: 0.85 };
const FACE_TROUBLED: ExpressionTarget = { sad: 0.7 };
const FACE_CALLING: ExpressionTarget = { surprised: 0.8 };
/** Minis are small: the crowd keeps others this far from their centre */
export const MINI_RADIUS = 0.12;
const POP_SECONDS = 0.35;
/** Timeline of the hand-over after the mini is back (seconds): nod, folder flies, parent nods */
const GIVE_NOD_AT = 0.15;
const GIVE_FLY_AT = 0.55;
const GIVE_FLY_SECONDS = 0.45;
const GIVE_DONE_AT = 1.05;
const NOD_SECONDS = 0.8;
const FOLDER_SCALE = 0.42;
// Where the work tablet is held
const TABLET_HEIGHT = 0.37;
const TABLET_FORWARD = 0.12;
const ANIMAL_LAPTOP_FORWARD = 0.8;
const ANIMAL_WORK: Readonly<Record<string, string>> = {
  editing: 'proc:animal.type',
  reading: 'proc:animal.read',
  thinking: 'proc:animal.think',
  running: 'proc:animal.runCommand',
  web: 'proc:animal.sitLook',
};
const FOLLOW_TURN = 20;
const SETTLE_TURN = 8;

const easeOutBack = (x: number) => {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
};

const _label = new Vector3();

const _from = new Vector3();
const _grip = new Vector3();
const _pole = new Vector3();
const _fwd = new Vector3();
const _lat = new Vector3();
const _to = new Vector3();
const _mouth = new Vector3();
const _projected = { x: 0, y: 0, visible: true };

export class SubagentActor {
  readonly group = new Group();
  private readonly rig: CharacterRig;
  private readonly hasCharacter: boolean;
  private readonly player: CharacterAnimator;
  private readonly animal: boolean;
  private readonly label: StatusLabel;
  private readonly shadow: Mesh;
  /** The small work tablet it holds while it works (hands and face stay visible: see helperClips.ts) */
  private readonly tablet: HelperTablet;
  private arms: { left: ArmChain | null; right: ArmChain | null } | null = null;
  private readonly accent: string;
  private readonly scene: Object3D;
  private phase: Phase = 'popping';
  private phaseTime = 0;
  private info: SubagentInfo;
  private env: MovementEnv;
  /** The mini's id in the crowd and the spot allocator ("<agent id>/<subagent id>") */
  private crowdId: string;
  private spot: Placement | null = null;
  private yaw: number;
  private stride = 0;
  private scale = 0.001;
  private vanishFrom = 1;
  private popK = 0;
  private folder: FolderProp | null = null;
  private folderFlight = 0;
  private nodTime = 99;
  private nodded = false;
  private parentNodded = false;
  private carry = 0;
  private microIn = microDelay(Math.random);
  private micro: { ref: string; left: number } | null = null;
  private face: ExpressionTarget | null = null;

  constructor(
    info: SubagentInfo,
    parentAccent: string,
    ctx: ActorContext,
    env: MovementEnv,
    crowdId: string,
    private readonly parent: ParentHooks,
    // A small copy of the parent's character (a VRM mini). Without one the code-built mini is used.
    miniRig: CharacterRig | null = null,
  ) {
    this.info = info;
    this.env = env;
    this.crowdId = crowdId;

    this.rig =
      miniRig ?? new HelperRig({ accent: parentAccent, size: HELPER_HEIGHT / HELPER_RIG_HEIGHT });
    this.hasCharacter = !!miniRig;
    this.group.add(this.rig.root);
    this.animal = !!this.rig.animal && !!this.rig.createAnimator;
    this.player = this.animal
      ? this.rig.createAnimator!()
      : new AnimationPlayer(this.rig, Math.random, HELPER_CLIPS);
    this.player.params.sitDrop = 0;

    // People hold the tablet (hands on its sides); an animal sits in front of it, open on the floor
    // like a laptop
    this.tablet = new HelperTablet(
      parentAccent,
      this.animal
        ? { floor: true, scale: Math.min(0.9, Math.max(0.5, this.rig.height / 0.5)) }
        : {},
    );
    if (this.animal) this.tablet.group.position.set(0, 0, this.rig.height * ANIMAL_LAPTOP_FORWARD);
    else this.tablet.group.position.set(0, this.rig.height * TABLET_HEIGHT, TABLET_FORWARD);
    this.group.add(this.tablet.group);

    this.shadow = new Mesh(
      new PlaneGeometry(0.55, 0.55),
      new MeshBasicMaterial({ map: ctx.shadowTexture, transparent: true, depthWrite: false }),
    );
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.position.y = 0.012;
    this.group.add(this.shadow);

    this.accent = parentAccent;
    this.scene = ctx.parent;
    this.label = new StatusLabel(ctx.labelLayer, parentAccent, true);
    this.label.setText(info.label || info.description);
    this.label.setVisual(info.visual);
    ctx.parent.add(this.group);

    // Steps out next to the parent's chair (a walkable spot beside the desk).
    const start = env.slot.approach;
    this.yaw = start.yaw;
    env.crowd.add(crowdId, start, { radius: MINI_RADIUS, yaw: start.yaw });
    this.group.position.set(start.x, 0, start.z);
    this.group.scale.setScalar(this.scale);
  }

  get finished(): boolean {
    return this.phase === 'finished';
  }

  setInfo(info: SubagentInfo): void {
    this.info = info;
    if (this.phase === 'back' || this.phase === 'giving') return;
    this.label.setText(info.label || info.description);
    this.label.setVisual(info.visual);
  }

  setEnv(env: MovementEnv, crowdId: string): void {
    this.env.spots.release(this.crowdId);
    this.env = env;
    this.crowdId = crowdId;
    let at: Placement = env.slot.approach;
    if (this.phase === 'out' || this.phase === 'working') {
      this.spot = env.spots.claim(crowdId, 'work');
      at = this.spot;
      this.phase = 'working';
    } else {
      this.spot = null;
      if (this.phase === 'back' || this.phase === 'giving') {
        this.dropFolder();
        this.phase = 'vanishing';
        this.phaseTime = 0;
        this.vanishFrom = this.scale;
      }
    }
    if (!env.crowd.has(crowdId)) {
      env.crowd.add(crowdId, at, { radius: MINI_RADIUS, yaw: at.yaw });
    }
    this.yaw = at.yaw;
  }

  dress(tints: readonly VariantTint[] | null): void {
    if (this.hasCharacter) applyVariantTints(this.rig.root, tints);
  }

  // the subagent is done: walk back to the desk and vanish.
  retire(): void {
    if (
      this.phase === 'back' ||
      this.phase === 'giving' ||
      this.phase === 'vanishing' ||
      this.phase === 'finished'
    ) {
      return;
    }
    this.phase = 'back';
    this.phaseTime = 0;
    this.env.spots.release(this.crowdId);
    this.spot = null;
    this.label.setText('Bringing the result back');
    // The result goes back in a small folder in the parent's color
    this.folder = new FolderProp(this.accent, this.info.description);
    this.folder.setScale(0.001);
    this.scene.add(this.folder.group);
    this.folderFlight = 0;
    this.nodded = false;
    this.parentNodded = false;
    this.walkTo(this.env.slot.approach);
  }

  private walkTo(target: Placement): void {
    const { crowd } = this.env;
    const w = crowd.get(this.crowdId);
    if (!w) return;
    if (w.state !== 'walking' && w.state !== 'running') {
      crowd.teleport(this.crowdId, { x: w.x, z: w.z }, this.yaw);
    }
    crowd.plan(this.crowdId, target);
  }

  update(dt: number): void {
    if (this.phase === 'finished') return;
    this.phaseTime += dt;
    const { crowd, slot } = this.env;
    const w = crowd.get(this.crowdId);
    if (!w) return;
    let moving = w.state === 'walking' || w.state === 'running';

    switch (this.phase) {
      case 'popping': {
        const k = Math.min(1, this.phaseTime / POP_SECONDS);
        this.scale = Math.max(0.001, easeOutBack(k));
        this.popK = k;
        if (k >= 1) {
          this.phase = 'out';
          this.phaseTime = 0;
          this.spot = this.env.spots.claim(this.crowdId, 'work');
          this.walkTo(this.spot);
          moving = w.state === 'walking' || w.state === 'running';
        }
        break;
      }
      case 'out':
        if (!moving) {
          this.phase = 'working';
          this.phaseTime = 0;
        }
        break;
      case 'working':
        break;
      case 'back':
        this.scale += (1 - this.scale) * Math.min(1, dt * 10);
        if (!moving) {
          this.phase = 'giving';
          this.phaseTime = 0;
        }
        break;
      case 'giving':
        this.updateGiving();
        break;
      case 'vanishing': {
        const k = Math.min(1, this.phaseTime / POP_SECONDS);
        this.scale = Math.max(0.001, this.vanishFrom * (1 - k));
        if (k >= 1) {
          this.phase = 'finished';
          this.group.visible = false;
        }
        break;
      }
    }

    if (moving) {
      this.yaw = turnToward(this.yaw, w.yaw, FOLLOW_TURN * dt);
    } else {
      // Handing the folder over: face the parent (who sits at the seat).
      const face =
        this.phase === 'giving'
          ? Math.atan2(slot.seat.x - w.x, slot.seat.z - w.z)
          : this.phase === 'working' && this.spot
            ? this.spot.yaw
            : slot.approach.yaw;
      this.yaw = turnToward(this.yaw, face, SETTLE_TURN * dt);
    }
    const motion: Motion = !moving
      ? 'stand'
      : w.waiting
        ? 'wait'
        : w.state === 'running'
          ? 'run'
          : 'walk';
    if (motion === 'walk' || motion === 'run') this.stride += w.speed * dt;

    // The helper works standing up; its clip follows its own visual state (from events with
    // parentId).
    this.player.params.seated = false;
    // (a person's cycle is per world unit over the helper's own scale; an animal's animator
    // measures its own stride)
    this.player.params.walkPhase = this.animal
      ? this.stride * (motion === 'run' ? 6 : 8)
      : (this.stride * (motion === 'run' ? 6 : 8)) / SIZE;
    this.player.layers.lookAround = 0;
    const holding = this.folder !== null && this.folderFlight < 1 ? 1 : 0;
    this.carry += (holding - this.carry) * Math.min(1, dt * 9);
    this.player.layers.carry = this.carry;
    this.nodTime += dt;
    const nodK = this.nodTime / NOD_SECONDS;
    this.player.layers.nod = nodK < 1 ? Math.max(0, Math.sin(nodK * Math.PI * 3)) : 0;
    const visual = this.phase === 'working' ? this.info.visual : 'idle';
    const lively = motion === 'stand' && this.phase === 'working' && this.parent.lively();
    this.stepMicro(dt, lively);
    // an animal fidgets (a turn of the head, a flick of the tail) while it works and the office is
    // lively
    if (this.animal) this.player.layers.fidget = lively && this.micro === null ? 1 : 0;
    // The tablet is in its hands while it works standing at its spot
    this.tablet.setVisual(this.info.visual);
    this.tablet.step(
      dt,
      this.phase === 'working' &&
        motion === 'stand' &&
        this.micro === null &&
        TABLET_STATES.has(this.info.visual),
    );
    this.tablet.update(dt);
    this.setFace(
      this.phase === 'giving'
        ? FACE_GIVING
        : this.phase !== 'working'
          ? FACE_WALKING
          : visual === 'error'
            ? FACE_TROUBLED
            : visual === 'needs_approval'
              ? FACE_CALLING
              : FACE_WORKING,
    );
    // Where the helper is this frame (the arms reach for the tablet in world space, so the
    // transform comes first)
    if (this.phase === 'popping') {
      // hop out of the desk: from the desk top to the floor beside the chair, in an arc
      const k = this.popK;
      const e = k * k * (3 - 2 * k);
      const c = this.env.slot.center;
      this.group.position.set(
        c.x + (w.x - c.x) * e,
        DESK_TOP_Y * (1 - e) + Math.sin(Math.PI * k) * 0.25,
        c.z + (w.z - c.z) * e,
      );
    } else {
      this.group.position.set(w.x, 0, w.z);
    }
    this.group.rotation.y = this.yaw;
    this.group.scale.setScalar(this.scale);
    this.group.updateMatrixWorld(true);
    this.player.play(this.micro?.ref ?? this.clipRef(visual, motion));
    this.player.update(dt);
    this.rig.update(dt);
    this.holdTablet();
    this.updateFolder();
  }

  private setFace(face: ExpressionTarget): void {
    if (face === this.face) return;
    this.face = face;
    this.rig.setFace?.(face);
  }

  private clipRef(visual: SubagentInfo['visual'], motion: Motion): string {
    if (!this.animal) return clipForMotion(visual, motion);
    if (motion === 'run') return 'proc:animal.trotRun';
    if (motion === 'walk') return 'proc:animal.trot';
    if (this.phase === 'working') return ANIMAL_WORK[visual] ?? 'proc:animal.sit';
    return 'proc:animal.stand';
  }

  private holdTablet(): void {
    const amount = this.tablet.amount;
    if (this.animal || amount < 0.02) return;
    this.arms ??= {
      left: armChain(this.rig, 'left'),
      right: armChain(this.rig, 'right'),
    };
    _fwd.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    _lat.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw)); // the helper's left
    for (const side of ['left', 'right'] as const) {
      const chain = this.arms[side];
      if (!chain) continue;
      this.tablet.gripWorld(side, _grip);
      _pole
        .set(0, -1, 0)
        .addScaledVector(_lat, side === 'left' ? 0.45 : -0.45)
        .addScaledVector(_fwd, -0.3);
      reachWith(chain, _grip, _pole, amount);
    }
  }

  /** The helper's small things (lively/helperMicro.ts) */
  private stepMicro(dt: number, allowed: boolean): void {
    if (!allowed) {
      this.micro = null;
      this.microIn = Math.max(this.microIn, 4);
      return;
    }
    if (this.micro) {
      this.micro.left -= dt;
      if (this.micro.left <= 0) this.micro = null;
      return;
    }
    this.microIn -= dt;
    if (this.microIn > 0) return;
    const refs: readonly string[] = this.animal ? ANIMAL_MICRO_REFS : MICRO_REFS;
    const ref = refs[Math.floor(Math.random() * refs.length)]!;
    const id = ref.slice('proc:'.length);
    const seconds = (this.animal ? animalProc(id)?.duration : procClip(id)?.duration) ?? 3;
    this.micro = { ref, left: seconds };
    this.microIn = microDelay(Math.random);
  }

  private updateFolder(): void {
    const folder = this.folder;
    if (!folder) return;
    // The folder pops up in the mini's hands when it starts back (0.3 s), then stays full size
    const grow = this.phase === 'back' ? Math.min(1, this.phaseTime / 0.3) : 1;
    if (this.folderFlight <= 0 || this.phase !== 'giving') {
      // Held in front of the mini's chest (an animal carries it in its mouth).
      const h = this.rig.height * 0.5 * this.scale;
      if (this.animal && this.rig.carryPoint?.('mouth', _mouth)) folder.group.position.copy(_mouth);
      else
        folder.group.position.set(
          this.group.position.x + Math.sin(this.yaw) * 0.17 * this.scale,
          this.group.position.y + h,
          this.group.position.z + Math.cos(this.yaw) * 0.17 * this.scale,
        );
      folder.group.rotation.y = this.yaw;
      folder.setScale(FOLDER_SCALE * grow * this.scale);
      return;
    }
    const k = Math.min(1, this.folderFlight);
    if (this.animal && this.rig.carryPoint?.('mouth', _mouth)) _from.copy(_mouth);
    else
      _from.set(
        this.group.position.x + Math.sin(this.yaw) * 0.17,
        this.group.position.y + this.rig.height * 0.5,
        this.group.position.z + Math.cos(this.yaw) * 0.17,
      );
    this.parent.anchor(_to);
    const e = k * k * (3 - 2 * k);
    folder.group.position.lerpVectors(_from, _to, e);
    folder.group.position.y += Math.sin(Math.PI * k) * 0.12;
    folder.setScale(FOLDER_SCALE * (1 - 0.35 * e));
  }

  private updateGiving(): void {
    const t = this.phaseTime;
    if (!this.nodded && t >= GIVE_NOD_AT) {
      this.nodded = true;
      this.nodTime = 0;
    }
    if (t >= GIVE_FLY_AT) {
      this.folderFlight = Math.min(1, (t - GIVE_FLY_AT) / GIVE_FLY_SECONDS);
      if (this.folderFlight >= 1 && !this.parentNodded) {
        this.parentNodded = true;
        this.parent.nod(); // the parent takes it with a nod
        this.dropFolder();
      }
    }
    if (t >= GIVE_DONE_AT) {
      this.phase = 'vanishing';
      this.phaseTime = 0;
      this.vanishFrom = this.scale;
    }
  }

  private dropFolder(): void {
    this.folder?.dispose();
    this.folder = null;
  }

  private wantsLabel(): boolean {
    return this.phase === 'working' && this.info.visual === 'error';
  }

  placeLabel(
    project: (world: Vector3, out: { x: number; y: number; visible: boolean }) => void,
  ): void {
    const out = _projected;
    // the raw head bone: the chibi proportions live on the model's own skeleton, not the normalized
    // one
    rawBone(this.rig, 'head')?.getWorldPosition(_label);
    _label.y += this.animal ? 0.26 : 0.3;
    project(_label, out);
    this.label.setVisible(out.visible && this.wantsLabel());
    this.label.place(out.x, out.y);
  }

  dispose(): void {
    this.dropFolder();
    this.env.crowd.remove(this.crowdId);
    this.env.spots.release(this.crowdId);
    this.label.dispose();
    this.tablet.dispose();
    this.rig.dispose();
    this.shadow.geometry.dispose();
    (this.shadow.material as MeshBasicMaterial).dispose();
    this.group.removeFromParent();
  }
}
