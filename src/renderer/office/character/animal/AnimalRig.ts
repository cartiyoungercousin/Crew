import {
  AnimationClip,
  AnimationMixer,
  Box3,
  Euler,
  Group,
  Matrix4,
  Object3D,
  Quaternion,
  Vector3,
  type Mesh,
  type SkinnedMesh,
} from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import type { VRMHumanBoneName } from '@pixiv/three-vrm';
import type { CharacterDef, CustomCharacterInfo, HandoffStyle } from '@shared/character';
import type { AnimalSeatSpec, CharacterRig } from '../CharacterRig';
import type { CharacterAnimator } from '../animator';
import type { ExpressionTarget } from '../expressions';
import { disposeToon, setOutlineHover, toonModel, type ToonResult } from '../glbToon';
import type { RigMetrics } from '../rigMetrics';
import { STANDARD_CHARACTER_HEIGHT } from '../scale';
import type { ClipInfo } from '../variants';
import { AnimalAnimator } from './animalPlayer';
import { describeAnimalRef } from './animalCatalog';
import './animalReactions';

export const LEG_NAMES = ['FL', 'FR', 'BL', 'BR'] as const;
export const LEG_PARTS = ['girdle', 'upper', 'lower', 'paw'] as const;

// Every bone name the animals can have (a species leaves some out
export type AnimalBone =
  | 'root'
  | 'body'
  | 'back'
  | 'hips'
  | 'torso'
  | 'shoulders'
  | 'neck'
  | 'head'
  | 'tail1'
  | 'tail2'
  | 'tail3'
  | 'tail4'
  | `leg${(typeof LEG_NAMES)[number]}_${(typeof LEG_PARTS)[number]}`;

export const ANIMAL_BONES: readonly AnimalBone[] = [
  'root',
  'body',
  'back',
  'hips',
  'torso',
  'shoulders',
  'neck',
  'head',
  'tail1',
  'tail2',
  'tail3',
  'tail4',
  ...LEG_NAMES.flatMap((l) => LEG_PARTS.map((p) => `leg${l}_${p}` as AnimalBone)),
];

export interface AnimalExtras {
  kind: 'quadruped';
  anchors: {
    nose: [number, number, number];
    back: [number, number, number];
    headTop: number;
    bodyLength: number;
  };
  clips: Record<string, { frames: number; loop: boolean; duration: number }>;
  /** Model-space point to put on the floor under the middle of the body: x, ground y, z */
  center: [number, number, number];
  faceYaw: number;
}

export interface BoneState {
  name: AnimalBone;
  node: Object3D;
  restQuat: Quaternion;
  restPos: Vector3;
  left: Quaternion;
  right: Quaternion;
  parentScale: number;
}

const _q = new Quaternion();
const _q2 = new Quaternion();
const _e = new Euler();
const _v = new Vector3();
const _m4 = new Matrix4();
const _m4b = new Matrix4();

export interface AnimalOptions {
  def?: CharacterDef | null;
  /** Extra size multiplier (minis) */
  size?: number;
}

// Tilt and lift of the whole animal in the heading frame (hops, lying on its side), in fractions of
// its height
export interface RootPose {
  x: number;
  y: number;
  z: number;
  pitch: number;
  roll: number;
}

export class AnimalRig implements CharacterRig {
  readonly root = new Group();
  readonly tilt = new Group();
  readonly holder = new Group();
  readonly height: number;
  readonly scale: number;
  readonly flipXZ = false;
  readonly animal = true;
  readonly bubbleOffset: readonly [number, number, number];
  readonly metrics: RigMetrics;
  readonly seat: AnimalSeatSpec;
  readonly crew: AnimalExtras;
  readonly model: Object3D;
  readonly mixer: AnimationMixer;
  readonly clips = new Map<string, AnimationClip>();
  readonly bones = new Map<AnimalBone, BoneState>();
  readonly species: 'pug' | 'cat';
  /** Which animal this is */
  readonly kind: string;
  readonly stride: { walk: number; run: number } | null;
  readonly unit: number;
  readonly rump = { y: 0, z: 0 };
  readonly core = { y: 0, z: 0 };

