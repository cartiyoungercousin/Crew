import { Box3, Group, Vector3, type Mesh, type Object3D, type SkinnedMesh } from 'three';
import { VRMHumanoid, type VRMHumanBoneName, type VRMHumanBones } from '@pixiv/three-vrm';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import type { CharacterDef, CustomCharacterInfo, ExpressionRole } from '@shared/character';
import type { CharacterRig } from './CharacterRig';
import { ExpressionBlender, type ExpressionTarget } from './expressions';
import { FingerRig } from './fingers';
import { disposeToon, setOutlineHover, toonModel, type ToonResult } from './glbToon';
import type { HandShape } from './pose';
import { LapCover } from './lapCover';
import { HEAD_BONE_FRACTION, STANDARD_CHARACTER_HEIGHT } from './scale';

export const UNIVERSAL_TO_VRM: Readonly<Record<string, VRMHumanBoneName>> = (() => {
  const out: Record<string, VRMHumanBoneName> = {
    pelvis: 'hips',
    spine_01: 'spine',
    spine_02: 'chest',
    spine_03: 'upperChest',
    neck_01: 'neck',
    Head: 'head',
  };
  for (const [s, side] of [
    ['l', 'left'],
    ['r', 'right'],
  ] as const) {
    out[`clavicle_${s}`] = `${side}Shoulder` as VRMHumanBoneName;
    out[`upperarm_${s}`] = `${side}UpperArm` as VRMHumanBoneName;
    out[`lowerarm_${s}`] = `${side}LowerArm` as VRMHumanBoneName;
    out[`hand_${s}`] = `${side}Hand` as VRMHumanBoneName;
    out[`thigh_${s}`] = `${side}UpperLeg` as VRMHumanBoneName;
    out[`calf_${s}`] = `${side}LowerLeg` as VRMHumanBoneName;
    out[`foot_${s}`] = `${side}Foot` as VRMHumanBoneName;
    out[`ball_${s}`] = `${side}Toes` as VRMHumanBoneName;
    out[`thumb_01_${s}`] = `${side}ThumbMetacarpal` as VRMHumanBoneName;
    out[`thumb_02_${s}`] = `${side}ThumbProximal` as VRMHumanBoneName;
    out[`thumb_03_${s}`] = `${side}ThumbDistal` as VRMHumanBoneName;
    for (const [f, vrm] of [
      ['index', 'Index'],
      ['middle', 'Middle'],
      ['ring', 'Ring'],
      ['pinky', 'Little'],
    ] as const) {
      out[`${f}_01_${s}`] = `${side}${vrm}Proximal` as VRMHumanBoneName;
      out[`${f}_02_${s}`] = `${side}${vrm}Intermediate` as VRMHumanBoneName;
      out[`${f}_03_${s}`] = `${side}${vrm}Distal` as VRMHumanBoneName;
    }
  }
  return out;
})();

export interface GlbHumanOptions {
  def?: CharacterDef | null;
  size?: number;
}

export interface GlbLoadStats {
  fileBytes: number;
  fetchMs: number;
  parseMs: number;
  totalMs: number;
  triangles: number;
  meshes: number;
  materials: number;
}

interface MorphMesh {
  mesh: Mesh;
  dict: Record<string, number>;
}

const _v = new Vector3();

/** The pose-driven, VRM-compatible rig of a universal-skeleton person */
export class GlbHumanRig implements CharacterRig {
  readonly bigHands = true;
  readonly root = new Group();
  height: number;
  scale: number;
  readonly flipXZ: boolean;
  readonly bubbleOffset: readonly [number, number, number];
  readonly boneRoot: Object3D;
  readonly humanoid: VRMHumanoid;
  readonly scene: Object3D;
  readonly stats: GlbLoadStats | null;

