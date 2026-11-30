// One agent's character in the office

import {
  BoxGeometry,
  Euler,
  Group,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  Quaternion,
  RingGeometry,
  Vector3,
  type Object3D,
  type Texture,
} from 'three';
import { characterSlots } from '@shared/helpers';
import {
  URGENT_STATES,
  type ActiveTool,
  type AgentConfig,
  type SubagentInfo,
  type VisualState,
} from '@shared/agent';
import { animStateFor, type AnimState, type CharacterDef } from '@shared/character';
import type { OffTrackKind } from '@shared/offTrack';
import { effectiveTints, quirkSignatures } from './personality';
import { quirkPropFor, type QuirkProps } from './quirkProps';
import { applyVariantTints } from './variantTint';
import { BUMP_LEAN, BUMP_SECONDS, BUMP_SHIFT, bumpDirection, bumpPose } from './bump';
import { identityKey } from './identityKey';
import type { Crowd } from '../scene/crowd';
import { DESK_TOP_Y, type DeskSlot, type OfficeLayout, type Placement } from '../scene/deskLayout';
import { CAMERA_FACING_YAW, CHARACTER_SCALE } from '../scene/layout';
import { SPOT, type DeskHandle } from '../scene/furniture';
import { PlaceHold, placeFor, type PlaceId } from '../scene/places';
import type { SharedPlace, SpotAllocator } from '../scene/spots';
import { StatusLabel, type LabelTone } from '../scene/StatusLabel';
import { PhoneProp } from './props/phone';
import { SelectionRing } from '../scene/effects';
import { THOUGHT_TAIL, ThoughtBubble } from '../scene/ThoughtBubble';
import { HeadTopProbe, SCREEN_UP, type HeadTop } from './headTop';
import { AnimationPlayer } from './animationPlayer';
import type { CharacterAnimator } from './animator';
import type { CharacterRig } from './CharacterRig';
import { DEFAULT_ANIMATIONS, resolveAnimations } from './defaults';
import { SipMug } from '../avatar/sipMug';
import { reachWith, type ArmChain } from './reachIk';
import { LoungeSitter, SEAT_SHAPES, seatedYaw, type SeatShape } from './loungeFit';
import { HelperTablet } from './helperTablet';
import { REACH_GOALS, SEAT_PULL_BACK, seatedLegYaw, type ReachGoal } from './seatFit';
import { DOOR_SPOT } from './entrance';
import { PASS_SPEED, behindWall, passOffset, type DoorPass } from '../scene/doorWalk';
import { AnimalProps } from './animal/animalProps';
import { faceFor, type ExpressionTarget } from './expressions';
import { bump, lerp } from './clips';
import { fidgetGain } from './fidget';
import { GAG_SIP_REF } from '../gags/gagRefs';
import type { VRMHumanBoneName } from '@pixiv/three-vrm';
import { gazeAngles } from './gaze';
import { turnToward } from './locomotion';
import { PlaceholderRig } from './PlaceholderRig';
import type { Side } from './pose';
import { REACTION_SECONDS, type ReactionKind } from '@shared/animationReactions';
import { ReactionPlayback, mayStartReaction } from './reactionPlayback';
import { ACTIVITY_FACE, FILE_WINDOW, type ActivityId } from '../lively/activityCatalog';
import {
  ActivityPlayback,
  mayStartActivity,
  type RunSpec,
  type RunStep,
} from '../lively/activityPlayback';
import { ActivityProps } from '../lively/activityProps';
import { REACTION_FACE, animalReactionRef, isClipReaction, reactionClipId } from './reactionClips';
import { ActorProps } from './props';
import { describeRef } from './refs';
import type { ClipInfo } from './variants';
import type { CharacterHost } from './registry';
import { measureRig, type RigMetrics } from './rigMetrics';
import { loadHelperRig } from './helperLoad';
import { SubagentActor } from './SubagentActor';
import {
  DONE_REST,
  STATE_SPECS,
  hasOverheadProp,
  poseStateFor,
  postureFor,
  type Motion,
} from './stateMap';
import type { RigClips } from './clipLibrary';
import { Performer } from './variants';

export interface ActorContext {
  parent: Object3D;
  labelLayer: HTMLElement;
  /** This agent's own desk (shared by the scene; moved when the layout changes) */
  desk: DeskHandle;
  shadowTexture: Texture;
  // the roster, to load this agent's character (absent in tests: the placeholder stays).
  characters?: CharacterHost;
  // Compile the shader programs of a loaded model in the background (the scene's `warm`)
  warm?: (root: Object3D) => Promise<void>;
}

export interface MovementEnv {
  layout: OfficeLayout;
  crowd: Crowd;
  spots: SpotAllocator;
  slot: DeskSlot;
}

const FOLLOW_TURN = 20;
/** The spare mini of a character is parsed this long after the character itself (see setCharacter) */
const MINI_POOL_DELAY_MS = 3000;
const HELPER_LOAD_PATIENCE_MS = 4000;
const SETTLE_TURN = 8;

interface PendingHelper {
  info: SubagentInfo;
  timer: number;
}
const WALK_PHASE_PER_UNIT = 8;
const RUN_PHASE_PER_UNIT = 6;
const SEAT_EPSILON = 0.12;
const LAP_WORK: readonly VisualState[] = ['editing', 'reading', 'running', 'web', 'subagent'];
const NOD_SECONDS = 0.8;
const REACT_FADE_IN = 0.25;
const REACT_FADE_OUT = 0.3;
// Cross-fades of a lively-office activity (startActivity): the same as a reaction's.
const ACT_FADE_IN = 0.3;
const ACT_FADE_OUT = 0.35;
const AT_PLACE = 0.55;
/** A head turned toward a second monitor or a helper (the glance activities) */
const GLANCE_MAX_YAW = 1.0;
const GLANCE_SECONDS = 2.5;

const ACTIVE_VISUALS: readonly VisualState[] = [
  'thinking',
  'reading',
  'editing',
  'running',
  'web',
  'subagent',
  'needs_approval',
];
const SETTLE_SECONDS = 1.5;

const LABEL_LIFT = 0.5 * CHARACTER_SCALE;
// A mark floats this far above the measured top of the head, and the label this far above that top.
const MARK_HEAD_GAP = 0.03;
const MARK_LABEL_RISE = 0.75;
const LABEL_LIFT_MARK = 0.95 * CHARACTER_SCALE;
const LABEL_LIFT_THOUGHT = 1.4 * CHARACTER_SCALE;

const HEAD_TOP_OFFSET = 0.12 * CHARACTER_SCALE;

const THOUGHT_GAP = 0.07;
const THOUGHT_GAP_MIN_PX = 10;
const THOUGHT_SIDE_SHARE = 0.35;
const THOUGHT_SIDE_PX = 14;
const THOUGHT_AIM_EVERY = 0.1;
const THOUGHT_STACK_PX = THOUGHT_TAIL + 33 + 8;

const _head = new Vector3();
const _aimAt = new Vector3();
const _aimCentre = new Vector3();
const _aimOut = { x: 0, y: 0, visible: true };
const _look = new Vector3();
const _fwd = new Vector3();
const _lat = new Vector3();
const _anchor = new Vector3();
const _reach = new Vector3();
const _pole = new Vector3();
const _mon = new Vector3();
const _leanAxis = new Vector3();
const _lean = new Quaternion();
const _wobble = new Quaternion();
const _wobbleEuler = new Euler();
const _glance = new Vector3();

// direction from the scene to the isometric camera (OfficeScene's CAMERA_DIRECTION): where "at the
// viewer" is
const TOWARD_CAMERA = new Vector3(1, 0.92, 1).normalize();
const MONITOR_STATES: readonly AnimState[] = ['type', 'read', 'think', 'runCommand'];
const HOVER_LIFT = 0.04;
const HOVER_SECONDS = 0.12;
const POP_SECONDS = 0.38;
const easeOutBack = (x: number) => {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
};

const MORE_HELPERS_ID = '__more-helpers';

export class CharacterActor {
  readonly group = new Group();
  /** Invisible box used for click picking (raycasts ignore `visible`) */
  readonly hitbox: Mesh;
  readonly label: StatusLabel;
  // The floating "..." while thinking (a DOM bubble, clamped to the screen like the others).
  readonly thought: ThoughtBubble;
  readonly labelPoint = { x: 0, y: 0, visible: true };
  /** The head, in label-layer pixels (the speech and guard bubbles and the audio pan read it) */
  readonly headPoint = { x: 0, y: 0, visible: true };
  readonly thoughtPoint = { x: 0, y: 0, side: 0, visible: true };
  /** Head position in world space, updated every frame (the scene projects it for the label) */
  readonly headWorld = new Vector3();
  labelLift = LABEL_LIFT;

  private headProbe: HeadTopProbe | null = null;
  private readonly headReading: HeadTop = { point: new Vector3(), width: 0 };
  private readonly aim = new Vector3();
  private aimWidth = 0;
  private aimReady = false;
  private aimClock = 0;

