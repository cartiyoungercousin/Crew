// The desk-mode mini of an animal character (the pug, the cat and the dog)

import { Box3, Group, Vector3, type Object3D, type SkinnedMesh } from 'three';
import type { VisualState } from '@shared/agent';
import type { AnimalRig } from '../../office/character/animal/AnimalRig';
import type { CharacterAnimator } from '../../office/character/animator';
import { GESTURES, type AttachSlot, type GestureId, type PoseId } from '../sim/vocab';
import { OVERLAY_POSES as P } from './animalPoses';
import type { Mini, MiniAgent, MiniMotion, MiniOptions, MiniPose } from './mini';

type Species = 'pug' | 'cat';

const STAND = 'proc:animal.stand';
const SIT = 'proc:animal.sit';

export const SEATED_POSES: ReadonlySet<PoseId> = new Set<PoseId>([
  'sit_kick',
  'sit_type',
  'sit_read',
  'sit_idle',
  'sit_chat',
  'sit_fish',
  'ride',
  'arms_crossed',
  'flick',
]);

export const POSE_REFS: Partial<Record<PoseId, string>> = {
  crouch: STAND,
  jump_up: P.hop,
  jump_down: P.hop,
  tumble: P.hop,
  sit_kick: SIT,
  sit_type: 'proc:animal.type',
  sit_read: 'proc:animal.read',
  sit_idle: SIT,
  sit_chat: 'proc:animal.sitLook',
  sit_fish: SIT,
  ride: SIT,
  arms_crossed: 'proc:animal.shrug',
  flick: 'proc:animal.subagent',
  // lying down: reading on the stomach, napping against a friend, the error slump
  prone_read: 'proc:animal.slump',
  sit_lean: 'proc:animal.slump',
  slump: 'proc:animal.slump',
  dangle: P.held,
  think: P.think,
  flag: P.alert,
  press: P.press,
  read_stand: P.sniff,
  globe: 'proc:animal.web',
  peek: P.sniff,
  keeper: P.alert,
  kick_ready: P.alert,
  build: P.sniff,
  lift: P.alert,
  carry_back: 'proc:animal.carry',
  juggle: P.wag,
  rps_ready: P.alert,
  fold_plane: P.sniff,
  throw_ready: P.alert,
  cheer: P.wag,
  carry: 'proc:animal.carry',
};

const DOZE: Record<Species, string> = { cat: 'proc:sig.cat.loaf', pug: 'proc:animal.slump' };

export const GESTURE_REFS: Record<GestureId, string | readonly [string, string]> = {
  wave: [P.wag, 'proc:animal.wave'],
  nod: [STAND, SIT],
  shrug: [P.tilt, 'proc:animal.shrug'],
  salute: [P.pawLift, 'proc:animal.raisePaw'],
  giggle: [P.wag, SIT],
  startle: [P.hop, SIT],
  dust_off: [P.shake, 'proc:animal.sitGroom'],
  bow: [P.bow, SIT],
  dizzy: ['proc:animal.spin', SIT],
  thumbs_up: [P.pawLift, 'proc:animal.raisePaw'],
  clap: [P.wag, SIT],
  hi5_reach: [P.pawLift, 'proc:animal.raisePaw'],
  stretch_yawn: ['proc:animal.archStretch', 'proc:animal.sitStretch'],
  yawn: ['proc:animal.archStretch', 'proc:animal.sitYawn'],
  look_around: [P.sniff, 'proc:animal.sitLook'],
  snap_up: [P.hop, SIT],
  embarrassed: [P.tilt, 'proc:animal.shrug'],
  laugh: [P.wag, SIT],
  kick: [P.hop, SIT],
  throw: ['proc:animal.handOver', SIT],
  catch: ['proc:animal.receive', SIT],
  dive: [P.hop, SIT],
  sip: [P.tilt, 'proc:animal.sitGroom'],
  knee_l: [P.hop, SIT],
  knee_r: [P.hop, SIT],
  rps_pump: [P.pawLift, 'proc:animal.raisePaw'],
  rps_throw: [P.pawLift, 'proc:animal.raisePaw'],
  stack: ['proc:animal.pickUp', SIT],
  cast: ['proc:animal.pickUp', SIT],
  reel: ['proc:animal.pickUp', SIT],
  wobble: ['proc:animal.spin', SIT],
  tag: [P.pawLift, 'proc:animal.raisePaw'],
  sit_down: ['proc:animal.slump', SIT], // sitting down (a seated buddy) or lying down (a napping one)
  stand_up: [STAND, STAND],
  signature: [P.bow, SIT], // the celebration: a play bow with a wagging tail
  wipe_brow: [P.shake, 'proc:animal.sitGroom'],
  scratch: [P.tilt, 'proc:animal.sitGroom'],
  cheer_jump: [P.hop, SIT],
  point: [P.pawLift, 'proc:animal.raisePaw'],
  poke_squash: [P.alert, SIT],
  peek_in: [P.sniff, 'proc:animal.sitLook'],
  duck: ['proc:animal.pickUp', SIT],
  flip_page: [P.pawLift, 'proc:animal.raisePaw'],
  tiptoe: [P.sniff, 'proc:animal.sitLook'],
  slump_in: ['proc:animal.slump', 'proc:animal.slump'],
  fold: ['proc:animal.pickUp', SIT],
  // A head shake is a head tilt for an animal (the full-body shake stays with dust_off and
  // wipe_brow).
  shake_head: [P.tilt, 'proc:animal.think'],
  // The event reactions (shared/animationReactions.ts ANIMAL_FORM)
  facepalm: [P.sigh, 'proc:animal.shrug'],
  fist_pump: [P.cheer, 'proc:animal.sitCheer'],
  foot_tap: [P.pawTap, 'proc:animal.raisePaw'],
  watch_check: [P.tilt, 'proc:animal.sitLook'],
  phew: [P.sigh, 'proc:animal.sitYawn'],
};