  private readonly toon: ToonResult;
  private readonly fingers: FingerRig;
  private readonly blender = new ExpressionBlender();
  private readonly eyes: MorphMesh | null;
  private readonly brows: MorphMesh | null;
  private readonly mouth: MorphMesh | null;
  private blink = 0;
  private mouthOpen = 0;
  private hover = 0;
  /** A custom person in a skirt or dress */
  private readonly lapCover: LapCover | null;
  private seatedTarget = 0;
  private seatedAmount = 0;

  constructor(gltf: GLTF, options: GlbHumanOptions = {}, stats: GlbLoadStats | null = null) {
    this.stats = stats;
    const def = options.def ?? null;
    this.scene = gltf.scene;

    // A person the user brought in (src/shared/customCharacter/)
    const custom = def?.custom ?? null;
    const turn = custom?.turn ?? 0;
    const sideways = turn === 90 || turn === 270;
    this.flipXZ = turn === 180;
    if (sideways) gltf.scene.rotation.y = (turn * Math.PI) / 180;
    gltf.scene.updateMatrixWorld(true);

    // The humanoid over the skeleton (the file is in a T-pose or an A-pose
    const raw =
      custom && Object.keys(custom.bones).length > 0
        ? rawFromCustom(gltf, custom)
        : rawFromNames(gltf.scene);
    gltf.scene.updateMatrixWorld(true);
    this.humanoid = new VRMHumanoid(raw, { autoUpdateHumanBones: true });
    this.boneRoot = this.humanoid.normalizedHumanBonesRoot;
    if (!sideways) gltf.scene.add(this.boneRoot);
    if (turn === 180) gltf.scene.rotation.y = Math.PI;
    // Where a custom model stands in its own file (measured, not moved
    const stance = custom ? measureStance(gltf.scene, raw) : null;
    this.lapCover = custom?.skirt ? new LapCover(custom.skirt) : null;
    if (this.lapCover) this.root.add(this.lapCover.group);

    gltf.scene.traverse((o) => {
      o.frustumCulled = false;
    });
    this.toon = toonModel(gltf.scene, undefined, { faithful: custom !== null });

    // Same size rule as a VRM: the head joint ends up at the standard fraction of the standing
    // height.
    const head = this.humanoid.getNormalizedBoneNode('head');
    gltf.scene.updateMatrixWorld(true);
    const headY = head ? head.getWorldPosition(_v).y : 1.5;
    const size = options.size ?? 1;
    const target = STANDARD_CHARACTER_HEIGHT * (def?.scale ?? 1) * size;
    this.scale = (target * HEAD_BONE_FRACTION) / Math.max(0.3, headY);
    this.height = target;
    // A bigger head reads better from the isometric camera (and keeps the face legible)
    const headScale = def?.headScale ?? 1;
    const rawHead = this.humanoid.getRawBoneNode('head');
    if (rawHead && headScale !== 1) rawHead.scale.setScalar(headScale);
    const box = new Box3().setFromObject(gltf.scene);
    const topAboveHead = Math.max(0.1, box.max.y - headY) * this.scale * headScale;
    const attach = def?.bubbleAttach ?? [0, 0, 0];
    this.bubbleOffset = [attach[0], attach[1] + Math.max(0, topAboveHead - 0.2), attach[2]];

    this.root.name = `GlbHumanRig:${def?.id ?? 'person'}`;
    this.root.scale.setScalar(this.scale);
    this.root.position.set(
      stance ? -stance.x * this.scale : 0,
      (def?.heightOffset ?? 0) - (stance ? stance.minY * this.scale : 0),
      stance ? -stance.z * this.scale : 0,
    );
    this.root.add(gltf.scene);
    if (sideways) this.root.add(this.boneRoot);

    this.fingers = new FingerRig(
      (name) => this.humanoid.getNormalizedBoneNode(name as VRMHumanBoneName) ?? null,
    );
    const morph = (pattern: RegExp): MorphMesh | null => {
      let found: MorphMesh | null = null;
      gltf.scene.traverse((o) => {
        const mesh = o as Mesh;
        if (found || !mesh.isMesh || !pattern.test(mesh.name) || !mesh.morphTargetDictionary)
          return;
        found = { mesh, dict: mesh.morphTargetDictionary };
      });
      return found;
    };
    this.eyes = morph(/^eyes?(\.\d+)?$/i);
    this.brows = morph(/^brows?(\.\d+)?$/i);
    this.mouth = morph(/^mouth(\.\d+)?$/i);
    this.blender.setTarget({ relaxed: 0.3 });
    this.blender.snap();
  }