  private rig: CharacterRig;
  private player: CharacterAnimator;
  private performer: Performer;
  private rigClips: RigClips | null = null;
  private metrics: RigMetrics;
  /** the roster definition of the loaded character (null = the code-built placeholder) */
  private def: CharacterDef | null = null;
  private characterId: string | null = null;
  // The colour variant of the character this actor wears (0 = canonical): the no-twins rule, see
  // castVariants.ts.
  private variant = 0;
  private characterSet = false;
  private loadToken = 0;
  private readonly miniPool: CharacterRig[] = [];
  private miniFilling = false;
  /** helpers whose small copy of this character is still loading (no spare was ready) */
  private readonly pendingHelpers = new Map<string, PendingHelper>();
  private awaiting = false;
  private entranceDelay: number | null = null;
  private entering = false;
  private doorPass: { pass: DoorPass; t: number; onDone: (() => void) | null } | null = null;
  /** The body is behind the wall plane mid-pass: its labels and bubbles stay hidden */
  private passBehind = false;
  private entranceDoor: { stand: Placement; pass: DoorPass; onStart: (() => void) | null } | null =
    null;
  // Seconds since a swap / entrance pop started (the pop-in scale).
  private introT = 99;
  private pulseT = 99;
  private bumpT = 99;
  private bumpDir: { x: number; z: number } | null = null;
  private bumpAmount = 0;
  // Seconds spent standing short of the desk seat with nothing to do (the walk ended early:
  // blocked).
  private strandedFor = 0;
  private pull = 0;
  // How this body fits a lounge seat, and the tablet it works on there (a sofa has no desk to put
  // the hands on)
  private sitter: LoungeSitter | null = null;
  private lapTablet: HelperTablet | null = null;
  private reachAmount = 0;
  private reachKey: keyof typeof REACH_GOALS = 'type';
  private armChains: { left: ArmChain | null; right: ArmChain | null } | null = null;
  private sipMug: SipMug | null = null;
  private sipT = -1;
  // The small desk prop of this character's personal quirk (Theo's rubber duck), or null
  // (personality.ts)
  private quirkProps: QuirkProps | null = null;
  private hoverTarget = 0;
  private hoverAmount = 0;
  private cueState: AnimState | null = null;
  private cueUntil = 0;
  private readonly reaction = new ReactionPlayback();
  private reactionEnded = false;
  private readonly life = new ActivityPlayback();
  livelyOn = false;
  private lifeStep: RunStep | null = null;
  private lifeEndedInfo: { activity: ActivityId; cut: boolean } | null = null;
  private lifeClipEnded = false;
  private lifeFaceYaw: number | null = null;
  // How far into a glance the head is (eased 0..1): the head turns to a second monitor or a helper
  // and comes back
  private lifeGazeAmount = 0;
  private lifeGazeSide: 1 | -1 = 1;
  private lifeCarrying = false;
  private lifeProps: ActivityProps | null = null;
  private lastFaceState: AnimState | null = null;
  private forcedRef: string | null = null;
  private readonly props: ActorProps;
  private readonly phone: PhoneProp;
  private animalProps: AnimalProps | null = null;
  private readonly hold = new PlaceHold();
  private readonly subagents = new Map<string, SubagentActor>();
  private readonly shadow: Mesh;
  private custom = false;
  private plateKey = '';

  private taskOn = false;
  private taskFaceYaw: number | null = null;
  private carryTarget = 0;
  private carryAmount = 0;
  private nodTime = 99;
  private ring: Mesh | null = null;
  private highlighted = false;
  private readonly selection: SelectionRing;
  reducedMotion = false;

  private retired = false;
  private momentScale = 1;
  /** World offset of a moment (the last step through the doorway) */
  private readonly momentOffset = { x: 0, z: 0 };
  strollIn = false;
  private momentGlanceT = -1;
  private momentGlanceFor = 0;
  private readonly momentGlanceAt = new Vector3();
  private momentGlanceAmount = 0;

  private env: MovementEnv;
  private target: Placement;
  private place: PlaceId = 'desk';
  private planned = true;
  private yaw: number;
  private stride = 0;

  private visual: VisualState = 'idle';
  private activeTool: ActiveTool | null = null;
  private visualAge = 0;
  private lastPose: VisualState | null = null;
  private time = 0;

  constructor(
    private config: AgentConfig,
    private readonly ctx: ActorContext,
    env: MovementEnv,
  ) {
    ctx.parent.add(this.group);
    this.group.name = `Actor:${config.name}`;

    this.rig = new PlaceholderRig({ accent: config.color, size: CHARACTER_SCALE });
    this.group.add(this.rig.root);
    this.player = new AnimationPlayer(this.rig);
    this.performer = new Performer(
      { animations: DEFAULT_ANIMATIONS, signatures: [] },
      { info: (ref) => this.describe(ref) },
    );
    this.metrics = measureRig(this.rig);
    this.applyMetrics();

    this.shadow = new Mesh(
      new PlaneGeometry(0.95 * CHARACTER_SCALE, 0.95 * CHARACTER_SCALE),
      new MeshBasicMaterial({ map: ctx.shadowTexture, transparent: true, depthWrite: false }),
    );
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.position.y = 0.012;
    this.group.add(this.shadow);

    this.hitbox = new Mesh(new BoxGeometry(0.75, 1.5, 0.75), new MeshBasicMaterial());
    this.sizeHitbox();
    this.hitbox.visible = false;
    this.group.add(this.hitbox);

    this.props = new ActorProps(ctx.desk);
    ctx.parent.add(this.props.group);
    this.phone = new PhoneProp();
    ctx.parent.add(this.phone.group);
    this.selection = new SelectionRing(config.color);
    this.group.add(this.selection.group);

    this.label = new StatusLabel(ctx.labelLayer, config.color);
    this.thought = new ThoughtBubble(ctx.labelLayer, config.color);
    this.setConfig(config);

    this.env = env;
    this.target = env.slot.seat;
    this.yaw = env.slot.seat.yaw;
    env.crowd.add(config.id, env.slot.seat, { yaw: env.slot.seat.yaw });
    const w = env.crowd.get(config.id)!;
    this.group.position.set(w.x, 0, w.z);
  }

  get active(): boolean {
    return this.isActive(false);
  }

  get activeForFrameRate(): boolean {
    return this.isActive(true);
  }

  private isActive(ambientOff: boolean): boolean {
    return (
      (this.moving && !(ambientOff && this.life.tripping)) ||
      this.doorPass !== null ||
      this.momentGlanceT >= 0 ||
      this.momentGlanceAmount > 0.003 ||
      this.taskOn ||
      this.subagents.size > 0 ||
      this.pendingHelpers.size > 0 ||
      this.carryAmount > 0.004 ||
      this.carryTarget > 0 ||
      this.highlighted ||
      this.bumpT < BUMP_SECONDS ||
      this.selection.animating ||
      this.reaction.active ||
      (!ambientOff && this.life.active) ||
      (!ambientOff && (this.lifeProps?.showing ?? false)) ||
      this.props.celebrating ||
      ACTIVE_VISUALS.includes(this.visual) ||
      this.visualAge < SETTLE_SECONDS ||
      (this.visual === 'done' && poseStateFor(this.visual, this.visualAge) !== 'idle')
    );
  }

  get hasCustomRig(): boolean {
    return this.custom;
  }

  get agentId(): string {
    return this.config.id;
  }

  get taskActive(): boolean {
    return this.taskOn;
  }

  get moving(): boolean {
    const w = this.env.crowd.get(this.config.id);
    return !!w && (w.state === 'walking' || w.state === 'running');
  }

  get running(): boolean {
    return this.env.crowd.get(this.config.id)?.state === 'running';
  }

  // Floor position and heading of the character (live crowd values).
  floor(out: { x: number; z: number; yaw: number }): void {
    const w = this.env.crowd.get(this.config.id);
    out.x = w?.x ?? this.group.position.x;
    out.z = w?.z ?? this.group.position.z;
    out.yaw = this.yaw;
  }

  get isShown(): boolean {
    return this.group.visible;
  }

  /** Distance from the character to its own seat */
  distanceToSeat(): number {
    const w = this.env.crowd.get(this.config.id);
    return w ? Math.hypot(w.x - this.env.slot.seat.x, w.z - this.env.slot.seat.z) : Infinity;
  }

  beginTask(): void {
    this.abortLife();
    this.taskOn = true;
    this.taskFaceYaw = null;
    this.env.crowd.setPriority(this.config.id, 10);
  }

  // Give control back: the character walks to where its state says it belongs (usually its seat).
  endTask(): void {
    if (!this.taskOn) return;
    this.taskOn = false;
    this.taskFaceYaw = null;
    this.carryTarget = 0;
    this.env.crowd.setPriority(this.config.id, 0);
    this.goTo(this.hold.current);
  }

  taskGoTo(target: Placement, brisk = true, stroll = false): void {
    const { crowd, spots } = this.env;
    const id = this.config.id;
    spots.release(id);
    this.target = target;
    const w = crowd.get(id);
    if (!w) return;
    if (w.state !== 'walking' && w.state !== 'running') {
      crowd.teleport(id, { x: w.x, z: w.z }, this.yaw);
    }
    crowd.plan(id, target, stroll ? { leisurely: true } : { brisk });
    this.planned = true;
  }

  taskFace(yaw: number | null): void {
    this.taskFaceYaw = yaw;
  }

  setCarrying(on: boolean): void {
    this.carryTarget = on ? 1 : 0;
  }

  setOnCall(on: boolean): void {
    this.phone.setOpen(on);
  }

  setRinging(on: boolean): void {
    this.label.setRinging(on);
  }

  // A quick nod. Works on top of whatever the character is doing (also while seated at work).
  nod(): void {
    this.nodTime = 0;
  }

  /** Where a carried folder is held: in front of the chest (lower when the character sits) */
  carryAnchor(out: Vector3): Vector3 {
    // animals carry the folder in the mouth or on the back (the rig knows where those are right
    // now).
    const style = this.def?.handoff.style;
    if ((style === 'mouth' || style === 'back') && this.rig.carryPoint) {
      const point = this.rig.carryPoint(style, out);
      if (point) return point;
    }
    // A character with real hands holds the folder in its right hand (the carry layer poses the
    // arm).
    const hand = this.def?.handoff.style === 'hands' ? this.rig.getBone('rightHand') : null;
    if (hand) {
      hand.getWorldPosition(out);
      // The folder lies flat just under and in front of the palm.
      return out.set(
        out.x + Math.sin(this.yaw) * 0.04,
        Math.max(0.15, out.y - 0.015),
        out.z + Math.cos(this.yaw) * 0.04,
      );
    }
    const seated = this.player.params.seated;
    const y = this.rig.height * 0.5 - (seated ? this.metrics.sitDrop : 0);
    return out.set(
      this.group.position.x + Math.sin(this.yaw) * 0.3 * CHARACTER_SCALE,
      Math.max(0.2, y),
      this.group.position.z + Math.cos(this.yaw) * 0.3 * CHARACTER_SCALE,
    );
  }

  /** Light up (or not) a ring at the feet: the character a dragged message would be handed to */
  setHighlight(on: boolean): void {
    if (on === this.highlighted) return;
    this.highlighted = on;
    if (on && !this.ring) {
      const material = new MeshBasicMaterial({
        color: this.config.color,
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
      });
      this.ring = new Mesh(new RingGeometry(0.44, 0.56, 40), material);
      this.ring.rotation.x = -Math.PI / 2;
      this.ring.position.y = 0.03;
      this.group.add(this.ring);
    }
    if (this.ring) this.ring.visible = on;
  }

  // Show the accent selection ring (the chat is open) or hide it.
  setSelected(on: boolean): void {
    this.selection.setSelected(on);
  }

  get atGlobe(): boolean {
    return this.place === 'globe';
  }

