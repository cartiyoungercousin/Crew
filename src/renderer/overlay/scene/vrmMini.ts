// The VRoid version of the desk-mode mini

import { Group, Matrix4, Vector3, type Material, type Mesh, type Object3D } from 'three';
import type { VisualState } from '@shared/agent';
import { animStateFor } from '@shared/character';
import type { CharacterRig } from '../../office/character/CharacterRig';
import {
  CHIBI_HEADS,
  CHIBI_HEAD_SCALE,
  CHIBI_TORSO_SCALE,
  PEOPLE_HEAD_SCALE,
  chibify,
  planChibi,
  type ChibiMeasure,
  type ChibiOptions,
  type ChibiPlan,
  type ChibiSource,
} from '../../office/character/chibi';
import { faceFor } from '../../office/character/expressions';
import { characterRegistry, type CharacterHost } from '../../office/character/registry';
import { BASE_CHARACTER_HEIGHT } from '../../office/character/scale';
import { poseStateFor } from '../../office/character/stateMap';
import type { AnimalRig } from '../../office/character/animal/AnimalRig';
import type { GlbHumanRig } from '../../office/character/GlbHumanRig';
import type { VrmRig } from '../../office/character/VrmRig';
import type { AttachSlot, GestureId } from '../sim/vocab';
import type { LegDims } from '../world/gait';
import { clamp } from '../world/math';
import { setOutlineVisible } from '../../office/scene/style/outline';
import { AnimalMini } from './animalMini';
import { BuddyAnimator } from './BuddyAnimator';
import {
  createMini,
  type Mini,
  type MiniAgent,
  type MiniMotion,
  type MiniOptions,
  type MiniPose,
} from './mini';

export {
  CHIBI_HEADS,
  CHIBI_HEAD_SCALE,
  CHIBI_TORSO_SCALE,
  PEOPLE_HEAD_SCALE,
  chibify,
  planChibi,
  type ChibiMeasure,
  type ChibiOptions,
  type ChibiPlan,
  type ChibiSource,
};

// What a mini needs to know about its character (a MiniAgent plus the roster id).
export interface VrmMiniAgent extends MiniAgent {
  /** The roster character (agent.config.characterId); null = not assigned yet: the placeholder stays */
  characterId: string | null;
}

export interface RigMiniOptions extends MiniOptions {
  height?: number;
  rawBone?: (name: string) => Object3D | null;
}

export interface VrmMiniOptions extends MiniOptions {
  registry?: CharacterHost;
  chibi?: ChibiOptions;
}

export const ATTACH_SLOTS: readonly AttachSlot[] = [
  'handR',
  'handL',
  'hands',
  'head',
  'lap',
  'back',
  'feet',
];

const SLOT_OFFSET = {
  hands: [0, 0.1, 0.27],
  lap: [0, -0.02, 0.3],
  back: [0, 0.08, -0.2],
} as const;

const HEAD_ANCHOR_LIFT = 0.04;
const _a = new Vector3();
const _b = new Vector3();
const _m = new Matrix4();
const _t = new Matrix4();

export class RigMini implements Mini {
  readonly object3d = new Group();
  readonly height: number;
  private readonly rig: CharacterRig;
  private readonly animator: BuddyAnimator;
  private readonly anchors = new Map<AttachSlot, Object3D>();
  private motion: MiniMotion = { gait: 'stand', speed: 0, facing: null };
  private pose: MiniPose = { id: 'stand', t: 0 };
  private carrying = false;
  private face: VisualState | null = null;
  private readonly rawBone: (name: string) => Object3D | null;

  constructor(agent: MiniAgent, rig: CharacterRig, options: RigMiniOptions = {}) {
    const random = options.random ?? Math.random;
    this.object3d.name = `VrmMini:${agent.name}`;
    this.object3d.add(rig.root);
    this.object3d.updateMatrixWorld(true);
    this.height = options.height ?? rig.height;

    const raw = options.rawBone ?? ((name: string) => rig.getBone(name as never));
    this.rawBone = raw;
    const dims = this.measureLegs(raw);
    const hips = raw('hips');
    const hipsRest = hips
      ? hips.getWorldPosition(_a).y
      : dims.ankle + dims.thigh + dims.shin + 0.02;

    // BuddyAnimator moves the hips by pose.hips / rig.scale (bone units)
    this.rig = {
      root: rig.root,
      height: rig.height,
      scale: rig.root.scale.x,
      flipXZ: rig.flipXZ,
      getBone: (name) => rig.getBone(name),
      setBlink: (amount) => rig.setBlink(amount),
      update: (dt) => rig.update(dt),
      dispose: () => rig.dispose(),
      setFace: (target) => rig.setFace?.(target),
    };
    rig.setSpringsActive?.(false);
    // A VRM draws about ten times the geometry of the code-built mini
    this.animator = new BuddyAnimator(this.rig, dims, hipsRest, random, FINGERPRINT_STEPS);
    this.buildAnchors(raw);
  }