export function animalMiniRefs(): string[] {
  const refs = new Set<string>([STAND, SIT]);
  for (const ref of Object.values(POSE_REFS)) refs.add(ref);
  for (const ref of Object.values(GESTURE_REFS)) {
    if (typeof ref === 'string') refs.add(ref);
    else for (const r of ref) refs.add(r);
  }
  for (const r of Object.values(DOZE)) refs.add(r);
  return [...refs];
}

// The standing animal is this fraction of the people's standing height in the buddy world.
export const ANIMAL_MINI_SCALE: Record<Species, number> = { pug: 0.62, cat: 0.55 };

export const ANIMAL_YAW_GAIN = 1.3;
export const ANIMAL_MAX_YAW = 1.5;
/** An animal told to face the camera turns to this yaw (three quarters) so it still shows its body */
export const ANIMAL_FRONT_YAW = 0.62;

const WALK_PHASE_PER_UNIT = 8;
const RUN_PHASE_PER_UNIT = 6;
const _p = new Vector3();
const _box = new Box3();

const TUNE = ((globalThis as { __animalTune?: Record<string, number> }).__animalTune ??= {});

export const STRIDE_FIX: Readonly<Record<string, number>> = { pug: 1, cat: 1, dog: 1 };

export const TROT_GAITS = { walk: 'proc:animal.trot', run: 'proc:animal.trotRun' } as const;
export const GAIT_REFS: Readonly<Record<string, { walk: string; run: string }>> = {
  pug: TROT_GAITS,
  cat: TROT_GAITS,
  dog: TROT_GAITS,
};

// Refs that run (their cycle covers the ground of a run
const RUN_REFS: ReadonlySet<string> = new Set([
  'clip:Run',
  'proc:animal.trotRun',
  'proc:animal.gaitRun',
]);

export function baseRefFor(
  state: {
    gait: MiniMotion['gait'];
    pose: PoseId | null;
    upper: PoseId | null;
    carrying: boolean;
    held: boolean;
    species: Species;
    gaits?: { walk: string; run: string };
  },
  has: (clip: string) => boolean,
): string {
  // The files' own Idle clips are not used
  const idle = STAND;
  if (state.held) return P.held;
  if (state.gait === 'run') return state.gaits?.run ?? (has('Run') ? 'clip:Run' : 'clip:Walk');
  if (state.gait === 'walk') return state.gaits?.walk ?? 'clip:Walk';
  if (state.carrying || state.upper === 'carry') return POSE_REFS.carry ?? idle;
  const id = state.pose;
  if (id === 'doze') return DOZE[state.species];
  if (id && id !== 'stand' && POSE_REFS[id]) return POSE_REFS[id];
  // An upper pose (chin in hand, the flag) shows on a standing animal as its own thing.
  if (state.upper && POSE_REFS[state.upper]) return POSE_REFS[state.upper]!;
  return idle;
}

export function gestureRefFor(id: GestureId, seated: boolean): string {
  const entry = GESTURE_REFS[id];
  return typeof entry === 'string' ? entry : seated ? entry[1] : entry[0];
}

