import {
  Group,
  Quaternion,
  Sprite,
  SpriteMaterial,
  Vector3,
  type CanvasTexture,
  type Material,
  type Mesh,
  type Object3D,
} from 'three';
import type { AgentConfig, PendingApproval, VisualState } from '@shared/agent';
import type { CharacterDef } from '@shared/character';
import { animStateFor } from '@shared/character';
import { faceFor, type ExpressionTarget } from '../../office/character/expressions';
import { PlaceholderRig } from '../../office/character/PlaceholderRig';
import { AnimationPlayer } from '../../office/character/animationPlayer';
import type { CharacterAnimator } from '../../office/character/animator';
import type { Clip } from '../../office/character/clips';
import type { CharacterRig } from '../../office/character/CharacterRig';
import { measureRig, type RigMetrics } from '../../office/character/rigMetrics';
import type { RigClips } from '../../office/character/clipLibrary';
import { reachWith, type ArmChain } from '../../office/character/reachIk';
import { gazeAngles } from '../../office/character/gaze';
import { STANDARD_CHARACTER_HEIGHT } from '../../office/character/scale';
import { characterRegistry } from '../../office/character/registry';
import { StatusLabel, type LabelTone } from '../../office/scene/StatusLabel';
import { makeMarkTexture } from '../../office/scene/textures';
import {
  blendOutWeight,
  blendPlacement,
  elbowPole,
  handFrameFromKnuckles,
  placement,
  turnBetween,
  type BodyFrame,
  type Placement,
  type Side,
} from '../../shared/anim/grip';
import { HouseApprovalBubble, type HouseBubbleActions } from '../labels/HouseApprovalBubble';
import { PROP_BUILDERS, type Prop, type PropKind } from './props';

export const HOUSE_HEIGHT = 1.62;
export const HOUSE_SCALE = HOUSE_HEIGHT / STANDARD_CHARACTER_HEIGHT;
const WALK_PHASE_PER_UNIT = 8;
const RUN_PHASE_PER_UNIT = 6;

export type Stance = 'stand' | 'sit' | 'lie';

/** How a hand should sit at its target */
export interface HandFrame {
  finger: Vector3;
  back: Vector3;
}

export interface HandTargets {
  left?: Vector3;
  right?: Vector3;
  leftFrame?: HandFrame;
  rightFrame?: HandFrame;
  pole?: Vector3;
  weight: number;
}

interface LocalHand {
  wrist: Vector3;
  finger: Vector3 | null;
  back: Vector3 | null;
}

interface FadingReach {
  left: LocalHand | null;
  right: LocalHand | null;
  total: number;
  remaining: number;
}

// A prop that has left the hands and is on its way to where it belongs (the table, the rack, the
// ground).
interface Detached {
  kind: PropKind;
  prop: Prop;
  from: Placement;
  to: Placement;
  age: number;
  seconds: number;
  after: (() => void) | undefined;
}

/** What the legacy clip ids the director plays mean to an animal */
const ANIMAL_REFS: Readonly<Record<string, string>> = {
  idle: 'clip:Idle',
  walk: 'clip:Walk',
  run: 'clip:Run',
  needs_approval: 'proc:animal.approvalStand',
  thinking: 'proc:animal.think',
  reading: 'proc:animal.read',
  editing: 'proc:animal.type',
  'proc:wave': 'proc:animal.waveStand',
};

const _head = new Vector3();
const _pole = new Vector3();
const _frame: BodyFrame = { forward: new Vector3(), left: new Vector3(), up: new Vector3() };
const _mark = new Vector3();
const _p0 = new Vector3();
const _p1 = new Vector3();
const _p2 = new Vector3();
const _p3 = new Vector3();
const _qa = new Quaternion();
const _qb = new Quaternion();
const _qc = new Quaternion();

export class HouseActor {
  readonly group = new Group();
  readonly body = new Group();
  readonly label: StatusLabel;
  readonly bubble: HouseApprovalBubble;
  readonly headWorld = new Vector3();
  readonly labelPoint = { x: 0, y: 0, visible: true };