  setConfig(config: AgentConfig): void {
    if (this.retired) return; // a departure ghost stands for nobody any more
    const before = this.plateKey === '' ? null : this.config.name;
    this.config = config;
    // called on every event: only redraw the nameplate texture when something on it changed.
    const key = identityKey(config);
    if (key === this.plateKey) return;
    this.plateKey = key;
    // a rename (not the first config, not just a colour or role change): the nameplate flips round
    // to the new name
    const renamed = before !== null && before !== config.name && !this.reducedMotion;
    this.ctx.desk.setNameplate(config.name, config.role, config.color, renamed);
    this.ctx.desk.setAccent(config.color);
    this.label.setAccent(config.color);
    this.label.setName(config.name);
    this.thought.setAccent(config.color);
    this.selection?.setAccent(config.color);
    this.props?.setAccent(config.color);
  }

  setEnv(env: MovementEnv): void {
    this.abortLife(true);
    this.env = env;
    const id = this.config.id;
    this.taskOn = false;
    this.taskFaceYaw = null;
    this.carryTarget = 0;
    this.target =
      this.place === 'desk' ? env.slot.seat : env.spots.claim(id, this.place as SharedPlace);
    if (!env.crowd.has(id)) env.crowd.add(id, this.target, { yaw: this.target.yaw });
    this.yaw = this.target.yaw;
    this.planned = true;
    for (const [subId, sub] of this.subagents) sub.setEnv(env, `${id}/${subId}`);
  }

  setRig(rig: CharacterRig, custom: boolean, def: CharacterDef | null = null): void {
    const old = this.rig;
    this.group.remove(old.root);
    // the sip mug hangs on the old rig's hand
    this.sipMug?.dispose();
    this.sipMug = null;
    this.sipT = -1;
    old.dispose();
    // The spare mini on the shelf is a copy of the character that just left
    for (const spare of this.miniPool) spare.dispose();
    this.miniPool.length = 0;
    this.rig = rig;
    this.custom = custom;
    this.def = def;
    if (custom) {
      this.loadToken++;
      this.awaiting = false;
      this.group.visible = true;
    }
    this.group.add(rig.root);
    this.headProbe = null; // measured on the new model when the next cloud is wanted
    this.player = rig.createAnimator?.() ?? new AnimationPlayer(rig);
    // Real clips (when the library is loaded) are retargeted for this rig the first time they play
    this.rigClips =
      def && !rig.createAnimator ? (this.ctx.characters?.clips.forRig(rig) ?? null) : null;
    const clips = this.rigClips;
    this.player.setClipResolver(clips ? (name) => clips.clip(name) : null);
    this.performer.setPlan({
      animations: def ? resolveAnimations(def.animations) : DEFAULT_ANIMATIONS,
      signatures: [...(def?.signatures ?? []), ...quirkSignatures(def?.id)],
    });
    this.metrics = measureRig(rig);
    this.sitter = null;
    this.lapTablet?.dispose();
    this.lapTablet = null;
    this.applyMetrics();
    this.sizeHitbox();
    this.quirkProps?.dispose();
    this.quirkProps = quirkPropFor(def?.id, this.ctx.desk.group);
    this.animalProps?.dispose();
    this.animalProps = null;
    if (rig.animal) {
      this.animalProps = new AnimalProps(def?.id === 'cat' ? 'cat' : 'pug', def?.id === 'cat');
      this.ctx.desk.group.add(this.animalProps.group);
    }
    this.lastPose = null; // re-apply props / clip on the next frame
    this.lastFaceState = null;
    rig.setHover?.(this.hoverAmount);
  }

  createDefaultRig(): CharacterRig {
    return new PlaceholderRig({ accent: this.config.color, size: CHARACTER_SCALE });
  }

  private describe(ref: string): ClipInfo | null {
    return this.rig.describeRef?.(ref) ?? describeRef(ref, this.rigClips);
  }

  private applyMetrics(): void {
    this.player.params.sitDrop = this.metrics.sitDrop;
    this.ctx.desk.chair.setSeatHeight(this.metrics.seatY);
  }

  private sizeHitbox(): void {
    const h = this.rig.height;
    this.hitbox.geometry.dispose();
    this.hitbox.geometry = new BoxGeometry(0.8, h * 1.08, 0.8);
    this.hitbox.position.y = h * 0.52;
  }

  get currentCharacterId(): string | null {
    return this.characterId;
  }

  /** The loaded character's definition (null for the placeholder or an user's own file) */
  get characterDef(): CharacterDef | null {
    return this.def;
  }

  get waitingForCharacter(): boolean {
    return this.awaiting;
  }

  setCharacter(
    id: string | null,
    how: 'enter' | 'swap' | 'now' = 'enter',
    delay = 0,
    variant = this.variant,
  ): void {
    if (this.characterSet && id === this.characterId && !this.awaiting) {
      this.setVariant(variant);
      return;
    }
    this.characterSet = true;
    this.characterId = id;
    this.variant = variant;
    const token = ++this.loadToken;
    const host = this.ctx.characters;
    if (id === null || !host) {
      // no character yet: stay hidden until one arrives. Without a roster the placeholder shows.
      this.awaiting = id === null && !!host;
      this.group.visible = !this.awaiting;
      return;
    }
    if (how !== 'swap') this.group.visible = false;
    this.awaiting = true;
    void host.loadRig(id, { variant }).then((loaded) => {
      if (token !== this.loadToken) {
        loaded?.rig.dispose();
        return;
      }
      if (!loaded) {
        this.awaiting = false;
        this.group.visible = true;
        return;
      }
      const def = host.get(id)?.def ?? null;
      this.setRig(loaded.rig, false, def);
      this.dressVariant(); // the colourway may have changed while the model loaded
      this.rig.lookAt?.(null);
      window.setTimeout(() => {
        if (token === this.loadToken) this.refillMiniPool();
      }, MINI_POOL_DELAY_MS);
      const root = this.rig.root;
      const show = (): void => {
        if (token !== this.loadToken) return;
        root.visible = true;
        this.awaiting = false;
        if (how === 'enter') {
          this.entranceDelay = delay;
          this.group.visible = false;
        } else {
          this.group.visible = true;
          if (how === 'swap') this.introT = 0;
        }
      };
      const warm = this.ctx.warm;
      if (warm) {
        root.visible = false;
        void warm(this.group).then(show, show);
      } else show();
    });
  }

  get currentVariant(): number {
    return this.variant;
  }

  setVariant(variant: number): void {
    if (variant === this.variant) return;
    this.variant = variant;
    this.dressVariant();
  }

  private dressVariant(): void {
    if (!this.def || this.custom) return;
    const tints = effectiveTints(this.def, this.variant);
    applyVariantTints(this.rig.root, tints);
    for (const rig of this.miniPool) applyVariantTints(rig.root, tints);
    for (const sub of this.subagents.values()) sub.dress(tints);
  }

  // Forget which roster character this is (the next setCharacter always applies).
  forgetCharacter(): void {
    this.characterSet = false;
    this.characterId = null;
    this.loadToken++;
  }

  get debugRef(): string | null {
    return this.performer.currentRef + (this.performer.activeSignature ? ' [sig]' : '');
  }

  debugForce(ref: string | null): void {
    this.forcedRef = ref;
  }

  setEntranceDoor(door: { stand: Placement; pass: DoorPass; onStart?: () => void } | null): void {
    this.entranceDoor = door ? { ...door, onStart: door.onStart ?? null } : null;
  }

  beginDoorPass(pass: DoorPass, onDone?: () => void): void {
    this.doorPass = { pass, t: 0, onDone: onDone ?? null };
    this.passBehind = false;
  }

  // the character is in the middle of a scripted walk through a doorway.
  get passingDoor(): boolean {
    return this.doorPass !== null;
  }

  private beginWalkIn(): void {
    const id = this.config.id;
    const { crowd } = this.env;
    const side = this.entranceDoor;
    if (side) {
      // from a side door: in the doorway, facing into the room, then a few steps to the stand, then
      // to the seat
      this.entranceDoor = null;
      const yaw = side.stand.yaw + Math.PI;
      crowd.teleport(id, { x: side.stand.x, z: side.stand.z }, yaw);
      this.yaw = yaw;
      this.group.position.set(side.stand.x, 0, side.stand.z);
      this.group.visible = true;
      this.entering = true;
      side.onStart?.();
      this.beginDoorPass(side.pass, () => this.goTo(this.hold.current));
      return;
    }
    crowd.teleport(id, { x: DOOR_SPOT.x, z: DOOR_SPOT.z }, DOOR_SPOT.yaw);
    this.yaw = DOOR_SPOT.yaw;
    this.group.position.set(DOOR_SPOT.x, 0, DOOR_SPOT.z);
    this.group.visible = true;
    this.entering = true;
    this.goTo(this.hold.current, { calm: this.strollIn });
  }

  // Still coming in: waiting at the door, or walking from it to the chair (a hire's moment waits
  // for this to end).
  get walkingIn(): boolean {
    return this.entering || this.entranceDelay !== null || this.entranceDoor !== null;
  }

  get handoffStyle(): string | null {
    return this.custom ? null : (this.def?.handoff.style ?? null);
  }

  hasCarryPoint(style: string | null): boolean {
    if (style !== 'mouth' && style !== 'back') return true;
    return typeof this.rig.carryPoint === 'function';
  }

  boxAnchor(out: Vector3): Vector3 {
    const left = this.rig.getBone('leftHand');
    const right = this.rig.getBone('rightHand');
    if (left && right && !this.rig.animal) {
      left.getWorldPosition(out);
      right.getWorldPosition(_glance);
      return out.add(_glance).multiplyScalar(0.5);
    }
    return this.carryAnchor(out);
  }

  shoulderAnchor(out: Vector3): Vector3 {
    const arm = this.rig.animal
      ? null
      : (this.rig.getBone('rightUpperArm') ?? this.rig.getBone('rightShoulder'));
    if (arm) return arm.getWorldPosition(out);
    // facing (sin yaw, cos yaw): the character's right is (-cos yaw, sin yaw)
    const g = this.group.position;
    const side = this.rig.height * 0.13;
    return out.set(
      g.x - Math.cos(this.yaw) * side,
      g.y + this.rig.height * 0.8,
      g.z + Math.sin(this.yaw) * side,
    );
  }

  backAnchor(out: Vector3): Vector3 {
    if (this.rig.carryPoint) {
      const point = this.rig.carryPoint('back', out);
      if (point) return point;
    }
    return this.carryAnchor(out);
  }

  get facingYaw(): number {
    return this.yaw;
  }

  glanceAt(point: { x: number; y: number; z: number }, seconds: number): void {
    if (this.reducedMotion || this.retired) return;
    this.momentGlanceAt.set(point.x, point.y, point.z);
    this.momentGlanceT = 0;
    this.momentGlanceFor = seconds;
  }

