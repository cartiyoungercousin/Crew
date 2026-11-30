// The user's avatar: the character that is YOU in the office

import {
  BoxGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  Vector3,
  type Object3D,
  type Texture,
} from 'three';
import type { AnimState, CharacterDef } from '@shared/character';
import type { OwnerAction } from '@shared/ownerAction';
import { AnimationPlayer } from '../character/animationPlayer';
import type { CharacterAnimator } from '../character/animator';
import type { CharacterRig } from '../character/CharacterRig';
import { faceFor } from '../character/expressions';
import { gazeAngles } from '../character/gaze';
import { turnToward } from '../character/locomotion';
import type { CharacterHost } from '../character/registry';
import { measureRig } from '../character/rigMetrics';
import type { Crowd } from '../scene/crowd';
import { CAMERA_FACING_YAW, CHARACTER_SCALE } from '../scene/layout';
import { CaptionBubble } from '../scene/CaptionBubble';
import type { DeskSlot, OfficeLayout, Placement } from '../scene/deskLayout';
import type { Rect } from '../scene/bubbleStack';
import { bump } from '../character/clips';
import { HeldGrip } from './heldGrip';
import { SHAKE_SECONDS, SIP_MUG_IN, SIP_MUG_OUT, SIP_START } from './heldItems';
import {
  blendPose,
  droppedOnSeat,
  easeInOut,
  lapPaperPose,
  matrixForPose,
  poseOfMatrix,
  type WorldPose,
} from './ownerLap';
import {
  flipAmount,
  ANIMAL_REFS,
  HUMANOID_REFS,
  LOUNGE_HIPS_Y,
  type OwnerRefName,
} from './ownerPoses';
import { LoungeSitter, SEAT_SHAPES } from '../character/loungeFit';
import { nextIdle, ownerKeepsOfficeAwake, type IdleKind } from './ownerIdle';
import { OwnerProps, PinnedCard, type PaperState } from './ownerProps';
import { OwnerReactionQueue, reactionFor, type Gesture, type Reaction } from './ownerReactions';

export const OWNER_WALKER_ID = '__owner__';
const POSE_SEAT_Y = (height: number): number => LOUNGE_HIPS_Y - height * 0.042;
const FOLLOW_TURN = 20;
const SETTLE_TURN = 8;
const WALK_PHASE_PER_UNIT = 8;
const RUN_PHASE_PER_UNIT = 6;
const HEAD_TOP_OFFSET = 0.12 * CHARACTER_SCALE;
const FOLDED_IN_HAND = { p: [0, -0.06, 0.05], r: [0, 0, 0] } as const;
const NOD_SECONDS = 0.8;
const PAPER_LEFT_FROM = 0.1;
const PAPER_LEFT_TO = SIP_MUG_OUT + 0.15;
const SHAKE_EVERY: readonly [number, number] = [14, 32];
const ARRIVE_EPS = 0.12;
const PAPER_TO_LAP_SECONDS = 0.5;
const PAPER_TO_HANDS_SECONDS = 0.4;
const PAPER_DROP_SECONDS = 0.3;
const SPEAK_SECONDS = 3.0;
const AGENT_NOD_AT = 0.9;

export interface OwnerContext {
  parent: Object3D;
  labelLayer: HTMLElement;
  shadowTexture: Texture;
  characters: CharacterHost;
}

// What the avatar needs from the office, handed over again whenever the room is rebuilt.
export interface OwnerEnv {
  layout: OfficeLayout;
  crowd: Crowd;
  // The desk an agent sits at (null when it is gone).
  slotOf(agentId: string): DeskSlot | null;
  nodAgent(agentId: string): boolean;
  headOf(agentId: string): Vector3 | null;
  // Agents that are working right now (for the idle "glance at the busy agents").
  busyAgents(): readonly string[];
  whiteboardX(): number | null;
}

type Step =
  | {
      k: 'play';
      ref: OwnerRefName;
      seconds: number;
      seated: boolean;
      fade?: number;
      bubble?: string;
      paper?: PaperState;
      /** Ramp the paper's fold over this many seconds */
      fold?: number;
      look?: string | null;
      at?: { t: number; fn: () => void }[];
    }
  | { k: 'go'; to: Placement; brisk?: boolean }
  | { k: 'seat' };

const _head = new Vector3();
const _target = new Vector3();
const _look = new Vector3();
const _anchor = new Vector3();

export class OwnerAvatar {
  readonly group = new Group();
  private readonly restHolder = new Group();
  readonly hitbox: Mesh;
  /** the head in label-layer pixels: where the bubble and the "You" tag hang */
  readonly headPoint = { x: 0, y: 0, visible: true };
  readonly headWorld = new Vector3();
  // Bounces and glides are off: a static reading pose, gestures only.
  reducedMotion = false;

  private rig: CharacterRig | null = null;
  private def: CharacterDef | null = null;
  private player: CharacterAnimator | null = null;
  private refs: Readonly<Record<OwnerRefName, string>> = HUMANOID_REFS;
  private characterId: string | null = null;
  private revision = 0;
  private loadToken = 0;
  private shown = true;

  private readonly shadow: Mesh;
  private readonly props = new OwnerProps();
  private grip: HeldGrip | null = null;
  private gripAmount = 0;
  private paperMode: 'hands' | 'rest' | 'chest' | null = null;
  private paperLast: WorldPose | null = null;
  private paperFrom: WorldPose | null = null;
  private paperEase = 1;
  private paperEaseSeconds = PAPER_TO_LAP_SECONDS;
  // The lap pose the paper had when the avatar last sat; it is dropped on the beanbag when the
  // avatar gets up
  private restPose: WorldPose | null = null;
  private restDropped = false;
  private mugAmount = 0;
  private shakeStart = -Infinity;
  private nextShake = 0;
  private readonly bubble: CaptionBubble;
  private readonly tag: HTMLDivElement;
  private tagOn = false;
  private readonly cards: PinnedCard[] = [];
  private readonly queue = new OwnerReactionQueue();