  level = 0;
  /** Lot coordinates of the placement (y absolute) */
  readonly pos = new Vector3();
  yaw = 0;
  stance: Stance = 'stand';
  stride = 0;
  moving = false;
  running = false;

  rig: CharacterRig;
  // The body's animator: the Pose player for people, the animal animator for the cat and the pug.
  player: CharacterAnimator;
  rigClips: RigClips | null = null;
  metrics: RigMetrics;
  def: CharacterDef | null = null;
  characterId: string | null = null;

  private readonly markTexture: CanvasTexture;
  private readonly mark: Sprite;
  private readonly props = new Map<PropKind, Prop>();
  private readonly detached: Detached[] = [];
  private armChains: { left: ArmChain | null; right: ArmChain | null } | null = null;
  private legChains: { left: ArmChain | null; right: ArmChain | null } | null = null;
  // The "!" and the label never sink below this height (metres, absolute): the roof of the car it
  // sits in.
  markFloor = -Infinity;
  private lastReach: { left: LocalHand | null; right: LocalHand | null } = {
    left: null,
    right: null,
  };
  private handFade: FadingReach | null = null;
  private loadToken = 0;
  private time = 0;
  private slot: 'A' | 'B' = 'A';
  private clipFns: Record<'A' | 'B', Clip | null> = { A: null, B: null };
  private currentRef: string | null = null;
  private lastPlayId: string | null = null;
  private alert = false;
  get alerting(): boolean {
    return this.alert;
  }
  private readonly holding = new Map<
    PropKind,
    {
      hand: 'left' | 'right';
      local?: { x: number; y: number; z: number; rx?: number; ry?: number; rz?: number };
    }
  >();
  private stanceSurface = 0;
  private lastFace: string | null = null;
  private faceOverride: ExpressionTarget | null = null;
  private visual: VisualState = 'idle';
  private lift = 0;
  private lieOffset = new Vector3();
  private blinkClosed = false;
  /** Where the head is turned (world metres), or null; and how far (0..1) */
  private lookTarget: Vector3 | null = null;
  private lookWeight = 0;
  private focusTarget: Vector3 | null = null;
  private focusWeight = 0;
  private sinceNod = 99;
  private restore: { ref: string; left: number } | null = null;
  onReady: (() => void) | null = null;
  ready = false;

  constructor(
    readonly id: string,
    private config: AgentConfig,
    parent: Object3D,
    labelLayer: HTMLElement,
    actions: HouseBubbleActions,
  ) {
    this.group.name = `HouseActor:${config.name}`;
    this.group.scale.setScalar(HOUSE_SCALE);
    this.group.add(this.body);
    parent.add(this.group);
    this.rig = new PlaceholderRig({ accent: config.color, size: 1 });
    this.body.add(this.rig.root);
    this.keepOutOfAo(this.rig.root);
    const player = new AnimationPlayer(this.rig);
    this.player = player;
    this.metrics = measureRig(this.rig);
    this.player.params.sitDrop = this.metrics.sitDrop;
    this.registerSlots(player);
    this.group.visible = false;

    this.label = new StatusLabel(labelLayer, config.color);
    this.label.setName(config.name);
    this.bubble = new HouseApprovalBubble(labelLayer, config.color, actions);

    this.markTexture = makeMarkTexture('#F5A623', '#4A3B32', 'diamond', '!');
    this.mark = new Sprite(
      new SpriteMaterial({ map: this.markTexture, transparent: true, depthTest: false }),
    );
    this.mark.visible = false;
    this.mark.renderOrder = 20;
    parent.add(this.mark);
    this.player.play('idle');
  }

  get name(): string {
    return this.config.name;
  }

  get accent(): string {
    return this.config.color;
  }

  get isAnimal(): boolean {
    return this.rig.animal === true;
  }

  setConfig(config: AgentConfig): void {
    this.config = config;
    this.label.setName(config.name);
    this.label.setAccent(config.color);
    this.bubble.setAccent(config.color);
    if (config.characterId !== undefined && config.characterId !== this.characterId) {
      void this.setCharacter(config.characterId ?? null);
    }
  }