  // What the desk-mode chibi code reads off a VRM (`rig.vrm.humanoid`), so a person is shaped by
  // the same code
  get vrm(): { humanoid: VRMHumanoid; scene: Object3D } {
    return { humanoid: this.humanoid, scene: this.scene };
  }

  getBone(name: VRMHumanBoneName): Object3D | null {
    return this.humanoid.getNormalizedBoneNode(name);
  }

  setFace(target: ExpressionTarget): void {
    this.blender.setTarget(target);
  }

  setBlink(amount: number): void {
    this.blink = amount;
  }

  setMouth(amount: number): void {
    this.mouthOpen = amount;
  }

  setFingers(left: HandShape, right: HandShape): void {
    this.fingers.set(left, right);
  }

  lookAt(): void {
    // intentionally empty (its presence turns the head-gaze layer on)
  }

  setHover(amount: number): void {
    if (Math.abs(amount - this.hover) < 0.001) return;
    this.hover = amount;
    setOutlineHover(this.toon.outlines, amount);
  }

  private set(m: MorphMesh | null, key: string, value: number): void {
    const i = m?.dict[key];
    if (m && i !== undefined && m.mesh.morphTargetInfluences) {
      m.mesh.morphTargetInfluences[i] = Math.min(1, Math.max(0, value));
    }
  }

  private expression(role: ExpressionRole): number {
    return this.blender.get(role);
  }

  setSeated(seated: boolean): void {
    this.seatedTarget = seated ? 1 : 0;
  }

  update(dt: number): void {
    this.blender.update(dt);
    const happy = this.expression('happy');
    const relaxed = this.expression('relaxed');
    const sad = this.expression('sad');
    const surprised = this.expression('surprised');
    const angry = this.expression('angry');
    this.set(this.eyes, 'blink', this.blink * this.blender.blinkRoom());
    this.set(this.eyes, 'happy', happy + relaxed * 0.28);
    this.set(this.eyes, 'sad', sad);
    this.set(this.eyes, 'surprised', surprised);
    this.set(this.eyes, 'angry', angry);
    this.set(this.brows, 'happy', happy + relaxed * 0.3);
    this.set(this.brows, 'sad', sad);
    this.set(this.brows, 'surprised', surprised);
    this.set(this.brows, 'angry', angry);
    this.set(this.mouth, 'smile', happy + relaxed * 0.55);
    this.set(this.mouth, 'sad', sad);
    this.set(this.mouth, 'open', Math.max(this.mouthOpen, surprised * 0.55));
    this.humanoid.update();
    this.updateLapCover(dt);
  }

  private updateLapCover(dt: number): void {
    if (!this.lapCover) return;
    const step = dt / 0.3;
    if (this.seatedAmount < this.seatedTarget)
      this.seatedAmount = Math.min(this.seatedTarget, this.seatedAmount + step);
    else if (this.seatedAmount > this.seatedTarget)
      this.seatedAmount = Math.max(this.seatedTarget, this.seatedAmount - step);
    const h = this.humanoid;
    const leg = (side: 'left' | 'right'): { hip: Vector3; knee: Vector3 } | null => {
      const hip = h.getRawBoneNode(`${side}UpperLeg`);
      const knee = h.getRawBoneNode(`${side}LowerLeg`);
      return hip && knee
        ? { hip: hip.getWorldPosition(new Vector3()), knee: knee.getWorldPosition(new Vector3()) }
        : null;
    };
    const left = leg('left');
    const right = leg('right');
    this.lapCover.update(
      this.seatedAmount > 0 && left && right ? [left, right] : [],
      this.height * 0.042,
      this.seatedAmount,
      this.root,
    );
  }