  private readonly toon: ToonResult;
  private readonly morph: { mesh: Mesh; dict: Record<string, number> } | null;
  private readonly heading: Quaternion;
  private readonly headingInv: Quaternion;
  private readonly mouthAnchor = new Object3D();
  private readonly backAnchor = new Object3D();
  private blink = 0;
  private hover = 0;
  private animator: AnimalAnimator | null = null;
  private footLinks: { ik: Object3D; girdle: Object3D; offset: Matrix4 }[] | undefined;

  constructor(gltf: GLTF, options: AnimalOptions = {}) {
    const def = options.def ?? null;
    const custom = def?.custom ?? null;
    this.species = custom ? custom.species : def?.id === 'cat' ? 'cat' : 'pug';
    this.kind = custom ? 'custom' : (def?.id ?? this.species);
    this.model = gltf.scene;
    // An animal the user brought in has no builder block
    const nodeByNumber = custom ? nodesByNumber(gltf) : null;
    const lookup = (name: string): Object3D | null => {
      if (!custom || !nodeByNumber) return gltf.scene.getObjectByName(name) ?? null;
      const index = custom.bones[name];
      return index === undefined ? null : (nodeByNumber.get(index) ?? null);
    };
    const extras = custom ? measureAnimal(gltf, custom, lookup) : findExtras(gltf.scene);
    if (!extras) throw new Error('This animal file has no crew extras.');
    this.crew = extras;
    this.stride = custom
      ? {
          walk: Math.max(0.2, extras.anchors.bodyLength * 0.8),
          run: Math.max(0.3, extras.anchors.bodyLength * 1.3),
        }
      : null;
    this.unit = extras.anchors.headTop;

    const yaw = (extras.faceYaw * Math.PI) / 180;
    this.heading = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), yaw);
    this.headingInv = this.heading.clone().invert();
    gltf.scene.updateMatrixWorld(true);
    for (const name of ANIMAL_BONES) {
      const node = lookup(name);
      if (!node) continue;
      const parentQ = new Quaternion();
      node.parent?.getWorldQuaternion(parentQ);
      this.bones.set(name, {
        name,
        node,
        restQuat: node.quaternion.clone(),
        restPos: node.position.clone(),
        left: parentQ.clone().invert().multiply(this.headingInv),
        right: this.heading.clone().multiply(parentQ),
        parentScale: node.parent ? node.parent.getWorldScale(_v).x || 1 : 1,
      });
    }
    // Where the rump and the sitting pivot are (heading frame), for placing a sit.
    const centre = new Vector3(extras.center[0], extras.center[1], extras.center[2]);
    const heading = (bone: AnimalBone, out: { y: number; z: number }): void => {
      const b = this.bones.get(bone);
      if (!b) return;
      const p = b.node.getWorldPosition(new Vector3()).sub(centre).applyQuaternion(this.heading);
      out.y = p.y / this.unit;
      out.z = p.z / this.unit;
    };
    heading(this.bones.has('hips') ? 'hips' : 'body', this.rump);
    heading(this.bones.has('body') ? 'body' : 'hips', this.core);
    this.mixer = new AnimationMixer(gltf.scene);
    for (const clip of gltf.animations) this.clips.set(clip.name, clip);
    if (custom) {
      // The file's own clips play under the names the catalog knows (Idle, Walk, Run, Jump, Death)
      for (const [role, clipName] of Object.entries(custom.clips)) {
        const clip = gltf.animations.find((c) => c.name === clipName);
        const canonical = CLIP_ROLES[role];
        if (clip && canonical) this.clips.set(canonical, clip);
      }
    }

    // Anchors that follow the head and the back: a folder in the mouth, or on the back.
    const head = this.bones.get('head')?.node;
    const nose = new Vector3(...extras.anchors.nose);
    if (head) {
      head.updateWorldMatrix(true, false);
      // The nose anchor is in model space relative to the body centre on the floor: put it back
      // into file space
      const filePos = nose
        .clone()
        .add(new Vector3(extras.center[0], extras.center[1], extras.center[2]));
      filePos.y -= this.unit * 0.04; // the mouth is a little lower than the nose
      head.add(this.mouthAnchor);
      this.mouthAnchor.position.copy(head.worldToLocal(filePos));
    }
    const torso = (this.bones.get('torso') ?? this.bones.get('back') ?? this.bones.get('body'))
      ?.node;
    if (torso) {
      torso.updateWorldMatrix(true, false);
      const backPos = new Vector3(
        extras.center[0],
        extras.anchors.back[1] + extras.center[1],
        extras.center[2],
      );
      torso.add(this.backAnchor);
      this.backAnchor.position.copy(torso.worldToLocal(backPos));
    }

    gltf.scene.traverse((o) => {
      o.frustumCulled = false;
    });
    this.toon = toonModel(gltf.scene, undefined, { faithful: custom !== null });
    const eyes = gltf.scene.getObjectByName('Eyes') as Mesh | undefined;
    this.morph = eyes?.morphTargetDictionary
      ? { mesh: eyes, dict: eyes.morphTargetDictionary }
      : null;

    // Size: the head top stands at the character's height (the definition's scale times the
    // standard height).
    let target = STANDARD_CHARACTER_HEIGHT * (def?.scale ?? 0.4) * (options.size ?? 1);
    if (custom) {
      target = Math.min(
        target,
        ((1.1 * this.unit) / Math.max(1e-3, extras.anchors.bodyLength)) * (options.size ?? 1),
      );
    }
    this.height = target;
    this.scale = target / this.unit;
    this.holder.rotation.y = yaw;
    this.holder.scale.setScalar(this.scale);
    // Centre the body over the origin and rest it on the ground (rotating about Y keeps the centre
    // on the axis)
    gltf.scene.position.set(-extras.center[0], -extras.center[1], -extras.center[2]);
    this.holder.add(gltf.scene);
    this.tilt.add(this.holder);
    this.root.add(this.tilt);
    this.root.name = `AnimalRig:${def?.id ?? 'animal'}`;
    this.root.position.y = def?.heightOffset ?? 0;
    const box = new Box3().setFromObject(this.tilt);
    this.bubbleOffset = [
      def?.bubbleAttach[0] ?? 0,
      (def?.bubbleAttach[1] ?? 0) + Math.max(0, box.max.y - target) * 0.5,
      def?.bubbleAttach[2] ?? 0,
    ];

    // Seat: the pug sits on the chair (its seat height is the chair's), the cat on the desk beside
    // the laptop.
    const onDesk = def?.animalSeat === 'desk';
    this.seat = onDesk
      ? { mode: 'desk', lift: 0.6, forward: 0.22, side: -0.42, hop: 0.28 }
      : { mode: 'chair', lift: 0.4, forward: 0, side: 0, hop: 0.08 };
    this.metrics = { hipsY: target * 0.4, sitDrop: 0, seatY: 0.4 };
  }

  getBone(name: VRMHumanBoneName): Object3D | null {
    if (name === 'head') return this.bones.get('head')?.node ?? null;
    if (name === 'hips') return (this.bones.get('hips') ?? this.bones.get('body'))?.node ?? null;
    return null;
  }

  createAnimator(): CharacterAnimator {
    this.animator ??= new AnimalAnimator(this);
    return this.animator;
  }

  describeRef(ref: string): ClipInfo | null {
    return describeAnimalRef(ref, this);
  }

  carryPoint(style: HandoffStyle, out: Vector3): Vector3 | null {
    const anchor = style === 'back' ? this.backAnchor : this.mouthAnchor;
    anchor.updateWorldMatrix(true, false);
    return anchor.getWorldPosition(out);
  }

  setBlink(amount: number): void {
    this.blink = amount;
  }

  setFace(target: ExpressionTarget): void {
    void target; // animals show how they feel with their bodies
  }

  setHover(amount: number): void {
    if (Math.abs(amount - this.hover) < 0.001) return;
    this.hover = amount;
    setOutlineHover(this.toon.outlines, amount);
  }

  lookAt(): void {
    // intentionally empty: its presence turns the head-gaze layer on
  }

  update(dt: number): void {
    void dt;
    const i = this.morph?.dict.blink;
    if (this.morph && i !== undefined && this.morph.mesh.morphTargetInfluences) {
      this.morph.mesh.morphTargetInfluences[i] = this.blink;
    }
  }

  dispose(): void {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.model);
    this.root.removeFromParent();
    disposeToon(this.toon);
    this.model.traverse((o) => {
      const mesh = o as Mesh & { skeleton?: { dispose(): void } };
      if (mesh.isMesh) mesh.geometry.dispose();
      mesh.skeleton?.dispose(); // its bone texture would otherwise stay on the GPU for good
    });
  }

  has(bone: AnimalBone): boolean {
    return this.bones.has(bone);
  }

  /** Every bone back to its rest rotation and position */
  resetToRest(): void {
    for (const b of this.bones.values()) {
      b.node.quaternion.copy(b.restQuat);
      b.node.position.copy(b.restPos);
    }
  }

  setBoneRotation(
    bone: AnimalBone,
    pitch: number,
    yaw = 0,
    roll = 0,
    base: Quaternion | null = null,
  ): void {
    const b = this.bones.get(bone);
    if (!b) return;
    _e.set(pitch, yaw, roll, 'YXZ');
    _q.setFromEuler(_e);
    // local = left * R * right * rest (right already holds H * P)
    _q2
      .copy(b.left)
      .multiply(_q)
      .multiply(b.right)
      .multiply(base ?? b.restQuat);
    b.node.quaternion.copy(_q2);
  }

  // Add a heading-frame rotation on top of whatever the bone currently has (the mixer's frame, a
  // nod, a gaze).
  addBoneRotation(bone: AnimalBone, pitch: number, yaw = 0, roll = 0): void {
    const b = this.bones.get(bone);
    if (!b) return;
    _e.set(pitch, yaw, roll, 'YXZ');
    _q.setFromEuler(_e);
    _q2.copy(b.left).multiply(_q).multiply(b.right).multiply(b.node.quaternion);
    b.node.quaternion.copy(_q2);
  }

  setBoneOffset(bone: AnimalBone, x: number, y: number, z: number): void {
    const b = this.bones.get(bone);
    if (!b) return;
    _v.set(x, y, z).multiplyScalar(this.unit / b.parentScale);
    // heading frame -> model frame -> the parent's local frame (left already holds inv(P) * inv(H))
    _v.applyQuaternion(b.left);
    b.node.position.copy(b.restPos).add(_v);
  }

  boneWorld(bone: AnimalBone, out: Vector3): Vector3 | null {
    const b = this.bones.get(bone);
    if (!b) return null;
    b.node.updateWorldMatrix(true, false);
    return b.node.getWorldPosition(out);
  }

  syncFootControllers(): void {
    if (this.footLinks === undefined) this.footLinks = this.findFootLinks();
    for (const link of this.footLinks) {
      link.girdle.updateWorldMatrix(true, false);
      link.ik.parent?.updateWorldMatrix(true, false);
      _m4
        .copy(link.girdle.matrixWorld)
        .multiply(link.offset)
        .premultiply(_m4b.copy(link.ik.parent?.matrixWorld ?? _m4b.identity()).invert());
      _m4.decompose(link.ik.position, link.ik.quaternion, link.ik.scale);
    }
  }

  private findFootLinks(): { ik: Object3D; girdle: Object3D; offset: Matrix4 }[] {
    const links: { ik: Object3D; girdle: Object3D; offset: Matrix4 }[] = [];
    let skin: SkinnedMesh | null = null;
    this.model.traverse((o) => {
      if (!skin && (o as SkinnedMesh).isSkinnedMesh) skin = o as SkinnedMesh;
    });
    const mesh = skin as SkinnedMesh | null;
    if (!mesh) return links;
    for (const leg of LEG_NAMES) {
      const girdle = this.bones.get(`leg${leg}_girdle` as AnimalBone)?.node;
      const ik = this.model.getObjectByName(`ik${leg}`);
      if (!girdle || !ik) continue;
      const g = mesh.skeleton.bones.indexOf(girdle as never);
      const i = mesh.skeleton.bones.indexOf(ik as never);
      if (g < 0 || i < 0) continue;
      const offset = mesh.skeleton.boneInverses[g]!.clone().multiply(
        mesh.skeleton.boneInverses[i]!.clone().invert(),
      );
      links.push({ ik, girdle, offset });
    }
    return links;
  }

  setRootPose(p: RootPose): void {
    this.tilt.position.set(p.x * this.height, p.y * this.height, p.z * this.height);
    this.tilt.rotation.set(p.pitch, 0, p.roll);
  }
}