  private env: OwnerEnv;
  private yaw = CAMERA_FACING_YAW;
  private stride = 0;
  private time = 0;
  private seatedAmount = 1;
  /** How this body fits the beanbag (loungeFit.ts) */
  private sitter: LoungeSitter | null = null;
  private lounging = true;
  /** A walk the crowd is running for us (a step, or the HandoffAnimator's task) */
  private walkingTo: Placement | null = null;
  private steps: Step[] = [];
  private stepIndex = -1;
  private stepTime = 0;
  private stepFired = 0;
  private idleKind: IdleKind = 'read';
  private idleUntil = 0;
  private idleStarted = 0;
  private idlePrev: IdleKind | null = null;
  private gestureLook: string | null = null;
  private currentRef: string | null = null;
  private bubbleText: string | null = null;
  private lastHour = 12;

  private taskOn = false;
  private taskFaceYaw: number | null = null;
  private carryTarget = 0;
  private carryAmount = 0;
  private nodTime = 99;
  private cueRef: string | null = null;
  private cueUntil = 0;

  constructor(
    private readonly ctx: OwnerContext,
    env: OwnerEnv,
  ) {
    this.env = env;
    ctx.parent.add(this.group);
    ctx.parent.add(this.restHolder);
    this.restHolder.name = 'OwnerPaperRest';
    this.restHolder.visible = false;
    this.group.name = 'OwnerAvatar';
    this.group.visible = false;

    this.shadow = new Mesh(
      new PlaneGeometry(0.95 * CHARACTER_SCALE, 0.95 * CHARACTER_SCALE),
      new MeshBasicMaterial({ map: ctx.shadowTexture, transparent: true, depthWrite: false }),
    );
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.position.y = 0.012;
    this.group.add(this.shadow);
    this.hitbox = new Mesh(new BoxGeometry(0.8, 1.5, 0.8), new MeshBasicMaterial());
    this.hitbox.visible = false;
    this.hitbox.userData.ownerAvatar = true;
    this.group.add(this.hitbox);

    this.bubble = new CaptionBubble(ctx.labelLayer, '#8E9BEA');
    this.bubble.element.classList.add('owner-bubble');
    this.tag = document.createElement('div');
    this.tag.className = 'owner-tag';
    this.tag.textContent = 'You';
    this.tag.style.display = 'none';
    ctx.labelLayer.appendChild(this.tag);

    const seat = env.layout.ownerSpot.seat;
    this.yaw = seat.yaw;
    env.crowd.add(OWNER_WALKER_ID, seat, { yaw: seat.yaw, radius: 0.22 });
    this.group.position.set(seat.x, 0, seat.z);
  }

  // Become this roster character (null = nobody: the avatar is hidden).
  setCharacter(id: string | null, revision = 0): void {
    if (id === this.characterId && revision === this.revision && (this.rig || id === null)) return;
    this.characterId = id;
    this.revision = revision;
    const token = ++this.loadToken;
    if (!id) {
      this.removeRig();
      this.group.visible = false;
      return;
    }
    void this.ctx.characters.loadRig(id).then((loaded) => {
      if (token !== this.loadToken) {
        loaded?.rig.dispose();
        return;
      }
      if (!loaded) return;
      this.installRig(loaded.rig, this.ctx.characters.get(id)?.def ?? null);
    });
  }

  get currentCharacterId(): string | null {
    return this.characterId;
  }

  private removeRig(): void {
    if (!this.rig) return;
    this.props.paper.removeFromParent();
    this.props.mug.removeFromParent();
    this.group.remove(this.rig.root);
    this.rig.dispose();
    this.rig = null;
    this.player = null;
    this.grip = null;
    this.gripAmount = 0;
    this.mugAmount = 0;
    this.paperMode = null;
    this.paperLast = null;
    this.paperFrom = null;
    this.restPose = null;
  }

  private installRig(rig: CharacterRig, def: CharacterDef | null): void {
    this.removeRig();
    this.rig = rig;
    this.def = def;
    this.group.add(rig.root);
    this.refs = def?.rig === 'quadruped' ? ANIMAL_REFS : HUMANOID_REFS;
    const player: CharacterAnimator = rig.createAnimator?.() ?? new AnimationPlayer(rig);
    const clips = def && !rig.createAnimator ? this.ctx.characters.clips.forRig(rig) : null;
    player.setClipResolver(clips ? (name) => clips.clip(name) : null);
    const metrics = measureRig(rig);
    player.params.sitDrop = metrics.sitDrop;
    player.params.hipsY = metrics.hipsY;
    this.sitter = new LoungeSitter(rig, metrics);
    this.player = player;
    this.currentRef = null;
    rig.setFace?.(faceFor('idle'));
    rig.lookAt?.(null);
    // the hitbox fits the character
    this.hitbox.geometry.dispose();
    this.hitbox.geometry = new BoxGeometry(0.8, rig.height * 1.08, 0.8);
    this.hitbox.position.y = rig.height * 0.52;
    this.attachProps(rig);
    this.group.visible = this.shown;
    this.restHolder.visible = this.group.visible;
    this.applyTransform(0);
    this.setSeated(this.lounging);
  }