  // leg lengths and ankle height of the (chibified) skeleton as it stands now, world units.
  private measureLegs(raw: (name: string) => Object3D | null): LegDims {
    const hip = raw('leftUpperLeg');
    const knee = raw('leftLowerLeg');
    const foot = raw('leftFoot');
    if (!hip || !knee || !foot) return { thigh: 0.3, shin: 0.3, ankle: 0.03 };
    hip.getWorldPosition(_a);
    knee.getWorldPosition(_b);
    const thigh = _a.distanceTo(_b);
    foot.getWorldPosition(_a);
    const shin = _b.distanceTo(_a);
    return { thigh, shin, ankle: Math.max(0.01, _a.y) };
  }

  private buildAnchors(raw: (name: string) => Object3D | null): void {
    this.object3d.updateMatrixWorld(true);
    const make = (slot: AttachSlot, bone: Object3D | null, target: Vector3): void => {
      const anchor = new Group();
      anchor.name = `attach:${slot}`;
      if (bone) {
        bone.updateWorldMatrix(true, false);
        _t.makeTranslation(target.x, target.y, target.z);
        _m.copy(bone.matrixWorld).invert().multiply(_t);
        _m.decompose(anchor.position, anchor.quaternion, anchor.scale);
        bone.add(anchor);
      } else {
        anchor.position.copy(target);
        this.object3d.add(anchor);
      }
      this.anchors.set(slot, anchor);
    };
    const at = (name: string): Vector3 =>
      raw(name)?.getWorldPosition(new Vector3()) ?? new Vector3(0, this.height * 0.5, 0);
    const palm = (side: 'left' | 'right'): Vector3 => {
      const hand = at(`${side}Hand`);
      const finger = raw(`${side}MiddleProximal`);
      return finger
        ? hand.clone().add(finger.getWorldPosition(new Vector3())).multiplyScalar(0.5)
        : hand;
    };
    const offset = (name: string, o: readonly [number, number, number]): Vector3 =>
      at(name).add(new Vector3(o[0], o[1], o[2]));
    const head = at('head');
    make('handR', raw('rightHand'), palm('right'));
    make('handL', raw('leftHand'), palm('left'));
    make('head', raw('head'), new Vector3(head.x, this.height * (1 + HEAD_ANCHOR_LIFT), head.z));
    make('hands', raw('chest'), offset('chest', SLOT_OFFSET.hands));
    make('lap', raw('hips'), offset('hips', SLOT_OFFSET.lap));
    make('back', raw('chest'), offset('chest', SLOT_OFFSET.back));
    make('feet', null, new Vector3(0, 0.02, 0.25));
  }