const CLIP_ROLES: Readonly<Record<string, string>> = {
  idle: 'Idle',
  walk: 'Walk',
  run: 'Run',
  jump: 'Jump',
  death: 'Death',
};

export function nodesByNumber(gltf: GLTF): Map<number, Object3D> {
  const byNumber = new Map<number, Object3D>();
  for (const [object, ref] of gltf.parser.associations) {
    if (typeof ref?.nodes === 'number' && (object as Object3D).isObject3D) {
      byNumber.set(ref.nodes, object as Object3D);
    }
  }
  return byNumber;
}

export function measureAnimal(
  gltf: GLTF,
  custom: CustomCharacterInfo,
  lookup: (name: string) => Object3D | null,
): AnimalExtras {
  const scene = gltf.scene;
  scene.updateMatrixWorld(true);
  scene.traverse((o) => {
    const skinned = o as SkinnedMesh;
    if (skinned.isSkinnedMesh) skinned.skeleton.update();
  });
  const box = new Box3().setFromObject(scene, true);
  if (box.isEmpty()) throw new Error('This animal has nothing to draw.');
  const feet: Vector3[] = [];
  for (const leg of LEG_NAMES) {
    const node = lookup(`leg${leg}_paw`) ?? lookup(`leg${leg}_lower`);
    if (node) feet.push(node.getWorldPosition(new Vector3()));
  }
  const cx =
    feet.length > 0 ? feet.reduce((s, p) => s + p.x, 0) / feet.length : (box.min.x + box.max.x) / 2;
  const cz =
    feet.length > 0 ? feet.reduce((s, p) => s + p.z, 0) / feet.length : (box.min.z + box.max.z) / 2;
  const ground = box.min.y;
  const height = Math.max(1e-3, box.max.y - ground);
  // forward in the file: the direction that the heading turn takes to +Z
  const yaw = ((((custom.faceYaw + custom.turn) % 360) + 540) % 360) - 180;
  const alpha = (yaw * Math.PI) / 180;
  const fx = -Math.sin(alpha);
  const fz = Math.cos(alpha);
  let maxAlong = 0;
  let minAlong = 0;
  for (const x of [box.min.x, box.max.x]) {
    for (const z of [box.min.z, box.max.z]) {
      const along = (x - cx) * fx + (z - cz) * fz;
      maxAlong = Math.max(maxAlong, along);
      minAlong = Math.min(minAlong, along);
    }
  }
  return {
    kind: 'quadruped',
    anchors: {
      nose: [fx * maxAlong, height * 0.8, fz * maxAlong],
      back: [0, height * 0.82, 0],
      headTop: height,
      bodyLength: Math.max(1e-3, (maxAlong - minAlong) * 0.85),
    },
    clips: {},
    center: [cx, ground, cz],
    faceYaw: yaw,
  };
}