  private attachProps(rig: CharacterRig): void {
    const chest = rig.getBone('chest');
    const hand = rig.getBone('rightHand');
    const k = 1 / Math.max(0.1, rig.scale);
    // A VRM 0.x model's normalized bones face -Z (X and Z are flipped): turn the props to match
    const flip = rig.flipXZ ? -1 : 1;
    this.grip = !rig.animal && chest ? new HeldGrip(rig) : null;
    if (!this.grip?.hasArms) this.grip = null;
    this.props.newspaper.fitTo(rig.height);
    if (chest) {
      chest.add(this.props.paper);
      this.props.paper.rotation.order = 'YXZ';
      // the model is built for a 1.625 tall character in world units; the bone's space is scaled by
      // the rig
      this.props.paper.scale.setScalar((rig.height / 1.625) * k);
      const turn = flip < 0 ? Math.PI : 0;
      const held = { p: [0, -0.04 * k, 0.28 * k * flip], r: [-0.22 * flip, turn, 0] } as const;
      this.props.setPresets({
        // (only used when there are no arms to hold it)
        held,
        // lying on the lap: flat, over the thighs in front of the hips
        lap: { p: [0, -0.3 * k, 0.3 * k * flip], r: [(-Math.PI / 2 + 0.25) * flip, turn, 0] },
      });
    } else {
      // an animal: the paper lies in front of the beanbag
      this.group.add(this.props.paper);
      this.props.paper.scale.setScalar(1);
      this.props.paper.rotation.order = 'YXZ';
      // (on the floor: the animal and what hangs on it are up on the beanbag)
      const floor = {
        p: [0, 0.02 - SEAT_SHAPES.beanbag.top, 0.62],
        r: [-Math.PI / 2, 0, 0],
      } as const;
      this.props.setPresets({ held: floor, lap: floor });
    }
    if (hand) {
      hand.add(this.props.mug);
      this.props.mug.position.set(0, -0.02 * k, 0.045 * k * flip);
      this.props.mug.rotation.set(0, flip < 0 ? Math.PI : 0, 0);
      this.props.mug.scale.setScalar(k);
      // the folded paper hangs in the right hand while walking (tuned in the window: see
      // FOLDED_IN_HAND)
      hand.add(this.props.folded);
      this.props.folded.position.set(
        ...(FOLDED_IN_HAND.p.map((v) => v * k) as [number, number, number]),
      );
      this.props.folded.rotation.set(...FOLDED_IN_HAND.r);
      this.props.folded.scale.setScalar(k * 1.35);
    }
    this.props.setGripped(this.grip !== null);
    this.props.setState('held');
    this.props.setMugVisible(false);
  }

  private settlePaper(rig: CharacterRig, dt: number): void {
    const paper = this.props.paper;
    if (rig.animal) return;
    if (!paper.visible) {
      this.paperMode = null;
      this.paperLast = null;
      this.paperFrom = null;
      return;
    }
    const hands = this.grip !== null && this.props.inHands && this.gripAmount > 0.001;
    // (also while the arms have not come up to take the paper yet
    const lapWanted =
      !hands && (this.props.paperState === 'lap' || (this.grip !== null && this.props.inHands));
    let target: WorldPose | null = null;
    if (lapWanted) {
      if (this.lounging) {
        target = this.seatedLapPose(rig);
        this.restPose = target;
        if (this.restDropped) {
          // back in the beanbag: the paper glides from where it was left up to the lap
          this.paperFrom = this.paperLast;
          this.paperEase = 0;
          this.paperEaseSeconds = PAPER_TO_LAP_SECONDS;
        }
        this.restDropped = false;
      } else if (this.restPose) {
        // on its feet: the paper stays where it lay, lowered onto the beanbag
        if (!this.restDropped) {
          this.restPose = droppedOnSeat(this.restPose, rig.height);
          this.restDropped = true;
          this.paperFrom = this.paperLast;
          this.paperEase = 0;
          this.paperEaseSeconds = PAPER_DROP_SECONDS;
        }
        target = this.restPose;
      } else {
        target = this.seatedLapPose(rig);
      }
    }
    const mode: 'hands' | 'rest' | 'chest' = hands ? 'hands' : target ? 'rest' : 'chest';
    if (mode !== this.paperMode) {
      const glide =
        this.paperLast !== null &&
        ((this.paperMode === 'hands' && mode === 'rest') ||
          (this.paperMode === 'rest' && mode === 'hands'));
      this.paperFrom = glide ? this.paperLast : null;
      this.paperEase = glide ? 0 : 1;
      this.paperEaseSeconds = mode === 'rest' ? PAPER_TO_LAP_SECONDS : PAPER_TO_HANDS_SECONDS;
      this.paperMode = mode;
    }
    if (mode === 'chest') {
      this.paperLast = null;
      const chest = rig.getBone('chest');
      if (chest && paper.parent !== chest && this.props.paperState !== 'hidden') {
        chest.add(paper);
        this.props.setState(this.props.paperState);
      }
      return;
    }
    this.paperEase = Math.min(1, this.paperEase + dt / this.paperEaseSeconds);
    let pose: WorldPose;
    if (mode === 'rest' && target) {
      if (paper.parent !== this.restHolder) this.restHolder.add(paper);
      pose = target;
    } else {
      // in the hands: the grip solver has just placed it
      paper.updateWorldMatrix(true, false);
      pose = poseOfMatrix(paper.matrixWorld);
    }
    if (this.paperFrom && this.paperEase < 1) {
      pose = blendPose(this.paperFrom, pose, easeInOut(this.paperEase));
    } else {
      this.paperFrom = null;
    }
    this.setPaperWorldPose(pose);
    this.paperLast = pose;
  }

  // flat over the seated avatar's thighs, from its hip and knee bones (null for a rig without
  // legs).
  private seatedLapPose(rig: CharacterRig): WorldPose | null {
    const hipLeft = rig.getBone('leftUpperLeg');
    const hipRight = rig.getBone('rightUpperLeg');
    const kneeLeft = rig.getBone('leftLowerLeg');
    const kneeRight = rig.getBone('rightLowerLeg');
    if (!hipLeft || !hipRight || !kneeLeft || !kneeRight) return null;
    rig.root.updateWorldMatrix(true, true);
    return lapPaperPose(
      {
        hipLeft: hipLeft.getWorldPosition(new Vector3()),
        hipRight: hipRight.getWorldPosition(new Vector3()),
        kneeLeft: kneeLeft.getWorldPosition(new Vector3()),
        kneeRight: kneeRight.getWorldPosition(new Vector3()),
      },
      rig.height,
    );
  }