  setMomentPose(scale: number, dx = 0, dz = 0): void {
    this.momentScale = scale;
    this.momentOffset.x = dx;
    this.momentOffset.z = dz;
  }

  /** True once retire() made this the ghost of a departure */
  get isRetired(): boolean {
    return this.retired;
  }

  retire(ghostId: string): void {
    if (this.retired) return;
    this.abortLife();
    this.cancelReaction();
    this.clearGag();
    this.forcedRef = null;
    this.cueState = null;
    this.entranceDelay = null;
    this.entering = false;
    this.entranceDoor = null;
    this.doorPass = null;
    this.passBehind = false;
    for (const sub of this.subagents.values()) sub.dispose();
    this.subagents.clear();
    for (const waiting of this.pendingHelpers.values()) window.clearTimeout(waiting.timer);
    this.pendingHelpers.clear();
    for (const rig of this.miniPool) rig.dispose();
    this.miniPool.length = 0;
    this.loadToken++; // a model still loading must not dress the ghost
    this.label.dispose();
    this.thought.dispose();
    this.selection.setSelected(false);
    this.setHighlight(false);
    this.phone.setOpen(false);
    this.hoverTarget = 0;
    this.hitbox.userData = {};
    this.retired = true;
    this.env.crowd.remove(this.config.id);
    this.env.spots.release(this.config.id);
    this.config = { ...this.config, id: ghostId };
    this.visual = 'idle';
    this.visualAge = SETTLE_SECONDS;
    this.activeTool = null;
    this.lastFaceState = null;
    this.taskOn = true;
    this.taskFaceYaw = null;
    this.carryTarget = 0;
  }

  rejoin(crowd: Crowd, spots: SpotAllocator): void {
    if (!this.retired) return;
    const id = this.config.id;
    if (this.env.crowd !== crowd) this.env.crowd.remove(id);
    if (crowd.has(id)) return;
    const here = { x: this.group.position.x, z: this.group.position.z };
    const at = crowd.grid.nearestWalkable(here) ?? here;
    crowd.add(id, at, { yaw: this.yaw, priority: 10 });
    this.env = { ...this.env, crowd, spots };
    this.planned = true;
  }

  get crowd(): Crowd {
    return this.env.crowd;
  }

  setHover(on: boolean): void {
    this.hoverTarget = on ? 1 : 0;
  }

  /** A quick click squash (Y 0.94, XZ 1.04, then back with a little overshoot) */
  pulse(): void {
    this.pulseT = 0;
  }

  bump(towards: Vector3 | null): boolean {
    if (!this.group.visible || this.taskOn || this.moving) return false;
    if (this.reducedMotion) {
      this.pulse();
      return true;
    }
    const w = this.env.crowd.get(this.config.id);
    this.bumpDir = bumpDirection(
      { x: w?.x ?? this.group.position.x, z: w?.z ?? this.group.position.z },
      towards ? { x: towards.x, z: towards.z } : null,
    );
    this.bumpT = 0;
    return true;
  }

  // Play a specific animation state for a moment (a wave on arriving, bending down to pick up a
  // folder)
  cue(state: AnimState, seconds: number): void {
    this.cueState = state;
    this.cueUntil = this.time + seconds;
  }

  react(kind: ReactionKind, opts: { side?: Side; duringTask?: boolean } = {}): boolean {
    const allowed = mayStartReaction(kind, {
      visible: this.group.visible,
      reducedMotion: this.reducedMotion,
      task: this.taskOn,
      moving: this.moving,
      entering: this.entering || this.entranceDelay !== null,
      needsApproval: this.visual === 'needs_approval',
      sad: this.visual === 'error' || this.visual === 'blocked',
      duringTask: opts.duringTask,
    });
    // (a running gag holds the clip: a reaction would be overwritten the same frame, so it waits
    // for the next event)
    if (!allowed || this.reaction.active || this.gagRef !== null) return false;
    // something that really happened to the agent (a failing test, a pass) outranks a sip or a
    // stretch
    if (this.life.kind === 'desk') this.endActivitySoon();
    const animal = !!this.rig.animal;
    const layerOnly = !animal && !isClipReaction(kind);
    const ref = layerOnly
      ? null
      : animal
        ? animalReactionRef(kind)
        : `proc:${reactionClipId(kind, opts.side)}`;
    let seconds = REACTION_SECONDS[kind];
    if (ref) {
      const info = this.describe(ref);
      if (!info) return false;
      if (animal) seconds = info.duration;
    }
    this.reaction.start(kind, ref, seconds, !!opts.duringTask);
    const face = REACTION_FACE[kind];
    if (face && ref) this.rig.setFace?.(face);
    return true;
  }

  // The reaction playing now, or null.
  get reactingKind(): ReactionKind | null {
    return this.reaction.kind;
  }

  cancelReaction(): void {
    if (this.reaction.cancel()) this.onReactionEnded();
  }

  get displayedVisual(): VisualState {
    return this.visual;
  }

  private onReactionEnded(): void {
    this.reactionEnded = true;
    this.player.layers.footTap = 0;
    this.player.layers.watch = 0;
    this.lastFaceState = null;
  }

  setSpringsActive(on: boolean): void {
    this.rig.setSpringsActive?.(on);
    for (const rig of this.miniPool) rig.setSpringsActive?.(on);
  }

  private refillMiniPool(): void {
    const host = this.ctx.characters;
    const id = this.custom ? null : this.characterId; // no roster copy of the user's own model (startHelper)
    if (!host || !id || this.miniFilling || this.miniPool.length >= 1) return;
    this.miniFilling = true;
    const token = this.loadToken;
    void this.loadHelper(host, id)
      .then((rig) => {
        this.miniFilling = false;
        if (!rig) return;
        if (token !== this.loadToken) {
          rig.dispose();
          return;
        }
        this.miniPool.push(rig);
      })
      .catch(() => {
        this.miniFilling = false;
      });
  }

  private async loadHelper(host: CharacterHost, id: string): Promise<CharacterRig | null> {
    const variant = this.variant;
    const rig = await loadHelperRig(host, id, { variant, accent: this.config.color });
    // the colourway may have changed while it loaded (a spare must wear what its user wears)
    if (rig && variant !== this.variant)
      applyVariantTints(rig.root, effectiveTints(this.def, this.variant));
    return rig;
  }

  setDisplay(visual: VisualState, label: string, activeTool: ActiveTool | null = null): void {
    if (visual !== this.visual) {
      this.visual = visual;
      this.visualAge = 0;
    }
    this.activeTool = activeTool;
    this.label.setText(label);
    this.label.setVisual(visual);
    const tone: LabelTone =
      visual === 'needs_approval' ? 'approval' : visual === 'error' ? 'error' : 'normal';
    this.label.setTone(tone);
    // the desk says the same thing the character shows (the monitor's card, the lamp)
    this.ctx.desk.cues.setVisual(visual);
  }

  // the off-track alert this agent's label wears (null = none): its desk shows a small prop while
  // the alert lasts
  setOffTrack(kind: OffTrackKind | null): void {
    this.ctx.desk.cues.setOffTrack(kind);
  }

  syncSubagents(all: readonly SubagentInfo[]): void {
    // two to five helpers each get their own character; six or more become four and a "+N more"
    // one.
    const { shown, more } = characterSlots(all);
    const list: SubagentInfo[] =
      more > 0
        ? [
            ...shown,
            {
              id: MORE_HELPERS_ID,
              description: `+${more} more helpers`,
              visual: 'idle',
              label: `+${more} more`,
            },
          ]
        : shown;
    const seen = new Set<string>();
    for (const info of list) {
      seen.add(info.id);
      const existing = this.subagents.get(info.id);
      if (existing) {
        existing.setInfo(info);
        continue;
      }
      const waiting = this.pendingHelpers.get(info.id);
      if (waiting) {
        waiting.info = info;
        continue;
      }
      this.startHelper(info);
    }
    for (const [id, sub] of this.subagents) {
      if (!seen.has(id)) sub.retire();
    }
    // A helper that ended before its small copy arrived never came out: nothing to run back.
    for (const [id, waiting] of this.pendingHelpers) {
      if (seen.has(id)) continue;
      this.pendingHelpers.delete(id);
      window.clearTimeout(waiting.timer);
    }
  }

  private startHelper(info: SubagentInfo): void {
    const spare = this.miniPool.pop() ?? null;
    if (spare) {
      this.spawnHelper(info, spare);
      this.refillMiniPool();
      return;
    }
    const host = this.ctx.characters;
    // (wearing the user's own model
    const id = this.custom ? null : this.characterId;
    if (!host || !id) {
      this.spawnHelper(info, null);
      return;
    }
    const token = this.loadToken;
    const waiting: PendingHelper = {
      info,
      timer: window.setTimeout(() => {
        // too slow: the code-built helper goes first, and the copy that arrives later goes to the
        // shelf
        if (this.pendingHelpers.get(info.id) !== waiting) return;
        this.pendingHelpers.delete(info.id);
        this.spawnHelper(waiting.info, null);
      }, HELPER_LOAD_PATIENCE_MS),
    };
    this.pendingHelpers.set(info.id, waiting);
    void this.loadHelper(host, id)
      .catch(() => null)
      .then((rig) => {
        if (token !== this.loadToken) {
          rig?.dispose();
          if (this.pendingHelpers.get(info.id) === waiting) {
            window.clearTimeout(waiting.timer);
            this.pendingHelpers.delete(info.id);
            this.startHelper(waiting.info);
          }
          return;
        }
        if (this.pendingHelpers.get(info.id) !== waiting) {
          // gone (the helper ended, or the timer gave up): keep it on the shelf for the next one
          if (rig && this.miniPool.length < 1) this.miniPool.push(rig);
          else rig?.dispose();
          return;
        }
        window.clearTimeout(waiting.timer);
        this.pendingHelpers.delete(info.id);
        this.spawnHelper(waiting.info, rig);
      });
  }

  private spawnHelper(info: SubagentInfo, miniRig: CharacterRig | null): void {
    const sub = new SubagentActor(
      info,
      this.config.color,
      this.ctx,
      this.env,
      `${this.config.id}/${info.id}`,
      {
        nod: () => this.nod(),
        anchor: (out) => this.carryAnchor(out),
        lively: () => this.livelyOn && !this.reducedMotion,
      },
      miniRig,
    );
    this.subagents.set(info.id, sub);
  }

  get subagentCount(): number {
    return this.subagents.size;
  }