  async setCharacter(id: string | null): Promise<void> {
    if (id === this.characterId && this.ready) return;
    this.characterId = id;
    const token = ++this.loadToken;
    if (!id) {
      this.markReady();
      return;
    }
    try {
      await characterRegistry.load();
      const loaded = await characterRegistry.loadRig(id);
      if (token !== this.loadToken) {
        loaded?.rig.dispose();
        return;
      }
      if (loaded) this.setRig(loaded.rig, characterRegistry.get(id)?.def ?? null);
    } catch (error) {
      console.warn(`Crew House: could not load character "${id}"`, error);
    }
    if (token === this.loadToken) this.markReady();
  }

  private markReady(): void {
    this.ready = true;
    this.onReady?.();
  }

  private setRig(rig: CharacterRig, def: CharacterDef | null): void {
    const old = this.rig;
    this.body.remove(old.root);
    old.dispose();
    this.rig = rig;
    this.def = def;
    this.body.add(rig.root);
    this.keepOutOfAo(rig.root);
    const animator = rig.createAnimator?.() ?? null;
    if (animator) {
      this.player = animator;
      this.rigClips = null;
    } else {
      const player = new AnimationPlayer(rig);
      this.player = player;
      this.rigClips = def ? characterRegistry.clips.forRig(rig) : null;
      const clips = this.rigClips;
      player.setClipResolver(clips ? (name) => clips.clip(name) : null);
      this.registerSlots(player);
    }
    this.metrics = measureRig(rig);
    this.player.params.sitDrop = this.metrics.sitDrop;
    this.fadeMaterials = null;
    this.armChains = null;
    this.legChains = null;
    this.lastReach = { left: null, right: null };
    this.handFade = null;
    this.lastFace = null;
    rig.lookAt?.(null);
    // The new player starts from the T-pose: play what the old one was playing (a run's pose, a
    // walk, an idle)
    const idle = animator ? 'clip:Idle' : 'idle';
    const again = this.lastPlayId && this.canPlay(this.lastPlayId) ? this.lastPlayId : idle;
    this.player.play(again, 0, 0);
    this.setStance(this.stance, this.stanceSurface);
    // Whatever was in the hands moves over to the new skeleton.
    for (const [kind, h] of [...this.holding]) this.hold(kind, h.hand, h.local);
  }

  private canPlay(id: string): boolean {
    if (this.player instanceof AnimationPlayer) return this.player.hasClip(id);
    return (this.rig.describeRef?.(id) ?? null) !== null;
  }

  private keepOutOfAo(root: Object3D): void {
    root.traverse((o) => {
      o.userData.noAO = true;
    });
  }

  private registerSlots(player: AnimationPlayer): void {
    for (const s of ['A', 'B'] as const) {
      player.registerClip(`house.${s}`, (pose, t, p) => this.clipFns[s]?.(pose, t, p));
    }
  }

  private animalRef(ref: string): string {
    const mapped = ANIMAL_REFS[ref] ?? ref;
    const sitting = this.stance === 'sit';
    // A seated animal has no Idle clip to play: it just sits.
    if (sitting && mapped === 'clip:Idle') return 'proc:animal.sit';
    if (this.canPlay(mapped)) return mapped;
    if (mapped === 'clip:Run' && this.canPlay('clip:Walk')) return 'clip:Walk';
    return sitting ? 'proc:animal.sit' : 'clip:Idle';
  }

  // Play one of the player's clips (a legacy id, `clip:<UAL name>` or `proc:`), cross-fading.
  playRef(ref: string, fade = 0.25): void {
    if (ref === this.currentRef) return;
    const wanted = this.isAnimal
      ? this.animalRef(ref)
      : this.player instanceof AnimationPlayer && this.player.hasClip(ref)
        ? ref
        : 'idle';
    this.currentRef = ref;
    this.lastPlayId = wanted;
    this.player.play(wanted, 0, fade);
  }