// Is a buddy with this pose sitting (so the animal sits, and the seated variants of gestures
// apply)?
export const isSeatedPose = (id: PoseId | null): boolean => id !== null && SEATED_POSES.has(id);

export function animalRefFor(
  state: Parameters<typeof baseRefFor>[0] & { gesture: GestureId | null },
  has: (clip: string) => boolean,
): string {
  if (state.gesture && state.gait === 'stand' && !state.held)
    return gestureRefFor(state.gesture, isSeatedPose(state.pose));
  return baseRefFor(state, has);
}

export const STAND_IN_FOR_SIT: Readonly<Record<string, string>> = {
  'proc:animal.sit': P.wag,
  'proc:animal.sitLook': P.sniff,
  'proc:animal.sitGroom': P.shake,
  'proc:animal.sitYawn': P.tilt,
  'proc:animal.sitStretch': 'proc:animal.archStretch',
  'proc:animal.type': P.sniff,
  'proc:animal.typeSlow': P.sniff,
  'proc:animal.read': P.sniff,
  'proc:animal.shrug': P.tilt,
  'proc:animal.subagent': P.alert,
  'proc:animal.wave': P.wag,
  'proc:animal.raisePaw': P.pawLift,
  'proc:animal.slump': P.droop,
  'proc:sig.cat.loaf': P.droop,
  [P.sigh]: P.droop,
};

/** The ref to play instead of `ref` for an animal that does not sit (see STAND_IN_FOR_SIT) */
export const standInForSit = (ref: string): string => STAND_IN_FOR_SIT[ref] ?? ref;

// The part of the rig the mini drives (a real AnimalRig, or a stand-in in tests).
export type AnimalMiniRig = Pick<
  AnimalRig,
  'root' | 'height' | 'clips' | 'species' | 'update' | 'dispose'
> & {
  createAnimator(): CharacterAnimator;
  carryPoint?: AnimalRig['carryPoint'];
};

export class AnimalMini implements Mini {
  readonly object3d = new Group();
  readonly height: number;
  private readonly animator: CharacterAnimator;
  private readonly species: Species;
  private readonly anchors = new Map<AttachSlot, Object3D>();
  private k: number;
  private readonly strideFix: number;
  private readonly gaits: { walk: string; run: string } | undefined;
  private readonly standHeight: number;
  private motion: MiniMotion = { gait: 'stand', speed: 0, facing: null };
  private pose: MiniPose = { id: 'stand', t: 0 };
  private carrying = false;
  private held = false;
  private gesture: { ref: string; until: number } | null = null;
  private time = 0;
  private revision = 0;
  private stride = 0;
  private nodT = 99;
  private calibrated = false;
  private frames = 0;
  private facingSign: 1 | -1 = 1;
  private frontFor = 0;
  private frontBias = 0;
  private groundBase = 0;
  private groundOffset = 0;
  private readonly clipOffsets = new Map<string, number>();
  private clipRef: string | null = null;
  private clipSamples: number[] = [];
  private clipNextAt = 0;
  private readonly sitless: boolean;
  /** Developer hook: play this ref instead of the usual one (null = normal). Drawing only. */
  debugRef: string | null = null;

  constructor(
    agent: MiniAgent & { characterId?: string | null },
    private readonly rig: AnimalMiniRig,
    standHeight: number,
    species: Species = rig.species,
    options: MiniOptions = {},
  ) {
    void options;
    this.species = species;
    this.strideFix = STRIDE_FIX[agent.characterId ?? ''] ?? STRIDE_FIX[species] ?? 1;
    this.gaits = GAIT_REFS[agent.characterId ?? ''];
    this.sitless = agent.characterId === 'dog';
    // The dog's skeleton is the cat's (hips, torso, paws and a tail, no girdles)
    if (agent.characterId === 'dog') (rig as { species: Species }).species = 'cat';
    this.standHeight = standHeight;
    this.object3d.name = `AnimalMini:${agent.name}`;
    this.k = (standHeight * ANIMAL_MINI_SCALE[species]) / rig.height;
    rig.root.scale.multiplyScalar(this.k);
    rig.root.position.y *= this.k;
    this.height = standHeight;
    this.object3d.add(rig.root);
    this.animator = rig.createAnimator();
    this.animator.play(this.idleRef(), 0, 0.01);
    this.buildAnchors(standHeight, species);
  }