  private goTo(place: PlaceId, how: { calm?: boolean; hurry?: boolean } = {}): void {
    const { crowd, spots, slot } = this.env;
    const id = this.config.id;
    this.place = place;
    if (place === 'desk') {
      spots.release(id);
      this.target = slot.seat;
    } else {
      this.target = spots.claim(id, place as SharedPlace);
    }
    const w = crowd.get(id);
    if (!w) return;
    // Standing still: start the walk from the heading the character is showing
    if (w.state !== 'walking' && w.state !== 'running') {
      crowd.teleport(id, { x: w.x, z: w.z }, this.yaw);
    }
    crowd.plan(id, this.target, how.hurry ? { brisk: true } : how.calm ? { leisurely: true } : {});
    this.planned = true;
  }

  // Call once per frame AFTER crowd.step(dt): reads the walker back and poses the character.
  update(dt: number): void {
    this.time += dt;
    this.visualAge += dt;

    const pose = poseStateFor(this.visual, this.visualAge);
    const spec = STATE_SPECS[pose];
    const { crowd, slot } = this.env;
    const id = this.config.id;
    const w = crowd.get(id);
    if (!w) return;

    // waiting to walk in from the door.
    if (this.entranceDelay !== null) {
      this.entranceDelay -= dt;
      if (this.entranceDelay <= 0) {
        this.entranceDelay = null;
        this.beginWalkIn();
      }
    }
    if (!this.group.visible) {
      // Nothing is drawn yet (no character assigned, still loading, or waiting at the door).
      this.rig.update(dt);
      return;
    }

    let moving = w.state === 'walking' || w.state === 'running';
    // a scripted walk through a doorway is a walk
    if (this.doorPass) moving = true;
    const task = this.taskOn;
    if (!task) {
      // A lively-office trip names its own place while it is out or there (and the desk on the way
      // back)
      const trip = this.lifeStep;
      const lifeOn = this.life.active;
      const place = this.hold.step(
        trip?.place ?? placeFor(this.visual, this.activeTool),
        dt,
        !moving && this.planned,
        URGENT_STATES.includes(this.visual) ||
          (lifeOn && (trip?.hurry === true || this.visual === 'blocked')),
      );
      if (place !== this.place) {
        this.goTo(place, { calm: lifeOn && !trip?.hurry, hurry: lifeOn && trip?.hurry === true });
        moving = w.state === 'walking' || w.state === 'running';
      }
    }

    if (this.doorPass) {
      const { dx, dz } = this.doorPass.pass;
      this.yaw = turnToward(this.yaw, Math.atan2(dx, dz), FOLLOW_TURN * dt);
    } else if (moving) {
      this.yaw = turnToward(this.yaw, w.yaw, FOLLOW_TURN * dt);
    } else {
      const face = task
        ? (this.taskFaceYaw ?? this.target.yaw)
        : this.lifeFaceYaw !== null && this.place !== 'desk'
          ? this.lifeFaceYaw
          : spec.facing === 'camera' && this.place === 'desk'
            ? CAMERA_FACING_YAW
            : this.target.yaw;
      // on a sofa the body follows the seat, the head does the looking
      const onLounge = slot.lounge && !task && this.place === 'desk';
      this.yaw = turnToward(
        this.yaw,
        onLounge ? seatedYaw(face, slot.seat.yaw) : face,
        (task ? FOLLOW_TURN * 0.5 : SETTLE_TURN) * dt,
      );
    }

    const motion: Motion = !moving
      ? 'stand'
      : w.waiting
        ? 'wait'
        : w.state === 'running'
          ? 'run'
          : 'walk';
    if (motion === 'walk' || motion === 'run')
      this.stride += (this.doorPass ? PASS_SPEED : w.speed) * dt;

    const seated =
      !task &&
      postureFor(pose, this.rig.animal === true) === 'seated' &&
      this.place === 'desk' &&
      !moving &&
      Math.hypot(w.x - slot.seat.x, w.z - slot.seat.z) < SEAT_EPSILON;
    // A seated character stays on its chair: the crowd never asks it to step aside
    crowd.setPinned(id, seated);
    if (
      this.place === 'desk' &&
      !task &&
      !moving &&
      this.planned &&
      Math.hypot(w.x - slot.seat.x, w.z - slot.seat.z) > SEAT_EPSILON
    ) {
      this.strandedFor += dt;
      if (this.strandedFor > 1.2) {
        this.strandedFor = 0;
        this.goTo('desk');
        moving = w.state === 'walking' || w.state === 'running';
      }
    } else {
      this.strandedFor = 0;
    }
    const params = this.player.params;
    params.seated = seated;
    params.walkPhase = this.stride * (motion === 'run' ? RUN_PHASE_PER_UNIT : WALK_PHASE_PER_UNIT);
    this.player.layers.lookAround = pose === 'idle' && !moving && !task ? 0.6 : 0;
    const fileWanted = this.lifeFileWanted();
    if (fileWanted !== this.lifeCarrying) {
      this.lifeCarrying = fileWanted;
      if (!task) this.carryTarget = fileWanted ? 1 : 0;
    }
    // Handoff layers: arms holding the folder, and a quick nod
    this.carryAmount += (this.carryTarget - this.carryAmount) * Math.min(1, dt * 9);
    if (Math.abs(this.carryTarget - this.carryAmount) < 0.004) this.carryAmount = this.carryTarget;
    this.player.layers.carry = this.carryAmount;
    this.nodTime += dt;
    const nodK = this.nodTime / NOD_SECONDS;
    this.player.layers.nod = nodK < 1 ? Math.max(0, Math.sin(nodK * Math.PI * 3)) : 0;
    // What this character is doing right now, as an animation state; the Performer picks the
    // variant
    let animState: AnimState =
      motion === 'run'
        ? 'run'
        : motion === 'walk'
          ? this.entering
            ? 'entrance'
            : 'walk'
          : motion === 'wait'
            ? 'idle'
            : task
              ? this.carryTarget > 0 || this.carryAmount > 0.02
                ? 'carry'
                : 'idle'
              : animStateFor(pose);
    if (this.cueState && this.time < this.cueUntil && !moving) animState = this.cueState;
    // an animal works with its paws up on the desk
    if (seated && slot.lounge && this.rig.animal && LAP_WORK.includes(this.visual))
      animState = 'idle';
    // Arrived at the chair after walking in: sit down and wave hello.
    if (
      this.entering &&
      !moving &&
      Math.hypot(w.x - slot.seat.x, w.z - slot.seat.z) < SEAT_EPSILON
    ) {
      this.entering = false;
      this.cue('wave', 2.2);
      animState = 'wave';
    }
    // A finished agent rests (leans back, stretches) instead of fidgeting at random
    this.performer.setPrefer(this.visual === 'done' ? DONE_REST : null);
    const pick = this.performer.step(dt, animState, seated);
    // the lively office: one step of the running activity (activityPlayback.ts).
    const lifeActivity = this.life.activity;
    let lifeStep: RunStep | null = null;
    if (lifeActivity) {
      const lifeSpec = this.life.spec;
      lifeStep = this.life.step(dt, {
        animState,
        moving,
        task,
        reducedMotion: this.reducedMotion,
        enabled: this.livelyOn,
        visible: this.group.visible,
        needsApproval: this.visual === 'needs_approval',
        sad: this.visual === 'error' || this.visual === 'blocked',
        seated,
        atPlace:
          !!lifeSpec?.place &&
          this.place === lifeSpec.place &&
          !moving &&
          this.planned &&
          Math.hypot(w.x - this.target.x, w.z - this.target.z) < AT_PLACE,
        realPlaceIsDesk: placeFor(this.visual, this.activeTool) === 'desk',
      });
      if (lifeStep.ended) this.onLifeEnded(lifeActivity, lifeStep);
    }
    this.lifeStep = lifeStep && lifeStep.active ? lifeStep : null;
    const actRef = this.lifeStep?.ref ?? null;
    const step = this.reaction.step(dt, {
      animState,
      moving,
      task,
      reducedMotion: this.reducedMotion,
      visible: this.group.visible,
      needsApproval: this.visual === 'needs_approval',
      sad: this.visual === 'error' || this.visual === 'blocked',
    });
    if (step.ended) this.onReactionEnded();
    this.player.layers.footTap = step.footTap;
    this.player.layers.watch = step.watch;
    const reactRef = this.reaction.ref;
    if (this.forcedRef) this.player.play(this.forcedRef, 0, 0.25);
    else if (reactRef) this.player.play(reactRef, 0, REACT_FADE_IN);
    else if (actRef && !this.gagRef) this.player.play(actRef, 0, ACT_FADE_IN);
    else if ((pick.changed || this.reactionEnded || this.lifeClipEnded) && !this.gagRef) {
      // (after a reaction or an activity
      this.player.play(
        pick.ref,
        0,
        this.lifeClipEnded ? ACT_FADE_OUT : this.reactionEnded ? REACT_FADE_OUT : pick.fade,
      );
    }
    this.reactionEnded = false;
    this.lifeClipEnded = false;
    this.updateFaceAndGaze(dt, animState, moving, task);
    if (reactRef || actRef) this.player.layers.gaze.weight = 0; // the reaction (or the clip of an activity) owns the head
    this.applyGags(pick.ref, seated);
    this.rig.setLegCollision?.(!seated);
    this.rig.setSeated?.(seated);
    // The seated lower body is the same for every clip: knees together, legs turned off the desk.
    const seatLayer = this.player.layers.seat;
    seatLayer.weight = seated ? 1 : 0;
    // (at its desk the knees swing off that desk
    const lounge = this.env.slot.lounge ? SEAT_SHAPES[this.env.slot.lounge] : null;
    seatLayer.legYaw = lounge ? 0 : seatedLegYaw(this.yaw, this.env.slot.seat.yaw);
    this.pull += ((seated ? 1 : 0) - this.pull) * Math.min(1, dt * 6);
    if (Math.abs((seated ? 1 : 0) - this.pull) < 0.004) this.pull = seated ? 1 : 0;
    // The fidget layer (fidget.ts)
    this.player.layers.fidget = fidgetGain({
      state: animState,
      moving,
      task,
      reducedMotion: this.reducedMotion,
      oneShot: this.describe(this.player.current ?? '')?.oneShot === true,
    });
    this.player.update(dt);
    this.animalProps?.update(dt, this.pull, this.performer.activeSignature, this.player.elapsed);
    this.updatePresence(dt);

    if (pose !== this.lastPose) {
      this.lastPose = pose;
      this.props.setPose(pose);
    }

    // seated characters (and their chair) sit a little back from the solid desk front.
    const seatSpec = this.rig.seat;
    const back = seatSpec || lounge ? 0 : SEAT_PULL_BACK * this.pull;
    const sy = Math.sin(slot.seat.yaw);
    const cy = Math.cos(slot.seat.yaw);
    let px = w.x - sy * back;
    let pz = w.z - cy * back;
    let py = HOVER_LIFT * this.hoverAmount;
    if (lounge) {
      // On the sofa, the beanbag, the stool or the window seat
      const k = this.pull * this.pull * (3 - 2 * this.pull);
      this.sitter ??= new LoungeSitter(this.rig, this.metrics);
      const at = this.sitter.offset(lounge, seatSpec ? 0 : this.metrics.seatY);
      px += sy * at.forward * k;
      pz += cy * at.forward * k;
      py += at.up * k + (seatSpec ? Math.sin(Math.PI * Math.min(1, this.pull)) * seatSpec.hop : 0);
    } else if (seatSpec) {
      const k = this.pull * this.pull * (3 - 2 * this.pull);
      px += sy * seatSpec.forward * k + cy * seatSpec.side * k;
      pz += cy * seatSpec.forward * k - sy * seatSpec.side * k;
      py += seatSpec.lift * k + Math.sin(Math.PI * Math.min(1, this.pull)) * seatSpec.hop;
    }
    // a scripted walk through a doorway
    const through = this.doorPass;
    if (through) {
      through.t += dt / Math.max(0.05, through.pass.seconds);
      const along = passOffset(through.pass, through.t);
      px += through.pass.dx * along;
      pz += through.pass.dz * along;
      this.passBehind = behindWall(through.pass, along);
    }
    this.group.position.set(
      px + this.gagOffsetV.x + this.momentOffset.x,
      py + this.gagOffsetV.y,
      pz + this.gagOffsetV.z + this.momentOffset.z,
    );
    this.group.rotation.set(0, this.yaw + this.gagYawOffset, 0);
    if (through && through.t >= 1) {
      // the walk is over: an exit leaves the character out of sight, an entrance goes on to the
      // seat
      this.doorPass = null;
      this.passBehind = false;
      if (through.pass.endsHidden) this.group.visible = false;
      through.onDone?.();
    }
    const bumpDir = this.bumpDir;
    if (this.bumpAmount > 0 && bumpDir) {
      // The bump: shift and tip toward the other desk, around the feet (the crowd's w.x / w.z stay
      // as they were).
      this.group.position.x += bumpDir.x * BUMP_SHIFT * CHARACTER_SCALE * this.bumpAmount;
      this.group.position.z += bumpDir.z * BUMP_SHIFT * CHARACTER_SCALE * this.bumpAmount;
      _leanAxis.set(bumpDir.z, 0, -bumpDir.x);
      _lean.setFromAxisAngle(_leanAxis, BUMP_LEAN * this.bumpAmount);
      this.group.quaternion.premultiply(_lean);
    }
    // The chair lives in the desk's frame
    const onChair = seated && (!seatSpec || seatSpec.mode === 'chair');
    this.ctx.desk.chair.update(
      dt,
      !onChair,
      onChair ? this.yaw - slot.rotation + this.gagYawOffset : null,
      back,
    );
    this.applySip(dt, seated);
    this.quirkProps?.update(dt, this.player.current, this.player.elapsed);
    if (lounge) this.settleOnLounge(dt, lounge, seated, !!reactRef || !!actRef);
    else if (this.lapTablet) {
      this.lapTablet.dispose(); // it has a desk again
      this.lapTablet = null;
    }
    this.applyReach(
      dt,
      reactRef ? 'idle' : actRef ? (this.life.activity === 'notepad' ? 'note' : 'idle') : animState,
      seated && !lounge, // (a lounge place has no keyboard, papers or button)
    );
    this.updateLifeProps(dt);
    this.rig.update(dt);
    if (this.ring?.visible) this.ring.scale.setScalar(1 + 0.07 * Math.sin(this.time * 8));
    this.props.reducedMotion = this.reducedMotion;
    this.selection.update(dt, this.reducedMotion);

    // Head position for labels and the floating props above it.
    const head = this.rig.getBone('head');
    if (head) head.getWorldPosition(_head);
    else _head.set(w.x, this.rig.height, w.z);
    this.headWorld.copy(_head);
    this.trackHeadTop(dt);
    const onHead = this.props.markAmount > 0.15 && this.aimReady;
    this.props.anchored = onHead;
    if (onHead) this.props.group.position.set(this.aim.x, this.aim.y + MARK_HEAD_GAP, this.aim.z);
    else this.props.group.position.set(_head.x, _head.y + 0.3 * CHARACTER_SCALE, _head.z);
    this.props.update(dt, this.time, this.player.elapsed);
    this.phone.update(dt, this.time, this.headWorld, this.yaw, CHARACTER_SCALE, this.reducedMotion);
    const lift = hasOverheadProp(pose);
    // The label rides above whatever floats over the head: the "!" mark, or the taller thought
    // bubble
    const goal =
      this.props.thoughtAmount > 0.2 ? LABEL_LIFT_THOUGHT : lift ? LABEL_LIFT_MARK : LABEL_LIFT;
    this.labelLift += (goal - this.labelLift) * Math.min(1, dt * 8);

    for (const [subId, sub] of this.subagents) {
      sub.update(dt);
      if (sub.finished) {
        sub.dispose();
        this.subagents.delete(subId);
      }
    }
  }