  playCustom(fn: Clip, fade = 0.3, animalRef?: string): void {
    if (this.isAnimal || !(this.player instanceof AnimationPlayer)) {
      const ref = animalRef ?? (this.stance === 'sit' ? 'proc:animal.sit' : 'clip:Idle');
      this.currentRef = `animal:${ref}`;
      this.lastPlayId = ref;
      this.player.play(ref, 0, fade);
      return;
    }
    this.slot = this.slot === 'A' ? 'B' : 'A';
    this.clipFns[this.slot] = fn;
    this.currentRef = `house.${this.slot}`;
    this.lastPlayId = `clip:house.${this.slot}`;
    this.player.play(`clip:house.${this.slot}`, 0, fade);
  }

  lieRef(sleeping = false): string | undefined {
    if (!this.isAnimal) return undefined;
    if (this.def?.id === 'cat') return sleeping ? 'proc:sig.cat.loaf' : 'proc:animal.sit';
    return 'proc:animal.slumpRoll';
  }

  /** Turn the head toward a world point (the user walking up to this agent), or let go (null) */
  lookAtPoint(target: Vector3 | null, weight = 0.9): void {
    if (target) {
      this.lookTarget ??= new Vector3();
      this.lookTarget.copy(target);
      this.lookWeight = weight;
    } else {
      this.lookTarget = null;
    }
  }

  /** What the character is busy with (the TV, the ball, the cue ball) */
  setFocus(target: Vector3 | null, weight = 0.85): void {
    if (target) {
      this.focusTarget ??= new Vector3();
      this.focusTarget.copy(target);
      this.focusWeight = weight;
    } else {
      this.focusTarget = null;
    }
  }

  get playing(): string | null {
    return this.currentRef;
  }

  get looking(): boolean {
    return this.lookTarget !== null;
  }

  nod(): void {
    this.sinceNod = 0;
  }

  playOnce(ref: string, seconds: number): void {
    const back = this.currentRef ?? 'idle';
    this.playRef(ref, 0.2);
    this.restore = { ref: back, left: seconds };
  }

  // Turn the body toward a heading (radians, the actor's own yaw frame), by at most `maxStep` this
  // frame.
  turnToward(yaw: number, maxStep: number): void {
    let d = (yaw - this.yaw) % (Math.PI * 2);
    if (d > Math.PI) d -= Math.PI * 2;
    if (d < -Math.PI) d += Math.PI * 2;
    this.yaw = Math.abs(d) <= maxStep ? yaw : this.yaw + Math.sign(d) * maxStep;
    this.group.rotation.y = this.yaw;
  }

  // Is the animation library baked for this rig and does it have the clip?
  hasLibraryClip(name: string): boolean {
    return characterRegistry.clips.has(name) && this.rigClips !== null;
  }

  place(x: number, y: number, z: number, yaw: number): void {
    this.pos.set(x, y, z);
    this.yaw = yaw;
    this.group.position.set(x, y, z);
    this.group.rotation.y = yaw;
  }

  // Sit, stand or lie: the lift is where the seat surface (or the mattress) is above the
  // placement's floor.
  setStance(stance: Stance, surfaceHeight = 0): void {
    this.stance = stance;
    this.stanceSurface = surfaceHeight;
    const p = this.player.params;
    p.seated = stance === 'sit';
    this.player.layers.seat.weight = stance === 'sit' ? 1 : 0;
    this.rig.setSeated?.(stance === 'sit');
    this.rig.setLegCollision?.(stance !== 'sit');
    // A seated character is lifted so its seat sits on the chair; a lying one rests on the
    // mattress.
    this.lift =
      stance === 'sit'
        ? this.isAnimal
          ? surfaceHeight
          : surfaceHeight - this.metrics.seatY * HOUSE_SCALE
        : 0;
    if (stance === 'lie' && this.isAnimal) {
      // An animal curls up on the surface instead of lying on its back: no body rotation, resting
      // on the mattress.
      this.body.rotation.x = 0;
      this.lieOffset.set(0, surfaceHeight / HOUSE_SCALE, 0);
    } else if (stance === 'lie') {
      this.body.rotation.x = -Math.PI / 2;
      // The body is centred on the anchor (its feet at the origin before turning), and the back
      // rests on the surface
      this.lieOffset.set(0, surfaceHeight / HOUSE_SCALE + 0.13, 0.8);
    } else {
      this.body.rotation.x = 0;
      this.lieOffset.set(0, 0, 0);
    }
    this.body.position.set(
      this.lieOffset.x,
      this.lift / HOUSE_SCALE + this.lieOffset.y,
      this.lieOffset.z,
    );
  }