  private setPaperWorldPose(pose: WorldPose): void {
    const paper = this.props.paper;
    const parent = paper.parent;
    if (parent) parent.updateWorldMatrix(true, false);
    paper.matrixAutoUpdate = false;
    paper.matrix.copy(matrixForPose(pose, parent ? parent.matrixWorld : null));
    paper.updateWorldMatrix(false, false);
  }

  private applyGrips(dt: number): void {
    const rig = this.rig;
    const grip = this.grip;
    if (!rig || !grip) return;
    const seated = this.seatedAmount > 0.5;
    const idle = this.lounging && this.steps.length === 0;
    const t = this.time - this.idleStarted;
    const sipping = idle && this.idleKind === 'sip' && t > PAPER_LEFT_FROM && t < PAPER_LEFT_TO;
    const wantPaper = this.props.inHands && this.props.paper.visible && seated;
    this.gripAmount += ((wantPaper ? 1 : 0) - this.gripAmount) * Math.min(1, dt * 9);
    if (Math.abs((wantPaper ? 1 : 0) - this.gripAmount) < 0.004)
      this.gripAmount = wantPaper ? 1 : 0;
    const mugIn = idle && this.idleKind === 'sip' && t > SIP_MUG_IN && t < SIP_MUG_OUT;
    // the right hand eases onto the mug and off it again
    const mugTarget = mugIn ? 1 : 0;
    this.mugAmount += (mugTarget - this.mugAmount) * Math.min(1, dt * 7);
    if (Math.abs(mugTarget - this.mugAmount) < 0.004) this.mugAmount = mugTarget;
    if (this.gripAmount <= 0.001 && this.mugAmount <= 0.001) return;

    rig.root.updateWorldMatrix(true, true);
    const body = grip.bodyFrame(this.yaw, rig.height);
    if (!body) return;
    if (this.gripAmount > 0.001) {
      // the paper hangs from whichever hand holds it
      const holder = rig.getBone(sipping ? 'leftHand' : 'rightHand');
      if (holder && this.props.paper.parent !== holder) holder.add(this.props.paper);
      // a shake now and then while reading
      if (idle && this.idleKind === 'read' && this.time > this.nextShake) {
        this.shakeStart = this.time;
        this.nextShake =
          this.time + SHAKE_EVERY[0] + Math.random() * (SHAKE_EVERY[1] - SHAKE_EVERY[0]);
      }
      const shakeT = this.time - this.shakeStart;
      const glance = idle && this.idleKind === 'glance' ? 0.7 * bump(t, 0.2, 3.2, 0.5) : 0;
      grip.gripPaper(
        {
          hands: sipping ? 'left' : 'both',
          paper: this.props.paper,
          openAmount: this.props.newspaper.openAmount,
          lower: sipping ? 0.8 : glance,
          turn: idle && this.idleKind === 'flip' ? flipAmount(t) : 0,
          shakeT: shakeT >= 0 && shakeT < SHAKE_SECONDS ? shakeT : -1,
        },
        body,
        this.gripAmount,
      );
    }
    if (this.mugAmount > 0.001) {
      const plan = grip.sipPlan(body);
      if (plan) {
        grip.gripMug(
          {
            mug: this.props.mug,
            t: Math.max(0, t - SIP_START),
            rim: this.props.mugRim,
            grip: this.props.mugGrip,
          },
          body,
          plan,
          this.mugAmount,
        );
      }
    }
  }

  setShown(shown: boolean): void {
    this.shown = shown;
    this.group.visible = shown && !!this.rig;
    this.restHolder.visible = this.group.visible;
    if (!shown) {
      this.bubble.setCaption(null);
      this.tag.style.display = 'none';
    }
  }

  /** The room was rebuilt: join the new crowd at the beanbag and start over from the lounge */
  setEnv(env: OwnerEnv): void {
    this.env = env;
    this.steps = [];
    this.stepIndex = -1;
    this.queue.clear();
    this.taskOn = false;
    this.carryTarget = 0;
    this.walkingTo = null;
    const seat = env.layout.ownerSpot.seat;
    if (!env.crowd.has(OWNER_WALKER_ID))
      env.crowd.add(OWNER_WALKER_ID, seat, { yaw: seat.yaw, radius: 0.22 });
    env.crowd.teleport(OWNER_WALKER_ID, seat, seat.yaw);
    this.lounging = true;
    this.seatedAmount = 1;
    this.yaw = seat.yaw;
    this.setSeated(true);
    this.beginIdle('read', 6);
  }

  push(action: OwnerAction): void {
    if (!this.rig || !this.shown) return;
    const reaction = reactionFor(action, {
      reducedMotion: this.reducedMotion,
      knownAgent: (id) => this.env.slotOf(id) !== null,
    });
    if (!reaction) return;
    this.queue.push(reaction, { travelling: this.busyTravelling });
  }

  private get busyTravelling(): boolean {
    return this.taskOn || !this.lounging || this.steps.some((s) => s.k === 'go');
  }

  get busy(): boolean {
    return this.steps.length > 0 || this.queue.length > 0 || this.taskOn || this.walkingTo !== null;
  }

  get active(): boolean {
    return ownerKeepsOfficeAwake({
      busy: this.busy,
      lounging: this.lounging,
      bubbleShown: this.bubble.shown,
      bubbleKind: this.bubble.element.dataset.kind ?? '',
      carryAmount: this.carryAmount,
    });
  }