  /** The sip idle: a mug in the right hand that goes to the lips on an arc (avatar/sipMug.ts) */
  private applySip(dt: number, seated: boolean): void {
    // the clip's own clock: the sip idle starts at 0 whenever it begins, however it was picked
    const sipping = this.player.current === 'proc:idle.sip' || this.player.current === GAG_SIP_REF;
    // (seated at the desk, or standing at the coffee counter on a lively-office coffee trip)
    this.sipT = (seated || this.life.tripping) && sipping ? this.player.elapsed : -1;
    if (!this.sipMug) {
      if (this.sipT < 0 || this.rig.animal || !this.rig.getBone('rightHand')) return;
      this.sipMug = new SipMug();
      this.sipMug.attach(this.rig);
      this.group.updateMatrixWorld(true);
    }
    this.sipMug.update(this.sipT, this.yaw, dt);
    this.applyMugWobble();
  }

  private settleOnLounge(dt: number, shape: SeatShape, seated: boolean, handsBusy: boolean): void {
    const sitter = this.sitter;
    if (!sitter) return;
    this.group.updateMatrixWorld(true);
    sitter.placeLegs(shape, this.env.slot.seat, this.pull);
    const working = seated && !this.taskOn && !handsBusy && LAP_WORK.includes(this.visual);
    if (working && !this.lapTablet && !this.rig.animal && sitter.lap(_reach)) {
      this.lapTablet = new HelperTablet(this.config.color, { scale: 1.1 });
      this.group.add(this.lapTablet.group);
    }
    const tablet = this.lapTablet;
    if (tablet) {
      tablet.setVisual(this.visual);
      tablet.step(dt, working);
      tablet.update(dt);
      if (tablet.showing && sitter.lap(_reach)) {
        tablet.group.position.copy(this.group.worldToLocal(_reach));
        tablet.group.updateWorldMatrix(true, true);
      }
    }
    const held = tablet?.amount ?? 0;
    sitter.restHands(dt, this.yaw, seated && !this.taskOn ? 1 - held : 0);
    if (tablet && held > 0) sitter.hold((side, out) => tablet.gripWorld(side, out), this.yaw, held);
  }

  private applyReach(dt: number, state: AnimState | 'note', seated: boolean): void {
    const key: keyof typeof REACH_GOALS | null =
      state === 'type' || state === 'read' || state === 'runCommand' || state === 'note'
        ? state
        : null;
    const want = seated && key && !this.taskOn && this.rig.boneRoot ? 1 : 0;
    if (key && want) this.reachKey = key;
    this.reachAmount += (want - this.reachAmount) * Math.min(1, dt * 7);
    if (Math.abs(want - this.reachAmount) < 0.004) this.reachAmount = want;
    if (this.reachAmount < 0.01) return;
    if (!this.armChains) {
      const chain = (side: 'left' | 'right'): ArmChain | null => {
        const upper = this.rig.getBone(`${side}UpperArm`);
        const lower = this.rig.getBone(`${side}LowerArm`);
        const hand = this.rig.getBone(`${side}Hand`);
        return upper && lower && hand ? { upper, lower, hand } : null;
      };
      this.armChains = { left: chain('left'), right: chain('right') };
    }
    const spec = REACH_GOALS[this.reachKey];
    const k = this.rig.height / 1.625;
    const yaw = this.yaw;
    _fwd.set(Math.sin(yaw), 0, Math.cos(yaw));
    _lat.set(Math.cos(yaw), 0, -Math.sin(yaw)); // the character's left
    this.group.updateMatrixWorld(true);
    for (const side of ['left', 'right'] as const) {
      const goal: ReachGoal | undefined = spec[side];
      const arm = this.armChains[side];
      if (!goal || !arm) continue;
      const desk = this.ctx.desk;
      if (goal.anchor === 'keyboard') {
        _anchor.set(SPOT.keyboard.x, DESK_TOP_Y + 0.016, SPOT.keyboard.z);
        desk.group.localToWorld(_anchor);
      } else if (goal.anchor === 'papers') {
        desk.papers.getWorldPosition(_anchor);
      } else {
        desk.plunger.getWorldPosition(_anchor);
      }
      // Fingers tap: the two wrists alternate a few millimetres up and down while typing.
      const tap =
        this.reachKey === 'type'
          ? Math.max(0, Math.sin(this.time * 14 + (side === 'left' ? 0 : 2.4))) * 0.012
          : 0;
      // Writing: the right hand scribbles a centimetre or two across the pad.
      const scribble =
        this.reachKey === 'note' && side === 'right' ? Math.sin(this.time * 11) * 0.012 : 0;
      _reach
        .copy(_anchor)
        .addScaledVector(_lat, (goal.lateral + scribble) * k)
        .addScaledVector(_fwd, goal.forward * k);
      _reach.y += (goal.lift - tap) * k;
      // The elbow hangs down and out a little (and a little back)
      _pole
        .set(0, -1, 0)
        .addScaledVector(_lat, side === 'left' ? 0.45 : -0.45)
        .addScaledVector(_fwd, -0.3);
      reachWith(arm, _reach, _pole, this.reachAmount);
    }
  }