  // Props are held at fixed spots (in front, over the head, on the back): the animal has no hands
  // to follow.
  private buildAnchors(h: number, species: Species): void {
    const at = (slot: AttachSlot, x: number, y: number, z: number): void => {
      const g = new Group();
      g.name = `attach:${slot}`;
      g.position.set(x, y, z);
      this.object3d.add(g);
      this.anchors.set(slot, g);
    };
    const body = h * ANIMAL_MINI_SCALE[species];
    at('handR', 0.05 * h, body * 0.35, 0.22 * h);
    at('handL', -0.05 * h, body * 0.35, 0.22 * h);
    at('hands', 0, body * 0.4, 0.3 * h);
    at('head', 0, body * 1.18, 0.05 * h);
    at('lap', 0, body * 0.25, 0.2 * h);
    at('back', 0, body * 0.6, -0.05 * h);
    at('feet', 0, 0.02, 0.25 * h);
  }

  setState(visual: VisualState): void {
    void visual; // animals show how they feel with their bodies
  }

  setMotion(motion: MiniMotion): void {
    this.motion = motion;
  }

  setPose(pose: MiniPose): void {
    this.pose = pose;
  }

  // Sitting on something: the seated variants of a gesture apply.
  private get seated(): boolean {
    const id = this.pose.id;
    return id !== null && SEATED_POSES.has(id);
  }

  playGesture(id: GestureId, rate = 1): void {
    if (id === 'nod') {
      this.nod();
      return;
    }
    this.gesture = {
      ref: gestureRefFor(id, this.seated),
      until: this.time + GESTURES[id].dur / Math.max(0.2, rate),
    };
  }

  setHeld(held: boolean): void {
    this.held = held;
  }

  setCarrying(on: boolean): void {
    this.carrying = on;
  }

  nod(): void {
    this.nodT = 0;
  }

  attachPoint(slot: AttachSlot): Object3D | null {
    return this.anchors.get(slot) ?? null;
  }

  get fingerprint(): number {
    return this.revision;
  }

  // Where the four paws are, in window px (three space: y up), for the end-to-end foot-slide check.
  debugFeet(): { name: string; x: number; y: number }[] {
    this.object3d.updateWorldMatrix(true, true);
    const out: { name: string; x: number; y: number }[] = [];
    for (const name of ['ikFL', 'ikFR', 'ikBL', 'ikBR']) {
      const node = this.object3d.getObjectByName(name);
      if (!node) continue;
      node.getWorldPosition(_p);
      out.push({ name, x: _p.x, y: _p.y });
    }
    return out;
  }

  private idleRef(): string {
    return STAND;
  }

  /** The animal pose for the current gait, carrying state and pose id */
  private baseRef(): string {
    return baseRefFor(
      {
        gait: this.motion.gait,
        pose: this.pose.id,
        upper: this.pose.upper ?? null,
        carrying: this.carrying,
        held: this.held,
        species: this.species,
        gaits: this.gaits,
      },
      (name) => this.rig.clips.has(name),
    );
  }

  private measure(): boolean {
    const spin = this.object3d.rotation.y;
    this.object3d.rotation.y = 0;
    this.object3d.updateWorldMatrix(true, true);
    // The renderer refreshes a skeleton's bone matrices only when it draws
    this.rig.root.traverse((o) => {
      const skinned = o as SkinnedMesh;
      if (skinned.isSkinnedMesh) skinned.skeleton.update();
    });
    _box.makeEmpty();
    _box.setFromObject(this.rig.root, true);
    const inv = this.object3d.matrixWorld.clone().invert();
    this.object3d.rotation.y = spin;
    if (_box.isEmpty() || !Number.isFinite(_box.min.y) || !Number.isFinite(_box.max.y))
      return false;
    _box.applyMatrix4(inv);
    return true;
  }

  private lockClipGround(ref: string, dt: number): void {
    let target = 0;
    if (ref.startsWith('clip:')) {
      if (ref !== this.clipRef) {
        this.clipRef = ref;
        this.clipSamples = [];
        this.clipNextAt = this.time + 0.3;
      }
      const known = this.clipOffsets.get(ref);
      if (known === undefined && this.calibrated && this.time >= this.clipNextAt) {
        this.clipNextAt = this.time + 0.17;
        if (this.measure()) {
          this.clipSamples.push(_box.min.y - this.groundOffset); // the model's lowest point without the offset
          const lowest = Math.min(...this.clipSamples);
          if (this.clipSamples.length >= 5) this.clipOffsets.set(ref, -lowest);
        }
      }
      target = known ?? (this.clipSamples.length > 0 ? -Math.min(...this.clipSamples) : 0);
    } else this.clipRef = null;
    this.groundOffset += (target - this.groundOffset) * Math.min(1, dt * 8);
    this.rig.root.position.y = this.groundBase + this.groundOffset;
  }