  get taskActive(): boolean {
    return this.taskOn;
  }

  get present(): boolean {
    return this.shown && this.rig !== null;
  }

  beginTask(): void {
    this.taskOn = true;
    this.taskFaceYaw = null;
    this.steps = [];
    this.stepIndex = -1;
    this.bubble.setCaption(null);
    this.props.setState('hidden');
    this.leaveSeat();
    this.env.crowd.setPriority(OWNER_WALKER_ID, 10);
  }

  endTask(): void {
    if (!this.taskOn) return;
    this.taskOn = false;
    this.taskFaceYaw = null;
    this.carryTarget = 0;
    this.env.crowd.setPriority(OWNER_WALKER_ID, 0);
    this.goHome();
  }

  taskGoTo(target: Placement): void {
    this.env.crowd.plan(OWNER_WALKER_ID, target, { brisk: true });
  }

  taskFace(yaw: number | null): void {
    this.taskFaceYaw = yaw;
  }

  setCarrying(on: boolean): void {
    this.carryTarget = on ? 1 : 0;
  }

  nod(): void {
    this.nodTime = 0;
  }

  cue(state: AnimState, seconds: number): void {
    const animal = this.def?.rig === 'quadruped';
    this.cueRef =
      state === 'pickUp'
        ? animal
          ? 'proc:animal.pickUp'
          : 'proc:pickUp'
        : state === 'handOver'
          ? animal
            ? 'proc:animal.handOver'
            : 'proc:handOver'
          : state === 'receive'
            ? animal
              ? 'proc:animal.receive'
              : 'proc:receive'
            : null;
    this.cueUntil = this.time + seconds;
  }

  get moving(): boolean {
    const w = this.env.crowd.get(OWNER_WALKER_ID);
    return !!w && (w.state === 'walking' || w.state === 'running');
  }

  get running(): boolean {
    return this.env.crowd.get(OWNER_WALKER_ID)?.state === 'running';
  }

  floor(out: { x: number; z: number; yaw: number }): void {
    const w = this.env.crowd.get(OWNER_WALKER_ID);
    out.x = w?.x ?? this.group.position.x;
    out.z = w?.z ?? this.group.position.z;
    out.yaw = this.yaw;
  }

  distanceToSeat(): number {
    const w = this.env.crowd.get(OWNER_WALKER_ID);
    const seat = this.env.layout.ownerSpot.seat;
    return w ? Math.hypot(w.x - seat.x, w.z - seat.z) : Infinity;
  }

  carryAnchor(out: Vector3): Vector3 {
    const rig = this.rig;
    const style = this.def?.handoff.style;
    if (rig && (style === 'mouth' || style === 'back') && rig.carryPoint) {
      const point = rig.carryPoint(style, out);
      if (point) return point;
    }
    const hand = style === 'hands' ? rig?.getBone('rightHand') : null;
    if (hand) {
      hand.getWorldPosition(out);
      return out.set(
        out.x + Math.sin(this.yaw) * 0.04,
        Math.max(0.15, out.y - 0.015),
        out.z + Math.cos(this.yaw) * 0.04,
      );
    }
    return out.set(
      this.group.position.x + Math.sin(this.yaw) * 0.3 * CHARACTER_SCALE,
      Math.max(0.2, (rig?.height ?? 1.2) * 0.5),
      this.group.position.z + Math.cos(this.yaw) * 0.3 * CHARACTER_SCALE,
    );
  }

  private setSeated(seated: boolean): void {
    this.lounging = seated;
    if (this.player) this.player.params.seated = seated;
  }

  private leaveSeat(): void {
    if (!this.lounging) return;
    const crowd = this.env.crowd;
    const approach = this.env.layout.ownerSpot.approach;
    crowd.teleport(OWNER_WALKER_ID, approach, this.yaw);
    this.setSeated(false);
    this.play('stand', 0.4);
  }

  // Walk back to the beanbag and sit down.
  private goHome(): void {
    const spot = this.env.layout.ownerSpot;
    this.setSteps([{ k: 'go', to: spot.approach }, { k: 'go', to: spot.seat }, { k: 'seat' }]);
  }

  private play(name: OwnerRefName, fade = 0.3): void {
    this.playRef(this.refs[name], fade);
  }

  private playRef(ref: string, fade = 0.3): void {
    if (!this.player || ref === this.currentRef) return;
    this.currentRef = ref;
    this.player.play(ref, 0, fade);
  }

  private beginIdle(kind: IdleKind, seconds: number): void {
    this.idleKind = kind;
    this.idleStarted = this.time;
    this.idleUntil = this.time + seconds;
    this.gestureLook = null;
    this.currentRef = null; // replay even the same kind
    this.play(kind);
    this.props.setState(kind === 'stretch' || kind === 'doze' ? 'lap' : 'held');
    this.props.setMugVisible(false);
    if (kind === 'glance') this.gestureLook = this.env.busyAgents()[0] ?? null;
    this.setBubble(kind === 'doze' ? 'Zzz' : null, kind === 'doze' ? 'doze' : '');
  }

  private setBubble(text: string | null, kind = ''): void {
    this.bubbleText = text;
    this.bubble.setCaption(text);
    this.bubble.element.dataset.kind = kind;
  }

  private setSteps(steps: Step[]): void {
    this.steps = steps;
    this.stepIndex = -1;
    this.nextStep();
  }

