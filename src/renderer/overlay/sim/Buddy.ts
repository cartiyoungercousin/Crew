import type { VisualState } from '@shared/agent';
import { Spring } from '../world/math';
import type { Rng } from '../world/rng';
import type { Surface } from '../world/world';
import type { AttachSlot, FxKind, GestureId, PoseId, PropKind } from './vocab';
import { GESTURES } from './vocab';

/** A behaviour is a generator: every `yield` is one simulation tick */
export type Script = Generator<void, void, void>;

export type Gait = 'stand' | 'walk' | 'run';

export interface Prop {
  id: number;
  kind: PropKind;
  /** Held by this buddy at this slot (the scene puts it on the mini's hand/head/lap), or null = free */
  owner: string | null;
  slot: AttachSlot | null;
  // World position (px, y down) when free; ignored while held.
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  scale: number;
  alpha: number;
  t: number;
  // Kind-specific animation parameters: net unfold, flag raise, plane flight, gear spin, hand
  // shape...
  a: number;
  b: number;
  /** which way a free prop faces: -1 mirrors it (the net against the left wall opens to the right) */
  flip: 1 | -1;
  color: string | null;
  // Falls under gravity and bounces off the floor.
  physics: boolean;
  ttl: number;
  dropped: boolean;
}

export interface Fx {
  kind: FxKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  // Seconds lived and total life.
  age: number;
  life: number;
  /** Size in px */
  size: number;
  rot: number;
  spin: number;
  gravity: number;
  color: string | null;
}

export interface GesturePlay {
  id: GestureId;
  t: number;
  rate: number;
  /** Bumps on every new gesture so the scene can tell "the same gesture again" from "still playing" */
  serial: number;
}

export interface Session {
  id: number;
  behavior: string;
  members: Buddy[];
  big: boolean;
  startedAt: number;
}

/** kinds of behaviour the scheduler tracks (limits and the "never in unison" rule use them) */
export type BehaviorKind = 'idle' | 'move' | 'social' | 'work' | 'reaction' | 'recover';

export interface HandoffJob {
  id: string;
  receiverId: string;
  color: string;
  title: string;
  toTray: boolean;
}

export interface BuddySpec {
  id: string;
  name: string;
  color: string;
  helperOf?: string;
  /** The agent's roster character (config.characterId): the VRM chibi mini is built from it */
  characterId?: string | null;
}

const SIDE_YAW = 1.15;
const REST_YAW = 0.5;
export { SIDE_YAW, REST_YAW };

export class Buddy {
  readonly id: string;
  name: string;
  color: string;
  readonly helperOf: string | null;
  /** Standing height in px */
  size: number;
  readonly rng: Rng;
  speedMul = 1;
  phaseOffset = 0;
  /** Depth lane 0 (front) .. 1 (back) */
  depth = 0;
  /** Spawn order, for stable ordering */
  index = 0;

  x = 0;
  y = 0;
  vx = 0;
  vy = 0;
  surface: Surface = 'floor';
  dir: 1 | -1 = 1;
  /** Yaw (rad): 0 faces the camera, +PI/2 screen right. `yawTarget` is where it is turning to. */
  yaw = REST_YAW;
  yawTarget = REST_YAW;
  speed = 0;
  gait: Gait = 'stand';
  readonly lean = new Spring(0, 11, 0.62);
  readonly squash = new Spring(0, 24, 0.38);
  // Held or tumbling: rotation (rad) about the pivot (the collar while held, the middle when
  // tossed)
  tilt = 0;
  tiltVel = 0;
  swing = 0;
  swingVel = 0;
  held = false;
  bounces = 0;
  wallHits = 0;
  scale = 1;
  alpha = 1;
  pop = 1;

  pose: PoseId = 'stand';
  poseT = 0;
  poseAmount = 0;
  upper: PoseId | null = null;
  gesture: GesturePlay | null = null;
  gestureSerial = 0;
  rate = 1;
  look: { x: number; y: number } | null = null;