  dispose(): void {
    this.lapCover?.dispose();
    this.root.removeFromParent();
    disposeToon(this.toon);
    this.scene.traverse((o) => {
      const mesh = o as Mesh & { skeleton?: { dispose(): void } };
      if (mesh.isMesh) mesh.geometry.dispose();
      mesh.skeleton?.dispose(); // its bone texture would otherwise stay on the GPU for good
    });
  }
}

export async function parseGlb(buffer: ArrayBuffer): Promise<GLTF> {
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  return loader.parseAsync(buffer, '');
}

export function glbStats(
  gltf: GLTF,
  fileBytes: number,
  fetchMs: number,
  parseMs: number,
): GlbLoadStats {
  let triangles = 0;
  let meshes = 0;
  const materials = new Set<unknown>();
  gltf.scene.traverse((o) => {
    const mesh = o as Mesh;
    if (!mesh.isMesh) return;
    meshes++;
    const g = mesh.geometry;
    triangles += (g.index ? g.index.count : (g.attributes.position?.count ?? 0)) / 3;
    const m = mesh.material;
    for (const x of Array.isArray(m) ? m : [m]) materials.add(x);
  });
  return {
    fileBytes,
    fetchMs,
    parseMs,
    totalMs: fetchMs + parseMs,
    triangles: Math.round(triangles),
    meshes,
    materials: materials.size,
  };
}

function rawFromNames(scene: Object3D): VRMHumanBones {
  const raw = {} as unknown as VRMHumanBones;
  scene.traverse((o) => {
    const vrmName = UNIVERSAL_TO_VRM[o.name];
    if (vrmName) (raw as Record<string, { node: Object3D }>)[vrmName] = { node: o };
  });
  return raw;
}

const mirrored = (bone: string): string =>
  bone.startsWith('left')
    ? `right${bone.slice(4)}`
    : bone.startsWith('right')
      ? `left${bone.slice(5)}`
      : bone;

// The bones of a person the user imported
function rawFromCustom(gltf: GLTF, custom: CustomCharacterInfo): VRMHumanBones {
  const byNumber = new Map<number, Object3D>();
  for (const [object, ref] of gltf.parser.associations) {
    if (typeof ref?.nodes === 'number' && (object as Object3D).isObject3D)
      byNumber.set(ref.nodes, object as Object3D);
  }
  const raw = {} as unknown as VRMHumanBones;
  for (const [bone, index] of Object.entries(custom.bones)) {
    const node = byNumber.get(index);
    if (node)
      (raw as Record<string, { node: Object3D }>)[custom.swapSides ? mirrored(bone) : bone] = {
        node,
      };
  }
  return raw;
}

function measureStance(
  scene: Object3D,
  raw: VRMHumanBones,
): { x: number; z: number; minY: number } {
  scene.updateMatrixWorld(true);
  scene.traverse((o) => {
    const skinned = o as SkinnedMesh;
    if (skinned.isSkinnedMesh) skinned.skeleton.update();
  });
  const box = new Box3().setFromObject(scene, true);
  const minY = Number.isFinite(box.min.y) ? box.min.y : 0;
  const bones = [raw.leftFoot?.node, raw.rightFoot?.node].filter((n): n is Object3D => !!n);
  if (bones.length === 0 && raw.hips?.node) bones.push(raw.hips.node);
  const centre = new Vector3();
  const at = new Vector3();
  for (const f of bones) centre.add(f.getWorldPosition(at));
  if (bones.length > 0) centre.divideScalar(bones.length);
  return { x: centre.x, z: centre.z, minY };
}