  private updateFaceAndGaze(dt: number, state: AnimState, moving: boolean, task: boolean): void {
    const rig = this.rig;
    if (state !== this.lastFaceState) {
      this.lastFaceState = state;
      rig.setFace?.(faceFor(state));
    }
    const head = rig.getBone('head');
    if (!head || !rig.lookAt) {
      this.player.layers.gaze.weight = 0;
      return;
    }
    head.getWorldPosition(_look);
    let weight = 0;
    let target: Vector3 | null = null;
    if (!moving && !task) {
      if (MONITOR_STATES.includes(state)) {
        this.ctx.desk.monitor.group.getWorldPosition(_mon);
        _mon.y += 0.32; // the middle of the screen
        target = _mon;
        weight = 0.9;
      } else {
        // At the viewer (the isometric camera), with eyes only most of the time: a stare is creepy
        _mon.copy(_look).addScaledVector(TOWARD_CAMERA, 6);
        target = _mon;
        weight = state === 'idle' ? 0.25 : 0.5;
      }
    }
    const glanceWant = this.lifeStep?.gaze
      ? bump(this.lifeStep.elapsed, 0, GLANCE_SECONDS, 0.45)
      : 0;
    this.lifeGazeAmount += (glanceWant - this.lifeGazeAmount) * Math.min(1, dt * 10);
    if (Math.abs(glanceWant - this.lifeGazeAmount) < 0.003) this.lifeGazeAmount = glanceWant;
    // a moment's glance (a coworker looking over at a new hire, or at someone heading out)
    let momentWant = 0;
    if (this.momentGlanceT >= 0) {
      this.momentGlanceT += dt;
      momentWant = bump(this.momentGlanceT, 0, this.momentGlanceFor, 0.4);
      if (this.momentGlanceT >= this.momentGlanceFor) this.momentGlanceT = -1;
      if (this.reducedMotion) {
        this.momentGlanceT = -1;
        momentWant = 0;
      }
    }
    this.momentGlanceAmount += (momentWant - this.momentGlanceAmount) * Math.min(1, dt * 10);
    if (Math.abs(momentWant - this.momentGlanceAmount) < 0.003)
      this.momentGlanceAmount = momentWant;
    const glance = Math.max(this.lifeGazeAmount, this.momentGlanceAmount);
    let twist = 0;
    if (target) {
      const g = gazeAngles(_look.x, _look.y, _look.z, target.x, target.y, target.z, this.yaw);
      let yaw = g.yaw;
      let pitch = g.pitch * (MONITOR_STATES.includes(state) ? 0.45 : 1);
      let eyes = target;
      if (glance > 0.002 && this.glancePoint(_glance)) {
        const g2 = gazeAngles(_look.x, _look.y, _look.z, _glance.x, _glance.y, _glance.z, this.yaw);
        const turn = Math.max(-GLANCE_MAX_YAW, Math.min(GLANCE_MAX_YAW, g2.yaw));
        yaw = lerp(yaw, turn, glance);
        pitch = lerp(pitch, g2.pitch * 0.5, glance);
        weight = Math.max(weight, 0.92 * glance);
        twist = turn * 0.34 * glance;
        if (glance > 0.5) eyes = _glance;
      }
      this.player.layers.gaze.yaw = yaw;
      this.player.layers.gaze.pitch = pitch;
      rig.lookAt(eyes);
    } else {
      rig.lookAt(null);
    }
    this.player.layers.gaze.weight = weight;
    this.player.layers.twist = twist;
  }

  private glancePoint(out: Vector3): boolean {
    if (this.momentGlanceAmount > this.lifeGazeAmount) {
      out.copy(this.momentGlanceAt);
      return true;
    }
    if (this.life.activity === 'peekHelper') {
      for (const sub of this.subagents.values()) {
        if (sub.finished) continue;
        out.set(sub.group.position.x, 0.35, sub.group.position.z);
        return true;
      }
    }
    // the second screen stands to one side of the first (the side alternates from one glance to the
    // next)
    this.ctx.desk.monitor.group.getWorldPosition(out);
    out.y += 0.32;
    out.x += Math.cos(this.yaw) * 1.15 * this.lifeGazeSide;
    out.z -= Math.sin(this.yaw) * 1.15 * this.lifeGazeSide;
    return true;
  }

  private updatePresence(dt: number): void {
    const k = Math.min(1, dt / HOVER_SECONDS);
    this.hoverAmount += (this.hoverTarget - this.hoverAmount) * k;
    if (Math.abs(this.hoverTarget - this.hoverAmount) < 0.01) this.hoverAmount = this.hoverTarget;
    this.rig.setHover?.(this.hoverAmount);

    let sx = 1;
    let sy = 1;
    if (this.introT < POP_SECONDS) {
      this.introT += dt;
      const p = Math.max(0.001, easeOutBack(Math.min(1, this.introT / POP_SECONDS)));
      sx = sy = p;
    }
    if (this.pulseT < 0.24) {
      this.pulseT += dt;
      // 80 ms down, then 160 ms back with a little overshoot
      const down =
        this.pulseT < 0.08 ? this.pulseT / 0.08 : 1 - easeOutBack((this.pulseT - 0.08) / 0.16);
      const d = Math.max(-0.4, Math.min(1, down));
      sy *= 1 - 0.06 * d;
      sx *= 1 + 0.04 * d;
    }
    this.bumpAmount = 0;
    if (this.bumpT < BUMP_SECONDS) {
      this.bumpT += dt;
      // A handoff or a walk that began mid-bump ends it at once (the crowd position is never
      // touched).
      if (this.taskOn || this.moving) this.bumpT = BUMP_SECONDS;
      const pose = bumpPose(this.bumpT, this.reducedMotion);
      this.bumpAmount = pose.amount;
      sy *= pose.scaleY;
      sx *= pose.scaleXZ;
    }
    const m = Math.max(0.001, this.momentScale);
    this.group.scale.set(sx * m, sy * m, sx * m);
  }

  projectLabels(
    project: (world: Vector3, out: { x: number; y: number; visible: boolean }) => void,
  ): void {
    const attach = this.rig.bubbleOffset ?? [0, 0, 0];
    _head.copy(this.headWorld);
    _head.x += attach[0];
    _head.y += this.labelLift + attach[1];
    _head.z += attach[2];
    // above a mark that sits on a head taller than the head bone says (a sitting animal): the label
    // clears it
    if (this.props.anchored) _head.y = Math.max(_head.y, this.aim.y + MARK_LABEL_RISE);
    project(_head, this.labelPoint);
    _head.copy(this.headWorld);
    _head.x += attach[0];
    _head.y += HEAD_TOP_OFFSET + attach[1];
    _head.z += attach[2];
    project(_head, this.headPoint);
    this.projectThoughtAim(project);
    if (!this.group.visible || this.passBehind) {
      // Not on stage yet (or behind the wall of a doorway)
      this.labelPoint.x = this.labelPoint.y = -9999;
      this.headPoint.x = this.headPoint.y = -9999;
      this.headPoint.visible = false;
      this.thoughtPoint.x = this.thoughtPoint.y = -9999;
      this.thoughtPoint.visible = false;
    }
    for (const sub of this.subagents.values()) sub.placeLabel(project);
  }

  private trackHeadTop(dt: number): void {
    if (this.props.thoughtAmount <= 0.15 && this.props.markAmount <= 0.15) {
      this.aimReady = false;
      this.aimClock = 0;
      return;
    }
    this.aimClock -= dt;
    if (this.aimClock <= 0 || !this.aimReady) {
      this.aimClock = THOUGHT_AIM_EVERY;
      this.headProbe ??= new HeadTopProbe(this.rig.root, 0.13 * this.rig.height + 0.02);
      // Look near a point that follows the head
      const rig = this.rig;
      const anchored = rig.animal
        ? rig.carryPoint?.('mouth', _aimCentre) != null
        : this.headBoneWorld(_aimCentre);
      const search = anchored
        ? { center: _aimCentre, radius: (rig.animal ? 0.5 : 0.3) * rig.height }
        : undefined;
      if (this.headProbe.measure(this.headReading, search)) {
        if (!this.aimReady) {
          this.aim.copy(this.headReading.point);
          this.aimWidth = this.headReading.width;
          this.aimReady = true;
        }
      }
    }
    if (this.aimReady) {
      const k = Math.min(1, dt * 12);
      this.aim.lerp(this.headReading.point, k);
      this.aimWidth += (this.headReading.width - this.aimWidth) * k;
    }
  }

  private headBoneWorld(out: Vector3): boolean {
    const head = this.rig.getBone('head');
    if (!head) return false;
    head.getWorldPosition(out);
    return true;
  }

  /** Where the thought cloud aims on screen (see `thoughtPoint`) */
  private projectThoughtAim(
    project: (world: Vector3, out: { x: number; y: number; visible: boolean }) => void,
  ): void {
    const t = this.thoughtPoint;
    if (!this.aimReady) {
      // no reading yet (or no cloud wanted): the old spot, level with the head label's own anchor
      t.x = this.headPoint.x;
      t.y = this.headPoint.y;
      t.side = 0;
      t.visible = this.headPoint.visible;
      return;
    }
    project(this.aim, t);
    _aimAt.copy(this.aim).addScaledVector(SCREEN_UP, 0.1);
    project(_aimAt, _aimOut);
    const pxPerUnit = Math.abs(_aimOut.y - t.y) / 0.1; // pixels per world unit at this zoom
    t.y -= Math.max(THOUGHT_GAP_MIN_PX, THOUGHT_GAP * pxPerUnit);
    t.side = THOUGHT_SIDE_SHARE * this.aimWidth * pxPerUnit + THOUGHT_SIDE_PX;
    if (this.props.thoughtAmount > 0.4)
      this.labelPoint.y = Math.min(this.labelPoint.y, t.y - THOUGHT_STACK_PX);
  }

  get wantsThought(): boolean {
    return this.props.thoughtAmount > 0.4 && this.headPoint.visible;
  }

  /** Seconds the current visual state has lasted (the thought bubbles of a crowd queue up by age) */
  get stateAgeSeconds(): number {
    return this.visualAge;
  }

  placeThought(viewport: { w: number; h: number }, collapsed = false): void {
    const on = this.wantsThought;
    this.thought.setShown(on);
    if (!on) return;
    this.thought.setSide(this.thoughtPoint.side);
    this.thought.setCollapsed(collapsed);
    this.thought.placeAt(this.thoughtPoint, viewport);
  }