  setState(visual: VisualState): void {
    if (visual === this.face) return;
    this.face = visual;
    // A face for the state (happy on done, worried on approval...), when the rig has one
    this.rig.setFace?.(faceFor(animStateFor(poseStateFor(visual, 99))));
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

  debugFeet(): { name: string; x: number; y: number }[] {
    this.object3d.updateWorldMatrix(true, true);
    const out: { name: string; x: number; y: number }[] = [];
    for (const name of ['leftFoot', 'rightFoot']) {
      const node = this.rawBone(name);
      if (!node) continue;
      node.getWorldPosition(_a);
      out.push({ name, x: _a.x, y: _a.y });
    }
    return out;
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
    this.rig.update(dt);
    if (m.facing !== null) this.object3d.rotation.y = m.facing;
  }

  dispose(): void {
    this.rig.dispose();
    this.object3d.removeFromParent();
  }
}

export function dropOutlines(root: Object3D): number {
  let removed = 0;
  root.traverse((o) => {
    const mesh = o as Mesh;
    if (!mesh.isMesh || !Array.isArray(mesh.material)) return;
    const materials = mesh.material as Material[];
    const keep = materials
      .map((m, i) => ((m as { isOutline?: boolean }).isOutline ? -1 : i))
      .filter((i) => i >= 0);
    if (keep.length === materials.length || keep.length === 0) return;
    removed += materials.length - keep.length;
    const index = new Map(keep.map((old, now) => [old, now]));
    const geometry = mesh.geometry;
    const groups = geometry.groups
      .filter((g) => index.has(g.materialIndex ?? 0))
      .map((g) => ({
        start: g.start,
        count: g.count,
        materialIndex: index.get(g.materialIndex ?? 0)!,
      }));
    geometry.clearGroups();
    if (keep.length === 1) {
      mesh.material = materials[keep[0]!]!;
      return;
    }
    for (const g of groups) geometry.addGroup(g.start, g.count, g.materialIndex);
    mesh.material = keep.map((i) => materials[i]!);
  });
  return removed;
}

// fingerprint resolution of a VRM mini (the code-built one uses 60 steps per radian).
const FINGERPRINT_STEPS = 30;
export const MINI_TEXTURE = 192;
export const MINI_DETAIL_TEXTURE = 96;

export type MiniRigKind = 'humanoid' | 'animal' | 'buddy';

export function miniKindOf(registry: CharacterHost, characterId: string): MiniRigKind {
  const rig = registry.get(characterId)?.def.rig;
  return rig === 'quadruped' ? 'animal' : rig === 'buddy' ? 'buddy' : 'humanoid';
}

export const BUDDY_MINI_HEIGHT = 0.9;

export async function loadBuddyMiniRig(
  registry: CharacterHost,
  characterId: string,
  standHeight: number,
): Promise<CharacterRig | null> {
  if (miniKindOf(registry, characterId) !== 'buddy') return null;
  // The first build measures the body (the three differ a little in height)
  const probe = await registry.loadRig(characterId, { mini: true });
  if (!probe) return null;
  const ratio = standHeight / Math.max(0.05, probe.rig.height);
  probe.rig.dispose();
  const loaded = await registry.loadRig(characterId, { mini: true, size: ratio });
  if (!loaded) return null;
  setOutlineVisible(loaded.rig.root, false);
  return loaded.rig;
}

export async function loadVrmMiniRig(
  registry: CharacterHost,
  characterId: string,
  options: ChibiOptions = {},
  standHeight: number = BASE_CHARACTER_HEIGHT,
): Promise<{ rig: VrmRig | GlbHumanRig; plan: ChibiPlan } | null> {
  if (miniKindOf(registry, characterId) !== 'humanoid') return null;
  const loaded = await registry.loadRig(characterId, {
    mini: true,
    maxTextureSize: MINI_TEXTURE,
    detailTextureSize: MINI_DETAIL_TEXTURE,
  });
  if (!loaded) return null;
  if (!('vrm' in loaded.rig)) {
    loaded.rig.dispose();
    return null;
  }
  const rig = loaded.rig as VrmRig | GlbHumanRig;
  const person = registry.get(characterId)?.def.rig === 'universal';
  dropOutlines(rig.vrm.scene);
  const plan = chibify(
    rig,
    person ? { headScale: PEOPLE_HEAD_SCALE, ...options } : options,
    standHeight,
  );
  return { rig, plan };
}

/** Load an animal character for desk mode (its own rig, scaled to sit in the buddy world) */
export async function loadAnimalMiniRig(
  registry: CharacterHost,
  characterId: string,
): Promise<AnimalRig | null> {
  if (miniKindOf(registry, characterId) !== 'animal') return null;
  const loaded = await registry.loadRig(characterId, {
    mini: true,
    maxTextureSize: MINI_TEXTURE,
    detailTextureSize: MINI_DETAIL_TEXTURE,
  });
  if (!loaded) return null;
  if (!('animal' in loaded.rig) || !loaded.rig.animal) {
    loaded.rig.dispose();
    return null;
  }
  const rig = loaded.rig as AnimalRig;
  dropOutlines(rig.root);
  return rig;
}

class SwappingMini implements Mini {
  readonly object3d = new Group();
  private current: Mini;
  private disposed = false;
  private visual: VisualState = 'idle';
  private label = '';
  private motion: MiniMotion = { gait: 'stand', speed: 0, facing: null };
  private pose: MiniPose | null = null;
  private held = false;
  private carrying = false;

  private readonly agent: VrmMiniAgent;

  constructor(
    agent: VrmMiniAgent,
    private readonly options: VrmMiniOptions,
  ) {
    this.agent = { ...agent };
    this.current = createMini(this.agent, options);
    this.object3d.name = `VrmMini:${agent.name}`;
    this.object3d.add(this.current.object3d);
    void this.swapIn();
  }

  private request = 0;

  setCharacter(id: string | null): void {
    if (id === this.agent.characterId) return;
    this.agent.characterId = id;
    void this.swapIn();
  }