  private nextStep(): void {
    this.stepIndex++;
    this.stepTime = 0;
    this.stepFired = 0;
    const step = this.steps[this.stepIndex];
    if (!step) {
      this.steps = [];
      this.stepIndex = -1;
      this.walkingTo = null;
      return;
    }
    if (step.k === 'play') {
      this.setSeated(step.seated);
      if (!step.seated && this.lounging) this.leaveSeat();
      this.playRef(this.refs[step.ref], step.fade ?? 0.3);
      if (step.paper) this.props.setState(step.paper);
      this.gestureLook = step.look ?? null;
      if (step.bubble !== undefined) this.setBubble(step.bubble, '');
    } else if (step.k === 'go') {
      this.walkingTo = step.to;
      this.env.crowd.plan(OWNER_WALKER_ID, step.to, { brisk: step.brisk ?? false });
    } else {
      // sit down in the beanbag
      this.snapToSeat();
    }
  }

  private snapToSeat(): void {
    const seat = this.env.layout.ownerSpot.seat;
    this.env.crowd.teleport(OWNER_WALKER_ID, seat, seat.yaw);
    this.yaw = seat.yaw;
    this.walkingTo = null;
    this.steps = [];
    this.stepIndex = -1;
    this.setSeated(true);
    this.setBubble(null);
    this.props.setFold(0);
    this.beginIdle('read', 6);
    this.pump();
  }

  // Start the next waiting reaction when the avatar is free.
  private pump(): void {
    if (this.steps.length > 0 || this.taskOn || !this.rig) return;
    const next = this.queue.take();
    if (!next) return;
    this.startReaction(next);
  }

  private startReaction(r: Reaction): void {
    const spot = this.env.layout.ownerSpot;
    const home: Step[] = [
      { k: 'go', to: spot.approach },
      { k: 'go', to: spot.seat },
      { k: 'seat' },
    ];
    if (r.kind === 'gesture') {
      this.setBubble(null);
      const refName = gestureRef(r.gesture);
      const standing = r.gesture === 'clap';
      const seconds = r.gesture === 'clap' ? 1.7 : r.gesture === 'wave' ? 2 : 1.7;
      const steps: Step[] = [];
      if (standing)
        steps.push({ k: 'play', ref: 'fold', seconds: 0.5, seated: true, paper: 'lap' });
      steps.push({
        k: 'play',
        ref: refName,
        seconds,
        seated: !standing,
        look: r.towardId,
        paper: 'lap',
        fade: 0.2,
      });
      if (standing) steps.push(...home);
      else steps.push({ k: 'play', ref: 'read', seconds: 0.2, seated: true, paper: 'held' });
      this.setSteps(steps);
      return;
    }
    if (r.kind === 'visit') {
      const slot = this.env.slotOf(r.agentId);
      if (!slot) {
        this.pump();
        return;
      }
      const stand = standoffFor(slot);
      this.setSteps([
        { k: 'play', ref: 'fold', seconds: 1.3, seated: true, paper: 'folded', fold: 0.9 },
        { k: 'play', ref: 'stand', seconds: 0.5, seated: false, paper: 'carried', fade: 0.4 },
        { k: 'go', to: stand },
        {
          k: 'play',
          ref: 'speak',
          seconds: SPEAK_SECONDS,
          seated: false,
          bubble: r.text,
          look: r.agentId,
          at: [{ t: AGENT_NOD_AT, fn: () => this.env.nodAgent(r.agentId) }],
        },
        ...home,
      ]);
      return;
    }
    // pin a card on the whiteboard
    const board = this.env.layout.waypoints.whiteboard;
    this.setSteps([
      { k: 'play', ref: 'fold', seconds: 1.3, seated: true, paper: 'folded', fold: 0.9 },
      { k: 'play', ref: 'stand', seconds: 0.5, seated: false, paper: 'carried', fade: 0.4 },
      { k: 'go', to: board },
      {
        k: 'play',
        ref: 'pin',
        seconds: 2.4,
        seated: false,
        at: [{ t: 1.0, fn: () => this.pinCard() }],
      },
      ...home,
    ]);
  }

  private pinCard(): void {
    const x = this.env.whiteboardX();
    if (x === null) return;
    const card = new PinnedCard(CARD_COLORS[this.cards.length % CARD_COLORS.length] ?? '#F6B26B');
    const offset = ((this.cards.length % 4) - 1.5) * 0.3;
    card.group.position.set(x + offset, 1.18 + ((this.cards.length * 7) % 3) * 0.14, 0.1);
    card.group.rotation.z = ((this.cards.length % 3) - 1) * 0.06;
    this.ctx.parent.add(card.group);
    this.cards.push(card);
    if (this.cards.length > 6) this.cards.shift()?.dispose();
  }

  private runStep(dt: number): void {
    const step = this.steps[this.stepIndex];
    if (!step) return;
    this.stepTime += dt;
    if (step.k === 'play') {
      if (step.fold !== undefined) this.props.setFold(Math.min(1, this.stepTime / step.fold));
      for (let i = this.stepFired; i < (step.at?.length ?? 0); i++) {
        const at = step.at?.[i];
        if (at && this.stepTime >= at.t) {
          at.fn();
          this.stepFired = i + 1;
        }
      }
      if (this.stepTime >= step.seconds) this.nextStep();
    } else if (step.k === 'go') {
      const w = this.env.crowd.get(OWNER_WALKER_ID);
      const arrived = !!w && w.state !== 'walking' && w.state !== 'running' && this.stepTime > 0.05;
      const near = !!w && Math.hypot(w.x - step.to.x, w.z - step.to.z) < ARRIVE_EPS;
      if (arrived || near || this.stepTime > 25) this.nextStep();
    }
  }