  /** Move the whole body (swimmers float below the surface): metres in the actor's frame */
  setBodyOffset(y: number, z = 0): void {
    this.body.position.set(
      0,
      this.lift / HOUSE_SCALE + this.lieOffset.y + y / HOUSE_SCALE,
      this.lieOffset.z + z / HOUSE_SCALE,
    );
  }

  /** tilt the body forward (positive pitches the head down, about the feet) for swimming and lying */
  setBodyPitch(radians: number): void {
    this.body.rotation.x = radians;
  }

  setVisual(visual: VisualState, text: string): void {
    this.visual = visual;
    this.label.setText(text);
    this.label.setVisual(visual);
    const tone: LabelTone =
      visual === 'needs_approval' ? 'approval' : visual === 'error' ? 'error' : 'normal';
    this.label.setTone(tone);
  }

  setApprovals(approvals: readonly PendingApproval[]): void {
    this.bubble.setApproval(approvals);
    this.label.setWaitSince(approvals[0]?.ts ?? null);
  }

  setMarkOccluded(occluded: boolean): void {
    if (this.mark.material.depthTest === occluded) return;
    this.mark.material.depthTest = occluded;
    this.mark.material.needsUpdate = true;
  }

  setAlert(on: boolean): void {
    this.alert = on;
    this.mark.visible = on && this.group.visible;
  }

  /** A held or set-out prop of this kind (created once, reused) */
  prop(kind: PropKind): Prop {
    const flying = this.detached.findIndex((d) => d.kind === kind);
    if (flying >= 0) this.finishDetached(flying);
    let p = this.props.get(kind);
    if (!p) {
      p = PROP_BUILDERS[kind]();
      this.props.set(kind, p);
    }
    return p;
  }

  hold(
    kind: PropKind,
    hand: 'left' | 'right' | null,
    local?: { x: number; y: number; z: number; rx?: number; ry?: number; rz?: number },
  ): void {
    const p = this.prop(kind);
    if (hand === null) {
      this.holding.delete(kind);
      p.group.removeFromParent();
      return;
    }
    this.holding.set(kind, { hand, local });
    const bone = this.rig.getBone(`${hand}Hand`);
    if (!bone) return;
    bone.add(p.group);
    const k = 1 / Math.max(1e-3, this.rig.scale);
    p.group.scale.setScalar(k);
    const l = local ?? { x: 0, y: 0, z: 0 };
    p.group.position.set(l.x * k, l.y * k, l.z * k);
    p.group.rotation.set(l.rx ?? 0, l.ry ?? 0, l.rz ?? 0);
  }

  dropProps(): void {
    this.holding.clear();
    for (const [kind, p] of this.props)
      if (!this.detached.some((d) => d.kind === kind)) p.group.removeFromParent();
  }

  putDown(kind: PropKind, to: Placement, seconds = 0.35, after?: () => void): void {
    const prop = this.props.get(kind);
    if (!prop || !prop.group.parent) {
      after?.();
      return;
    }
    const from = placement();
    from.position.copy(prop.group.position);
    from.quaternion.copy(prop.group.quaternion);
    const target = placement();
    target.position.copy(to.position);
    target.quaternion.copy(to.quaternion);
    this.detached.push({ kind, prop, from, to: target, age: 0, seconds, after });
  }

  private finishDetached(index: number): void {
    const d = this.detached[index];
    if (!d) return;
    this.detached.splice(index, 1);
    d.prop.group.removeFromParent();
    d.after?.();
  }