  private async swapIn(): Promise<void> {
    const id = this.agent.characterId;
    if (!id || this.agent.helper || noVrmMini()) return; // a subagent's helper keeps the hard-hatted placeholder
    const ticket = ++this.request;
    const registry = this.options.registry ?? characterRegistry;
    // The overlay is its own page: nobody has scanned the roster in it yet
    await registry.loadRoster?.().catch(() => undefined);
    let next: Mini;
    if (miniKindOf(registry, id) === 'animal') {
      const animal = await loadAnimalMiniRig(registry, id).catch(() => null);
      if (!animal) return;
      if (this.disposed || ticket !== this.request) {
        animal.dispose();
        return;
      }
      next = new AnimalMini(this.agent, animal, this.current.height, animal.species, this.options);
    } else if (miniKindOf(registry, id) === 'buddy') {
      const buddy = await loadBuddyMiniRig(
        registry,
        id,
        this.current.height * BUDDY_MINI_HEIGHT,
      ).catch(() => null);
      if (!buddy) return;
      if (this.disposed || ticket !== this.request) {
        buddy.dispose();
        return;
      }
      next = new RigMini(this.agent, buddy, { ...this.options, height: buddy.height });
    } else {
      const loaded = await loadVrmMiniRig(
        registry,
        id,
        this.options.chibi,
        this.current.height,
      ).catch(() => null);
      if (!loaded) return;
      if (this.disposed || ticket !== this.request) {
        loaded.rig.dispose();
        return;
      }
      const humanoid = loaded.rig.vrm.humanoid;
      next = new RigMini(this.agent, loaded.rig, {
        ...this.options,
        height: loaded.plan.height,
        rawBone: (name) => humanoid.getRawBoneNode(name as never),
      });
    }
    next.setState(this.visual, this.label);
    next.setMotion(this.motion);
    next.setCarrying?.(this.carrying);
    if (this.pose) next.setPose?.(this.pose);
    next.setHeld?.(this.held);
    // Whatever the buddy holds moves from the placeholder's attach points to the new ones.
    for (const slot of ATTACH_SLOTS) {
      const from = this.current.attachPoint?.(slot);
      const to = next.attachPoint?.(slot);
      if (from && to) for (const child of [...from.children]) to.add(child);
    }
    this.object3d.add(next.object3d);
    this.current.dispose();
    this.current = next;
  }

  get height(): number {
    return this.current.height;
  }
  get fingerprint(): number | undefined {
    return this.current.fingerprint;
  }
  get loaded(): boolean {
    return this.current instanceof RigMini || this.current instanceof AnimalMini;
  }

  // Developer hook: an animal plays this ref instead of the usual one (null = normal). Drawing
  // only.
  setDebugRef(ref: string | null): boolean {
    if (!(this.current instanceof AnimalMini)) return false;
    this.current.debugRef = ref;
    return true;
  }

  // Developer hook: where the feet are (window px, y up). Read only.
  debugFeet(): { name: string; x: number; y: number }[] {
    const c = this.current as { debugFeet?: () => { name: string; x: number; y: number }[] };
    return c.debugFeet?.() ?? [];
  }

  setState(visual: VisualState, label: string): void {
    this.visual = visual;
    this.label = label;
    this.current.setState(visual, label);
  }
  setMotion(motion: MiniMotion): void {
    this.motion = motion;
    this.current.setMotion(motion);
  }
  setPose(pose: MiniPose): void {
    this.pose = pose;
    this.current.setPose?.(pose);
  }
  playGesture(id: GestureId, rate?: number): void {
    this.current.playGesture?.(id, rate);
  }
  setHeld(held: boolean): void {
    this.held = held;
    this.current.setHeld?.(held);
  }
  attachPoint(slot: AttachSlot): Object3D | null {
    return this.current.attachPoint?.(slot) ?? null;
  }
  setCarrying(on: boolean): void {
    this.carrying = on;
    this.current.setCarrying?.(on);
  }
  nod(): void {
    this.current.nod?.();
  }
  update(dt: number): void {
    this.current.update(dt);
  }
  dispose(): void {
    this.disposed = true;
    this.current.dispose();
    this.object3d.removeFromParent();
  }
}

/** developer switch for A/B measurements: localStorage crew.noVrmMini = 1 keeps the code-built minis */
function noVrmMini(): boolean {
  try {
    return globalThis.localStorage?.getItem('crew.noVrmMini') === '1';
  } catch {
    return false;
  }
}

/** A mini that can change which character it wears (the user picked another one) */
export interface VrmMini extends Mini {
  setCharacter(id: string | null): void;
  setDebugRef(ref: string | null): boolean;
  debugFeet(): { name: string; x: number; y: number }[];
  readonly loaded: boolean;
}

export function createVrmMini(agent: VrmMiniAgent, options: VrmMiniOptions = {}): VrmMini {
  return new SwappingMini(agent, options);
}