  visual: VisualState = 'idle';
  label = '';
  characterId: string | null = null;
  needsApproval = false;
  ringing = false;
  /** when the current waiting (approval) began, ms epoch, or null */
  waitingSince: number | null = null;
  visualSince = 0;
  /** Set by the sim when the state changed and the work script must be restarted */
  stateDirty = false;

  script: Script | null = null;
  behavior: string | null = null;
  behaviorKind: BehaviorKind | null = null;
  behaviorSince = 0;
  phase = 0;
  /** Cycles per second of the main loop of the current behaviour (0 = no loop) */
  phaseRate = 0;
  session: Session | null = null;
  // This mini may pick a new idle behaviour after this sim time.
  nextPickAt = 0;
  // Recently played ids (most recent first), so the same behaviour never repeats back to back.
  recent: string[] = [];
  readonly owned = new Set<Prop>();
  // Extra tempo from the anti-unison governor (1 = none), eases back to 1.
  nudge = 1;
  /** Behaviours that must not be interrupted by the cursor (landing, being carried...) */
  protectedUntil = 0;
  minX = 0;
  maxX = 0;
  workX: number | null = null;
  // Queued handoffs this mini has to carry (visual only), oldest first.
  handoffs: HandoffJob[] = [];
  retiring = false;
  // When this mini last got curious about the cursor (sim time), so it happens at most once per 10
  // min
  lastCuriousAt = -Infinity;
  /** Sim time of the last make-way (a short cooldown stops it thrashing) */
  makeWayAt = -Infinity;
  vanishing = false;
  /** The reduced-motion setting this mini last settled for */
  reducedApplied = false;
  // The user's chat bubble is open on this mini: it stays put and does not react to the cursor.
  bubbleOpen = false;
  targetX: number | null = null;
  bigBehavior = false;
  // the simulation integrates gravity for this mini while it is in the air (tosses); false = a
  // script moves it
  ballistic = false;
  /** The last floor impact of a toss, for the script that is waiting for it */
  lastImpact: { speed: number; at: number; landed: boolean } | null = null;
  // Previous-step values the post-step uses to measure speed and acceleration.
  prevX = 0;
  prevY = 0;
  prevSpeed = 0;

  constructor(spec: BuddySpec, size: number, rng: Rng) {
    this.id = spec.id;
    this.name = spec.name;
    this.color = spec.color;
    this.helperOf = spec.helperOf ?? null;
    this.characterId = spec.characterId ?? null;
    this.size = size;
    this.rng = rng;
  }

  get helper(): boolean {
    return this.helperOf !== null;
  }

  get attention(): boolean {
    return this.needsApproval || this.ringing;
  }

  get centerY(): number {
    return this.y - this.size * 0.5;
  }

  // Start (or change) the sustained pose.
  setPose(id: PoseId, options: { amount?: number; t0?: number } = {}): void {
    if (id !== this.pose) {
      this.pose = id;
      this.poseT = options.t0 ?? this.rng() * 4;
    }
    if (options.amount !== undefined) this.poseAmount = options.amount;
  }

  setUpper(id: PoseId | null): void {
    this.upper = id;
  }

  play(id: GestureId, rate = 1): number {
    const r = rate * this.rate;
    this.gesture = { id, t: 0, rate: r, serial: ++this.gestureSerial };
    return GESTURES[id].dur / r;
  }

  // Turn to face a direction (-1 / +1) at the given yaw (default the 3/4 side view).
  face(dir: 1 | -1, yawMagnitude = SIDE_YAW): void {
    this.dir = dir;
    this.yawTarget = dir * yawMagnitude;
  }

  faceCamera(): void {
    this.yawTarget = 0;
  }

  /** Back to the plain standing pose (no props held, no upper pose, no look target) */
  resetPose(): void {
    this.pose = 'stand';
    this.poseAmount = 0;
    this.upper = null;
    this.look = null;
    this.gait = 'stand';
    this.yawTarget = this.dir * REST_YAW;
  }
}