  private updateDetached(dt: number): void {
    for (let i = this.detached.length - 1; i >= 0; i--) {
      const d = this.detached[i] as Detached;
      d.age += dt;
      const k = Math.min(1, d.age / d.seconds);
      const e = k * k * (3 - 2 * k);
      const now = blendPlacement(d.from, d.to, e, placement());
      // A small lift on the way, so the prop is set down rather than slid
      now.position.y += Math.sin(k * Math.PI) * 0.06;
      d.prop.group.position.copy(now.position);
      d.prop.group.quaternion.copy(now.quaternion);
      if (k >= 1) this.finishDetached(i);
    }
  }

  private chains(): { left: ArmChain | null; right: ArmChain | null } {
    if (!this.armChains) {
      const chain = (side: 'left' | 'right'): ArmChain | null => {
        const upper = this.rig.getBone(`${side}UpperArm`);
        const lower = this.rig.getBone(`${side}LowerArm`);
        const hand = this.rig.getBone(`${side}Hand`);
        return upper && lower && hand ? { upper, lower, hand } : null;
      };
      this.armChains = { left: chain('left'), right: chain('right') };
    }
    return this.armChains;
  }

  /** Shoulder to wrist, stretched out (metres) */
  armLength(side: Side): number {
    const c = this.chains()[side];
    if (!c) return 0;
    c.upper.getWorldPosition(_p0);
    c.lower.getWorldPosition(_p1);
    c.hand.getWorldPosition(_p2);
    return _p0.distanceTo(_p1) + _p1.distanceTo(_p2);
  }

  // Put the ankles on world-space targets, the knees toward `pole` (a rider's feet on the pedals).
  plantFeet(left: Vector3, right: Vector3, pole: Vector3, weight: number): void {
    if (!this.legChains) {
      const chain = (side: Side): ArmChain | null => {
        const upper = this.rig.getBone(`${side}UpperLeg`);
        const lower = this.rig.getBone(`${side}LowerLeg`);
        const hand = this.rig.getBone(`${side}Foot`);
        return upper && lower && hand ? { upper, lower, hand } : null;
      };
      this.legChains = { left: chain('left'), right: chain('right') };
    }
    this.group.updateMatrixWorld(true);
    if (this.legChains.left) reachWith(this.legChains.left, left, pole, weight);
    if (this.legChains.right) reachWith(this.legChains.right, right, pole, weight);
  }

  bodyFrame(out: BodyFrame = _frame): BodyFrame {
    this.group.updateMatrixWorld(true);
    out.forward.set(0, 0, 1).transformDirection(this.group.matrixWorld);
    out.left.set(1, 0, 0).transformDirection(this.group.matrixWorld);
    out.up.set(0, 1, 0).transformDirection(this.group.matrixWorld);
    return out;
  }

  bonePosition(name: Parameters<CharacterRig['getBone']>[0], out: Vector3): Vector3 | null {
    const bone = this.rig.getBone(name);
    return bone ? bone.getWorldPosition(out) : null;
  }

  armJoint(side: Side, joint: 'upper' | 'lower' | 'hand', out: Vector3): Vector3 | null {
    const part = joint === 'upper' ? 'UpperArm' : joint === 'lower' ? 'LowerArm' : 'Hand';
    return this.bonePosition(`${side}${part}`, out);
  }

  reach(targets: HandTargets): void {
    if (targets.weight < 0.01 || !this.rig.boneRoot) return;
    const c = this.chains();
    const frame = this.bodyFrame();
    this.handFade = null; // a reach in progress replaces a fading one
    for (const side of ['left', 'right'] as const) {
      const target = targets[side];
      const chain = c[side];
      if (!target || !chain) continue;
      const pole = targets.pole ?? elbowPole(side, frame, _pole);
      reachWith(chain, target, pole, targets.weight);
      const wanted = side === 'left' ? targets.leftFrame : targets.rightFrame;
      if (wanted) this.turnHand(side, wanted, targets.weight);
    }
    this.rememberReach(targets);
  }