  private calibrate(): void {
    this.calibrated = true;
    if (!this.measure()) return;
    const height = _box.max.y - _box.min.y;
    const want = this.standHeight * ANIMAL_MINI_SCALE[this.species];
    if (height > 1e-4 && Number.isFinite(height)) {
      const fix = want / height;
      // Only correct a model that is clearly off (its own scale); leave the others at the size they
      // were built to.
      if (fix > 1.08 || fix < 0.92) {
        this.rig.root.scale.multiplyScalar(fix);
        this.k *= fix;
        _box.min.multiplyScalar(fix);
        _box.max.multiplyScalar(fix);
      }
    }
    const cx = (_box.min.x + _box.max.x) / 2;
    const cz = (_box.min.z + _box.max.z) / 2;
    this.rig.root.position.x -= cx;
    this.rig.root.position.z -= cz;
    this.rig.root.position.y -= _box.min.y;
    this.groundBase = this.rig.root.position.y;
  }

  update(dt: number): void {
    this.time += dt;
    const m = this.motion;
    if (m.gait !== 'stand') this.stride += (m.speed * dt) / this.k;
    let ref = this.debugRef ?? this.baseRef();
    if (this.gesture && this.debugRef === null && !this.held && m.gait === 'stand') {
      if (this.time < this.gesture.until) ref = this.gesture.ref;
      else this.gesture = null;
    } else if (this.gesture && this.time >= this.gesture.until) this.gesture = null;
    if (this.sitless && this.debugRef === null) ref = standInForSit(ref);
    // The Run clip covers the ground faster per cycle than the Walk clip does
    const running = RUN_REFS.has(ref);
    const perUnit = running ? RUN_PHASE_PER_UNIT : WALK_PHASE_PER_UNIT;
    const fix = TUNE[`stride.${this.species}.${running ? 'run' : 'walk'}`] ?? this.strideFix;
    this.animator.params.walkPhase = this.stride * perUnit * fix;
    this.animator.play(ref, 0, 0.25);
    this.nodT += dt;
    const layers = this.animator.layers;
    layers.nod = this.nodT < 0.8 ? Math.max(0, Math.sin((this.nodT / 0.8) * Math.PI * 3)) : 0;
    layers.lookAround = m.reduced === true ? 0 : 0.5;
    layers.gaze.weight = m.look ? 0.8 : 0;
    if (m.look) {
      layers.gaze.yaw = m.look.yaw;
      layers.gaze.pitch = m.look.pitch;
    }
    this.animator.update(dt);
    this.rig.update(dt);
    if (!this.calibrated && ++this.frames >= 3) this.calibrate();
    if (this.calibrated) this.lockClipGround(ref, dt);
    if (m.facing !== null) {
      // facing the user head-on shows an animal as a thin front view (two legs and a flag)
      const f = m.facing;
      if (Math.abs(f) > 0.02) this.facingSign = f > 0 ? 1 : -1;
      this.frontFor = Math.abs(f) < 0.12 ? this.frontFor + dt : 0;
      this.frontBias += ((this.frontFor > 0.25 ? 1 : 0) - this.frontBias) * Math.min(1, dt * 4);
      const threeQuarter =
        this.facingSign * this.frontBias * ANIMAL_FRONT_YAW * (1 - Math.min(1, Math.abs(f) / 0.5));
      const yaw = f * ANIMAL_YAW_GAIN + threeQuarter;
      this.object3d.rotation.y = Math.max(-ANIMAL_MAX_YAW, Math.min(ANIMAL_MAX_YAW, yaw));
    }
    this.followMouthAndBack();
    this.revision = (this.revision + 1) % 1_000_003;
  }

  private followMouthAndBack(): void {
    if (!this.rig.carryPoint) return;
    this.object3d.updateWorldMatrix(true, true);
    const mouth = this.rig.carryPoint('mouth', _p);
    if (mouth) {
      this.object3d.worldToLocal(mouth);
      for (const slot of ['hands', 'handR', 'handL'] as const)
        this.anchors.get(slot)?.position.copy(mouth);
    }
    const back = this.rig.carryPoint('back', _p);
    if (back) this.anchors.get('back')?.position.copy(this.object3d.worldToLocal(back));
  }

  dispose(): void {
    this.rig.dispose();
    this.object3d.removeFromParent();
  }
}