  get pickTargets(): Object3D[] {
    return [this.hitbox];
  }

  get activityNow(): ActivityId | null {
    return this.life.activity;
  }

  get lifeBusy(): boolean {
    return this.life.active;
  }

  get onTrip(): boolean {
    return this.life.tripping;
  }

  /** The phase of the running trip or activity ('out', 'do', 'back'), or null */
  get activityPhase(): string | null {
    return this.life.phase;
  }

  canStartActivity(kind: 'desk' | 'trip'): boolean {
    return mayStartActivity(kind, {
      visible: this.group.visible,
      reducedMotion: this.reducedMotion,
      enabled: this.livelyOn,
      task: this.taskOn,
      moving: this.moving,
      entering: this.entering || this.entranceDelay !== null || this.doorPass !== null,
      needsApproval: this.visual === 'needs_approval',
      sad: this.visual === 'error' || this.visual === 'blocked',
      busy:
        this.reaction.active ||
        this.life.active ||
        this.gagRef !== null ||
        this.gagHolds ||
        (this.cueState !== null && this.time < this.cueUntil) ||
        this.bumpT < BUMP_SECONDS,
      seated: this.seatedFlag,
      realPlaceIsDesk: this.place === 'desk' && placeFor(this.visual, this.activeTool) === 'desk',
    });
  }

  startActivity(spec: RunSpec): boolean {
    if (!this.canStartActivity(spec.kind)) return false;
    this.life.start(spec);
    this.lifeEndedInfo = null;
    if (spec.gaze) this.lifeGazeSide = this.lifeGazeSide === 1 ? -1 : 1;
    const face = ACTIVITY_FACE[spec.activity];
    if (face && !spec.gaze) this.rig.setFace?.(face);
    return true;
  }

  takeActivityEnd(): { activity: ActivityId; cut: boolean } | null {
    const e = this.lifeEndedInfo;
    this.lifeEndedInfo = null;
    return e;
  }

  endActivitySoon(): void {
    const activity = this.life.activity;
    this.life.endSoon();
    if (!this.life.active && activity) {
      this.lifeEndedInfo = { activity, cut: true };
      this.lifeClipEnded = true;
      this.lastFaceState = null;
    }
  }

  cancelActivity(): void {
    const trip = this.life.tripping;
    if (!this.life.active) return;
    if (trip) this.life.endSoon();
    else this.abortLife();
  }

  // The heading to face while standing at a place (a chat faces the other one); null = the place's
  // own.
  setActivityFace(yaw: number | null): void {
    this.lifeFaceYaw = yaw;
  }

  private abortLife(toSeat = false): void {
    const activity = this.life.activity;
    if (!this.life.cancel()) return;
    if (activity) this.lifeEndedInfo = { activity, cut: true };
    this.lifeStep = null;
    this.lifeClipEnded = true;
    this.lastFaceState = null;
    this.lifeFaceYaw = null;
    if (this.lifeCarrying) {
      this.lifeCarrying = false;
      this.carryTarget = 0;
    }
    // a trip's place must not outlive it
    if (this.hold.current !== 'desk') this.hold.reset('desk');
    if (toSeat) this.place = 'desk';
  }

  private onLifeEnded(activity: ActivityId, step: RunStep): void {
    this.lifeEndedInfo = { activity, cut: step.cut };
    this.lifeClipEnded = true;
    this.lastFaceState = null;
    this.lifeFaceYaw = null;
    if (this.lifeCarrying) {
      this.lifeCarrying = false;
      if (!this.taskOn) this.carryTarget = 0;
    }
    // the agent's own state sent it somewhere real (or a handoff took it): the trip's place is
    // forgotten at once
    if (step.released && this.hold.current !== 'desk') this.hold.reset('desk');
  }

  private lifeFileWanted(): boolean {
    const s = this.lifeStep;
    if (!s || s.phase !== 'do' || !this.life.activity) return false;
    const window = FILE_WINDOW[this.life.activity];
    return !!window && s.elapsed >= window[0] && s.elapsed < window[1];
  }

  private updateLifeProps(dt: number): void {
    const s = this.lifeStep;
    const notepad = s?.ref === 'proc:act.notepad';
    const phone = s?.ref === 'proc:act.phoneCheck';
    const file = this.lifeCarrying;
    if (!this.lifeProps) {
      if (!notepad && !file && !phone) return;
      this.lifeProps = new ActivityProps(
        this.ctx.desk.group,
        this.ctx.parent,
        () => this.config.color,
        this.ctx.warm,
      );
    }
    const window = this.life.activity ? FILE_WINDOW[this.life.activity] : undefined;
    // the cover swings open a moment after the file is in the hands and closes before it goes back
    const open =
      file && window && s
        ? s.elapsed > window[0] + 0.7 && s.elapsed < window[1] - 0.6
          ? 1
          : 0
        : 0;
    this.lifeProps.update(
      dt,
      { notepad, file, fileOpen: open, phone },
      (out) => this.carryAnchor(out),
      (out) => {
        const hand = this.rig.getBone('rightHand');
        if (!hand) return null;
        this.rig.root.updateWorldMatrix(true, true);
        return hand.getWorldPosition(out);
      },
      this.yaw,
      CHARACTER_SCALE,
    );
  }

  private gagRef: string | null = null;
  private gagFade = 0.28;
  private gagWasPlaying = false;
  private gagFaceTarget: ExpressionTarget | null = null;
  private gagFaceOn = false;
  private readonly gagOffsetV = new Vector3();
  private gagYawOffset = 0;
  private readonly gagWobble = { x: 0, z: 0 };
  private seatedFlag = false;

  // World-space offset on top of where the crowd put the character (hopping onto a chair or up onto
  // a desk).
  setGagOffset(x: number, y: number, z: number): void {
    this.gagOffsetV.set(x, y, z);
  }

  setGagYaw(radians: number): void {
    this.gagYawOffset = radians;
  }

  gagPlay(ref: string | null, fade = 0.28): void {
    this.gagRef = ref;
    this.gagFade = fade;
  }

  /** A face for the moment (null = the state's own face again) */
  setGagFace(target: ExpressionTarget | null): void {
    this.gagFaceTarget = target;
  }

  setMugWobble(x: number, z: number): void {
    this.gagWobble.x = x;
    this.gagWobble.z = z;
  }

  // Back to neutral: no offset, no spin, no held clip, no face, no wobble. Safe to call at any
  // time.
  clearGag(): void {
    this.gagOffsetV.set(0, 0, 0);
    this.gagYawOffset = 0;
    this.gagRef = null;
    this.gagFaceTarget = null;
    this.gagWobble.x = this.gagWobble.z = 0;
  }

  /** Where the character stands on the floor (and at what height) without any gag offset */
  gagBase(out: { x: number; y: number; z: number }): void {
    const p = this.group.position;
    out.x = p.x - this.gagOffsetV.x;
    out.y = p.y - this.gagOffsetV.y;
    out.z = p.z - this.gagOffsetV.z;
  }

  get gagClipTime(): number {
    return this.player.elapsed;
  }

  /** A gag is changing how this character looks or moves right now */
  get gagHolds(): boolean {
    return (
      this.gagRef !== null ||
      this.gagYawOffset !== 0 ||
      this.gagOffsetV.lengthSq() > 0 ||
      this.gagFaceTarget !== null
    );
  }

  get seatedNow(): boolean {
    return this.seatedFlag;
  }

  get visualNow(): VisualState {
    return this.visual;
  }

  // where the character is going or standing (its desk, the whiteboard, the globe, the coffee
  // bar...).
  get placeNow(): PlaceId {
    return this.place;
  }

  get isAnimal(): boolean {
    return !!this.rig.animal;
  }

  get rigHeight(): number {
    return this.rig.height;
  }

  get deskHandle(): DeskHandle {
    return this.ctx.desk;
  }

  boneOf(name: VRMHumanBoneName): Object3D | null {
    return this.rig.getBone(name);
  }

  private applyGags(pickRef: string, seated: boolean): void {
    this.seatedFlag = seated;
    if (this.gagRef) {
      this.player.play(this.gagRef, 0, this.gagFade);
      this.gagWasPlaying = true;
    } else if (this.gagWasPlaying) {
      this.gagWasPlaying = false;
      this.player.play(this.performer.currentRef ?? pickRef, 0, this.gagFade);
    }
    if (this.gagFaceTarget) {
      this.rig.setFace?.(this.gagFaceTarget);
      this.gagFaceOn = true;
    } else if (this.gagFaceOn) {
      this.gagFaceOn = false;
      this.lastFaceState = null; // the state's own face again next frame
    }
    if (this.gagYawOffset !== 0) {
      this.player.layers.gaze.weight = 0;
      this.rig.lookAt?.(null);
    }
  }

  // After the sip placed the mug: rock it about its base (the sipping mug is a child of the right
  // hand).
  private applyMugWobble(): void {
    const mug = this.sipMug?.mug;
    if (!mug || (this.gagWobble.x === 0 && this.gagWobble.z === 0)) return;
    _wobble.setFromEuler(_wobbleEuler.set(this.gagWobble.x, 0, this.gagWobble.z));
    mug.quaternion.multiply(_wobble);
  }

  dispose(): void {
    for (const sub of this.subagents.values()) sub.dispose();
    this.subagents.clear();
    for (const waiting of this.pendingHelpers.values()) window.clearTimeout(waiting.timer);
    this.pendingHelpers.clear();
    for (const rig of this.miniPool) rig.dispose();
    this.miniPool.length = 0;
    this.loadToken++; // a load still in flight must not touch a disposed actor
    this.env.crowd.remove(this.config.id);
    this.env.spots.release(this.config.id);
    this.animalProps?.dispose();
    this.quirkProps?.dispose();
    this.lapTablet?.dispose();
    this.lifeProps?.dispose();
    this.props.dispose();
    this.phone.dispose();
    this.selection.dispose();
    if (!this.retired) {
      // (a departure ghost gave its labels up when it retired)
      this.label.dispose();
      this.thought.dispose();
    }
    // the sip mug hangs on the right hand
    this.sipMug?.dispose();
    this.sipMug = null;
    this.rig.dispose();
    this.shadow.geometry.dispose();
    (this.shadow.material as MeshBasicMaterial).dispose();
    this.hitbox.geometry.dispose();
    (this.hitbox.material as MeshBasicMaterial).dispose();
    if (this.ring) {
      this.ring.geometry.dispose();
      (this.ring.material as MeshBasicMaterial).dispose();
    }
    this.group.removeFromParent();
  }
}