  // Turn a hand so its fingers and the back of it face the wanted way (measured from the finger
  // bones
  private turnHand(side: Side, wanted: HandFrame, weight: number): void {
    const hand = this.rig.getBone(`${side}Hand`);
    const middle = this.rig.getBone(`${side}MiddleProximal`);
    const index = this.rig.getBone(`${side}IndexProximal`);
    const little = this.rig.getBone(`${side}LittleProximal`);
    if (!hand || !middle || !index || !little) return;
    hand.updateWorldMatrix(true, true);
    const cur = handFrameFromKnuckles(
      side,
      hand.getWorldPosition(_p0),
      middle.getWorldPosition(_p1),
      index.getWorldPosition(_p2),
      little.getWorldPosition(_p3),
    );
    const turn = turnBetween(cur.finger, cur.back, wanted.finger, wanted.back, _qa);
    _qb.identity().slerp(turn, Math.min(1, weight));
    hand.getWorldQuaternion(_qc).premultiply(_qb);
    if (hand.parent) hand.parent.getWorldQuaternion(_qa);
    else _qa.identity();
    hand.quaternion.copy(_qa.invert().multiply(_qc));
    hand.updateMatrixWorld(true);
  }

  private rememberReach(targets: HandTargets): void {
    const inv = this.group.matrixWorld.clone().invert();
    const keep = (wrist: Vector3 | undefined, f: HandFrame | undefined): LocalHand | null =>
      wrist
        ? {
            wrist: wrist.clone().applyMatrix4(inv),
            finger: f ? f.finger.clone().transformDirection(inv) : null,
            back: f ? f.back.clone().transformDirection(inv) : null,
          }
        : null;
    this.lastReach = {
      left: keep(targets.left, targets.leftFrame),
      right: keep(targets.right, targets.rightFrame),
    };
  }

  releaseHands(seconds = 0.3): void {
    const { left, right } = this.lastReach;
    if (!left && !right) return;
    this.handFade = { left, right, total: seconds, remaining: seconds };
    this.lastReach = { left: null, right: null };
  }

  afterPose(dt: number): void {
    const fade = this.handFade;
    if (!fade) return;
    fade.remaining -= dt;
    if (fade.remaining <= 0) {
      this.handFade = null;
      return;
    }
    const weight = blendOutWeight(fade.remaining, fade.total);
    this.group.updateMatrixWorld(true);
    const m = this.group.matrixWorld;
    const toWorld = (
      h: LocalHand | null,
    ): { wrist: Vector3 | undefined; frame: HandFrame | undefined } =>
      h
        ? {
            wrist: h.wrist.clone().applyMatrix4(m),
            frame:
              h.finger && h.back
                ? {
                    finger: h.finger.clone().transformDirection(m),
                    back: h.back.clone().transformDirection(m),
                  }
                : undefined,
          }
        : { wrist: undefined, frame: undefined };
    const l = toWorld(fade.left);
    const r = toWorld(fade.right);
    this.reach({ left: l.wrist, right: r.wrist, leftFrame: l.frame, rightFrame: r.frame, weight });
    this.handFade = fade; // reach() clears a fade: this one is ours
    this.lastReach = { left: null, right: null };
  }

  walked(distance: number, running: boolean): void {
    this.stride += distance;
    this.moving = distance > 1e-4;
    this.running = running;
  }

  setMood(face: ExpressionTarget | null): void {
    this.faceOverride = face;
    this.lastFace = null;
  }

  setEyesClosed(closed: boolean): void {
    this.blinkClosed = closed;
  }

  update(dt: number): void {
    this.time += dt;
    const unitsPerMetre = 1 / HOUSE_SCALE;
    const phasePerUnit = this.running ? RUN_PHASE_PER_UNIT : WALK_PHASE_PER_UNIT;
    this.player.params.walkPhase = this.stride * unitsPerMetre * phasePerUnit;
    const state = animStateFor(this.visual === 'idle' ? 'idle' : this.visual);
    const faceKey = `${state}`;
    if (faceKey !== this.lastFace) {
      this.lastFace = faceKey;
      this.rig.setFace?.(
        this.faceOverride ?? (this.stance === 'lie' ? { relaxed: 0.9 } : faceFor(state)),
      );
    }
    this.updateGaze(dt);
    this.player.update(dt);
    if (this.blinkClosed) this.rig.setBlink(1);
    if (this.detached.length > 0) this.updateDetached(dt);
  }