export function findExtras(root: Object3D): AnimalExtras | null {
  let found: AnimalExtras | null = null;
  root.updateWorldMatrix(true, true);
  root.traverse((o) => {
    const raw = (o.userData as { crew?: unknown }).crew;
    if (found || raw === undefined) return;
    try {
      const parsed = (typeof raw === 'string' ? JSON.parse(raw) : raw) as AnimalExtras;
      if (parsed?.kind === 'quadruped') {
        const centre = _v
          .set(parsed.center[0], parsed.center[1], parsed.center[2])
          .applyMatrix4(o.matrixWorld);
        found = withNodeTransform(parsed, o.getWorldScale(new Vector3()).x, [
          centre.x,
          centre.y,
          centre.z,
        ]);
      }
    } catch {
      // ignore a malformed block; the caller reports the missing extras
    }
  });
  return found;
}

export function withNodeTransform(
  extras: AnimalExtras,
  scale: number,
  centre: [number, number, number],
): AnimalExtras {
  const moved = centre.some((v, i) => Math.abs(v - extras.center[i]!) > 1e-4);
  if (!Number.isFinite(scale) || scale <= 0 || (Math.abs(scale - 1) < 0.01 && !moved))
    return extras;
  const s = (v: [number, number, number]): [number, number, number] => [
    v[0] * scale,
    v[1] * scale,
    v[2] * scale,
  ];
  return {
    ...extras,
    center: centre,
    anchors: {
      nose: s(extras.anchors.nose),
      back: s(extras.anchors.back),
      headTop: extras.anchors.headTop * scale,
      bodyLength: extras.anchors.bodyLength * scale,
    },
  };
}