  update(dt: number, hour: number): void {
    this.lastHour = hour;
    this.time += dt;
    const rig = this.rig;
    const player = this.player;
    if (!rig || !player) return;
    const crowd = this.env.crowd;
    const w = crowd.get(OWNER_WALKER_ID);
    if (!w) return;

    // 1. what is the avatar doing: a step, a handoff task, or lounging
    if (!this.taskOn) {
      if (this.steps.length > 0) this.runStep(dt);
      else if (this.lounging) this.loungeStep();
    }
    this.pump();

    // 2. movement and heading
    const moving = w.state === 'walking' || w.state === 'running';
    const motion: 'stand' | 'walk' | 'run' | 'wait' = !moving
      ? 'stand'
      : w.waiting
        ? 'wait'
        : w.state === 'running'
          ? 'run'
          : 'walk';
    if (motion === 'walk' || motion === 'run') this.stride += w.speed * dt;
    if (moving) this.yaw = turnToward(this.yaw, w.yaw, FOLLOW_TURN * dt);
    else if (this.lounging)
      this.yaw = turnToward(this.yaw, this.env.layout.ownerSpot.seat.yaw, SETTLE_TURN * dt);
    else {
      const step = this.steps[this.stepIndex];
      const faceAgent =
        step && step.k === 'play' && step.look ? this.yawToward(step.look, w.x, w.z) : null;
      const face = this.taskOn ? (this.taskFaceYaw ?? this.yaw) : (faceAgent ?? this.yaw);
      this.yaw = turnToward(this.yaw, face, SETTLE_TURN * dt);
    }

    // 3. which clip while walking (the pose procs and the idle routine play while sitting or
    // standing)
    const params = player.params;
    params.walkPhase = this.stride * (motion === 'run' ? RUN_PHASE_PER_UNIT : WALK_PHASE_PER_UNIT);
    if (!this.lounging && (motion === 'walk' || motion === 'run' || motion === 'wait')) {
      const animal = this.def?.rig === 'quadruped';
      this.playRef(
        motion === 'run' && !animal ? 'clip:Jog_Fwd_Loop' : animal ? 'clip:Walk' : 'clip:Walk_Loop',
        0.25,
      );
      if (this.carryAmount > 0.5 && !animal) this.playRef('clip:Walk_Carry_Loop', 0.25);
    } else if (!this.lounging && this.steps.length === 0 && !this.taskOn && motion === 'stand') {
      this.play('stand', 0.3);
    } else if (this.taskOn && !moving) {
      this.playRef(this.cueRef && this.time < this.cueUntil ? this.cueRef : this.refs.stand, 0.25);
    }

    // 4. layers: nod, carry, where the head looks
    this.carryAmount += (this.carryTarget - this.carryAmount) * Math.min(1, dt * 9);
    if (Math.abs(this.carryTarget - this.carryAmount) < 0.004) this.carryAmount = this.carryTarget;
    player.layers.carry = this.carryAmount;
    this.nodTime += dt;
    const nodK = this.nodTime / NOD_SECONDS;
    player.layers.nod = nodK < 1 ? Math.max(0, Math.sin(nodK * Math.PI * 3)) : 0;
    player.layers.lookAround = 0;
    this.updateGaze(rig, player);

    // 5. props that follow the idle routine
    if (this.lounging && this.steps.length === 0) {
      const t = this.time - this.idleStarted;
      if (this.idleKind === 'flip') this.props.setFlip(flipAmount(t));
      else this.props.setFlip(0);
      this.props.setMugVisible(this.idleKind === 'sip' && t > SIP_MUG_IN && t < SIP_MUG_OUT);
    } else {
      this.props.setMugVisible(false);
    }
    if (
      this.steps.length === 0 &&
      this.lounging &&
      this.idleKind !== 'doze' &&
      this.props.paperState === 'lap' &&
      this.idleKind === 'read'
    ) {
      this.props.setState('held');
    }

    // 6. seat height (animals sit on top of the bag), blend, and write the pose
    const target = this.lounging ? 1 : 0;
    this.seatedAmount += (target - this.seatedAmount) * Math.min(1, dt * 7);
    if (Math.abs(target - this.seatedAmount) < 0.004) this.seatedAmount = target;
    player.update(dt);
    if (this.lounging && this.idleKind === 'doze' && this.steps.length === 0) rig.setBlink(0.95);
    this.applyTransform(dt);
    this.group.updateMatrixWorld(true);
    this.sitter?.placeLegs(
      SEAT_SHAPES.beanbag,
      this.env.layout.ownerSpot.seat,
      this.lounging ? this.seatedAmount : 0,
    );
    this.sitter?.restHands(
      dt,
      this.yaw,
      this.lounging && !this.props.inHands ? this.seatedAmount : 0,
      this.idleKind === 'doze' && this.steps.length === 0,
    );
    this.applyGrips(dt);
    this.settlePaper(rig, dt);
    rig.update(dt);

    // 7. the cards on the whiteboard
    for (let i = this.cards.length - 1; i >= 0; i--) {
      if (!this.cards[i]!.update(dt)) this.cards.splice(i, 1)[0]?.dispose();
    }
    const head = rig.getBone('head');
    if (head) head.getWorldPosition(_head);
    else _head.set(this.group.position.x, rig.height, this.group.position.z);
    this.headWorld.copy(_head);
  }

  private loungeStep(): void {
    if (this.time < this.idleUntil) return;
    if (this.queue.length > 0) {
      this.pump();
      return;
    }
    if (this.reducedMotion) {
      this.beginIdle('read', 20); // a static reading pose
      return;
    }
    const choice = nextIdle({
      hour: this.lastHour,
      anyBusy: this.env.busyAgents().length > 0,
      previous: this.idlePrev,
      random: Math.random,
    });
    this.idlePrev = choice.kind;
    this.beginIdle(choice.kind, choice.seconds);
  }

  private yawToward(agentId: string, fromX: number, fromZ: number): number | null {
    const head = this.env.headOf(agentId);
    return head ? Math.atan2(head.x - fromX, head.z - fromZ) : null;
  }