  private updateGaze(dt: number): void {
    const layers = this.player.layers;
    const head = this.rig.getBone('head');
    // Someone looked at (the user coming near) comes before what the character is busy with.
    const target = this.lookTarget ?? this.focusTarget;
    const weight = this.lookTarget ? this.lookWeight : this.focusWeight;
    if (target && head && this.rig.lookAt) {
      head.getWorldPosition(_head);
      const parentYaw = this.group.parent?.rotation.y ?? 0;
      const g = gazeAngles(
        _head.x,
        _head.y,
        _head.z,
        target.x,
        target.y,
        target.z,
        this.yaw + parentYaw,
      );
      layers.gaze.yaw = g.yaw;
      layers.gaze.pitch = g.pitch * 0.8;
      layers.gaze.weight = weight;
      this.rig.lookAt(target);
    } else {
      layers.gaze.weight = 0;
      this.rig.lookAt?.(null);
    }
    this.sinceNod += dt;
    const k = this.sinceNod / 0.9;
    layers.nod = k < 1 ? Math.max(0, Math.sin(k * Math.PI * 3)) : 0;
    if (this.restore) {
      this.restore.left -= dt;
      if (this.restore.left <= 0) {
        const back = this.restore.ref;
        this.restore = null;
        if (this.currentRef === 'proc:wave') this.playRef(back, 0.3);
      }
    }
  }

  finish(dt: number): void {
    this.rig.update(dt);
    const head = this.rig.getBone('head');
    if (head) head.getWorldPosition(_head);
    else _head.set(this.pos.x, this.pos.y + HOUSE_HEIGHT, this.pos.z);
    _head.y = Math.max(_head.y, this.markFloor);
    this.headWorld.copy(_head);
    if (this.mark.visible) {
      // The mark lives under the house group (lot coordinates); the head is in world space
      _mark.set(_head.x, _head.y + 0.36 + Math.abs(Math.sin(this.time * 5)) * 0.05, _head.z);
      this.mark.parent?.worldToLocal(_mark);
      this.mark.position.copy(_mark);
      const pop = 1 + 0.08 * Math.sin(this.time * 7);
      this.mark.scale.set(0.34 * pop, 0.34 * pop, 1);
    }
  }

  private fade = 1;
  private fadeMaterials: { m: Material; transparent: boolean; opacity: number }[] | null = null;

  get fadeAmount(): number {
    return this.fade;
  }

  /** Fade the whole body (every material of the model and what it holds) to `amount` (0..1) */
  setFade(amount: number): void {
    const k = Math.min(1, Math.max(0, amount));
    if (k === this.fade && (k >= 1 || this.fadeMaterials)) return;
    this.fade = k;
    if (k >= 1) {
      for (const f of this.fadeMaterials ?? []) {
        f.m.transparent = f.transparent;
        f.m.opacity = f.opacity;
        f.m.needsUpdate = true;
      }
      this.fadeMaterials = null;
      return;
    }
    if (!this.fadeMaterials) {
      const list: { m: Material; transparent: boolean; opacity: number }[] = [];
      const seen = new Set<Material>();
      this.body.traverse((o) => {
        const mesh = o as Mesh;
        if (!mesh.isMesh) return;
        for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
          if (seen.has(m)) continue;
          seen.add(m);
          list.push({ m, transparent: m.transparent, opacity: m.opacity });
          m.transparent = true;
          m.needsUpdate = true;
        }
      });
      this.fadeMaterials = list;
    }
    for (const f of this.fadeMaterials) f.m.opacity = f.opacity * k;
  }

  setVisible(visible: boolean): void {
    this.group.visible = visible && this.ready;
    this.mark.visible = this.alert && this.group.visible;
  }

  dispose(): void {
    this.loadToken++;
    for (const p of this.props.values()) p.dispose();
    this.props.clear();
    this.detached.length = 0;
    this.label.dispose();
    this.bubble.dispose();
    this.rig.dispose();
    this.mark.material.dispose();
    this.markTexture.dispose();
    this.mark.removeFromParent();
    this.group.removeFromParent();
  }
}