  private updateGaze(rig: CharacterRig, player: CharacterAnimator): void {
    const head = rig.getBone('head');
    const id = this.gestureLook;
    const target = id ? this.env.headOf(id) : null;
    if (!head || !target || !rig.lookAt) {
      player.layers.gaze.weight = 0;
      rig.lookAt?.(null);
      return;
    }
    head.getWorldPosition(_look);
    _target.copy(target);
    const g = gazeAngles(_look.x, _look.y, _look.z, _target.x, _target.y, _target.z, this.yaw);
    player.layers.gaze.yaw = g.yaw;
    player.layers.gaze.pitch = g.pitch;
    player.layers.gaze.weight = 0.9;
    rig.lookAt(_target);
  }

  private applyTransform(dt: number): void {
    void dt;
    const rig = this.rig;
    if (!rig) return;
    const w = this.env.crowd.get(OWNER_WALKER_ID);
    const seat = this.env.layout.ownerSpot.seat;
    const x = this.lounging && !this.moving ? seat.x : (w?.x ?? seat.x);
    const z = this.lounging && !this.moving ? seat.z : (w?.z ?? seat.z);
    const animal = !!rig.animal;
    // into the beanbag, near enough to its front that the knees clear it
    const at = this.sitter?.offset(SEAT_SHAPES.beanbag, animal ? 0 : POSE_SEAT_Y(rig.height));
    const up = (at?.up ?? 0) * this.seatedAmount;
    const forward = (at?.forward ?? 0) * this.seatedAmount;
    this.group.position.set(x + Math.sin(seat.yaw) * forward, up, z + Math.cos(seat.yaw) * forward);
    this.group.rotation.y = this.yaw;
    this.shadow.visible = this.seatedAmount < 0.5 || animal;
  }

  projectLabels(
    project: (world: Vector3, out: { x: number; y: number; visible: boolean }) => void,
  ): void {
    const rig = this.rig;
    if (!rig || !this.group.visible) {
      this.headPoint.visible = false;
      return;
    }
    const attach = rig.bubbleOffset ?? [0, 0, 0];
    _anchor.copy(this.headWorld);
    _anchor.x += attach[0];
    _anchor.y += HEAD_TOP_OFFSET + attach[1];
    _anchor.z += attach[2];
    project(_anchor, this.headPoint);
  }

  placeLabels(labels: readonly Rect[], viewport: { w: number; h: number }): void {
    const p = this.headPoint;
    const visible = p.visible && p.x > 0 && p.x < viewport.w && p.y > 0 && p.y < viewport.h;
    this.bubble.setOnScreen(visible);
    if (visible && this.bubble.shown) {
      const el = this.bubble.element;
      const w = el.offsetWidth || 120;
      const h = el.offsetHeight || 28;
      let y = p.y - 8;
      for (let i = 0; i < 12; i++) {
        const rect = { x: p.x - w / 2, y: y - h, w, h };
        const hit = labels.find((l) => overlaps(rect, l));
        if (!hit) break;
        y = hit.y - 6;
      }
      const bx = Math.min(Math.max(p.x, w / 2 + 4), viewport.w - w / 2 - 4);
      const by = Math.max(h + 4, y);
      this.bubble.place(bx, by);
      // The tail points at the head: it stays inside the bubble's width and reaches down the gap
      // the declutter left
      const reach = Math.max(0, w / 2 - 18);
      this.bubble.setTail(Math.min(reach, Math.max(-reach, p.x - bx)), Math.max(0, p.y - 2 - by));
    }
    const showTag = this.tagOn && visible && !this.bubble.shown;
    this.tag.style.display = showTag ? '' : 'none';
    if (showTag) {
      this.tag.style.transform = `translate3d(${p.x.toFixed(1)}px, ${(p.y - 6).toFixed(1)}px, 0) translate(-50%, -100%)`;
    }
  }

  setHover(on: boolean): void {
    this.tagOn = on;
    if (!on) this.tag.style.display = 'none';
  }

  get pickTargets(): Object3D[] {
    return [this.hitbox];
  }

  describe(): {
    lounging: boolean;
    steps: number;
    queued: number;
    idle: IdleKind;
    bubble: string | null;
    task: boolean;
  } {
    return {
      lounging: this.lounging,
      steps: this.steps.length,
      queued: this.queue.length,
      idle: this.idleKind,
      bubble: this.bubbleText,
      task: this.taskOn,
    };
  }

  dispose(): void {
    this.loadToken++;
    this.env.crowd.remove(OWNER_WALKER_ID);
    this.removeRig();
    this.props.dispose();
    for (const card of this.cards) card.dispose();
    this.cards.length = 0;
    this.bubble.dispose();
    this.tag.remove();
    this.shadow.geometry.dispose();
    (this.shadow.material as MeshBasicMaterial).dispose();
    this.hitbox.geometry.dispose();
    (this.hitbox.material as MeshBasicMaterial).dispose();
    this.group.removeFromParent();
    this.restHolder.removeFromParent();
  }
}

const CARD_COLORS = ['#F6B26B', '#7CC9A2', '#74B9E8', '#EE8FB8', '#E8C547', '#C19BE0'];

function gestureRef(g: Gesture): OwnerRefName {
  return g === 'thumbsUp' ? 'thumbsUp' : g === 'hold' ? 'hold' : g === 'clap' ? 'clap' : 'wave';
}

function overlaps(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

export function standoffFor(slot: DeskSlot): Placement {
  const dx = slot.approach.x - slot.seat.x;
  const dz = slot.approach.z - slot.seat.z;
  const len = Math.hypot(dx, dz) || 1;
  const reach = 0.8;
  const x = slot.seat.x + (dx / len) * reach;
  const z = slot.seat.z + (dz / len) * reach;
  return { x, z, yaw: Math.atan2(slot.seat.x - x, slot.seat.z - z) };
}
