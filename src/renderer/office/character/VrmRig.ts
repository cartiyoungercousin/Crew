import { Box3, Color, Group, Vector3, type Mesh, type Object3D } from 'three';
import { VRMUtils, type VRM, type VRMHumanBoneName } from '@pixiv/three-vrm';
import { disposeKeepingPrograms } from './keepPrograms';
import type { CharacterDef, ExpressionRole } from '@shared/character';
import type { CharacterRig } from './CharacterRig';
import { ExpressionBlender, ROLES, type ExpressionTarget } from './expressions';
import { FingerRig } from './fingers';
import { buildModestyLayer, type ModestyLayer } from './modesty';
import type { HandShape } from './pose';
import { HEAD_BONE_FRACTION, STANDARD_CHARACTER_HEIGHT } from './scale';
import { LapCover, needsLapCover } from './lapCover';
import {
  applyDrape,
  estimateThighRadius,
  findSkirtChains,
  type DrapeBody,
  type SkirtChain,
} from './skirtDrape';
import { parseVrm, type VrmLoadOptions, type VrmLoadStats } from './vrmLoad';
import { summarizeVrmLicense, type LicenseSummary, type VrmMetaLike } from './vrmLicense';

export const OUTLINE_WIDTH = 0.012;
export const OUTLINE_COLOR = '#5A4636';
export const OUTLINE_HOVER_WIDTH = 0.02;
export const OUTLINE_HOVER_COLOR = '#FFFFFF';

export interface VrmRigOptions {
  def?: CharacterDef | null;
  // extra size multiplier (subagent minis).
  size?: number;
  stats?: VrmLoadStats | null;
  // No spring bones, no outline thickening: the cheap version used for minis.
  mini?: boolean;
}

const _v = new Vector3();
const _scale = new Vector3();

interface OutlineMaterial {
  outlineWidthFactor: number;
  outlineColorFactor: Color;
  isOutline?: boolean;
}

export class VrmRig implements CharacterRig {
  readonly root = new Group();
  height: number;
  scale: number;
  readonly flipXZ: boolean;
  readonly bubbleOffset: readonly [number, number, number];
  readonly stats: VrmLoadStats | null;
  readonly vrm: VRM;
  readonly boneRoot: Object3D;

  private readonly blender = new ExpressionBlender();
  private readonly expressionNames: Partial<Record<ExpressionRole, string>> = {};
  private blink = 0;
  private mouth = 0;
  private lookTarget: Vector3 | null = null;
  private readonly lookJitter = new Vector3();
  private lookNext = 0;
  private time = 0;
  private springsOn = true;
  private legCollision = true;
  private legColliders:
    | {
        joint: { colliderGroups: { colliders: { parent: Object3D | null }[] }[] };
        original: { colliders: { parent: Object3D | null }[] }[];
        without: { colliders: { parent: Object3D | null }[] }[];
      }[]
    | null = null;
  private readonly outlines: OutlineMaterial[] = [];
  private hover = 0;
  private readonly baseOutline = new Color(OUTLINE_COLOR);
  private readonly hoverOutline = new Color(OUTLINE_HOVER_COLOR);
  private readonly fingers: FingerRig;
  private readonly mini: boolean;
  private readonly skirt: SkirtChain[];
  // The legs and thigh size the seated drape is computed from (null without a skirt or without leg
  // bones)
  private readonly drapeBody: DrapeBody | null;
  private readonly thighRadiusLocal: number;
  private readonly lapCover: LapCover | null;
  private skirtJoints: unknown[] = [];
  private skirtDetached = false;
  readonly modesty: ModestyLayer | null;
  // Has skirt chains (see CharacterRig.skirted).
  get skirted(): boolean {
    return this.skirt.length > 0;
  }
  private seatedTarget = 0;
  private seatedAmount = 0;

  constructor(vrm: VRM, options: VrmRigOptions = {}) {
    this.vrm = vrm;
    this.boneRoot = vrm.humanoid.normalizedHumanBonesRoot;
    this.stats = options.stats ?? null;
    this.mini = options.mini ?? false;
    const def = options.def ?? null;
    // VRM 0.x faces -Z in the file; this turns it to +Z. Its normalized bones then have X/Z
    // flipped.
    VRMUtils.rotateVRM0(vrm);
    let flip = vrm.meta.metaVersion === '0';
    // A model the user brought in that faces the wrong way (the "Facing" fix)
    if (def?.custom?.turn === 180) {
      vrm.scene.rotation.y += Math.PI;
      flip = !flip;
    }
    this.flipXZ = flip;

    vrm.scene.traverse((o) => {
      o.frustumCulled = false; // skinned meshes have unreliable bounds
      const mesh = o as Mesh;
      if (mesh.isMesh) {
        mesh.castShadow = true;
        mesh.receiveShadow = false;
      }
    });
    vrm.scene.updateMatrixWorld(true);

    // Normalise by the head joint's height so hair, ahoge and cat ears do not change a model's
    // size.
    const head = vrm.humanoid.getNormalizedBoneNode('head');
    const headY = head ? head.getWorldPosition(_v).y : 1.4;
    const size = options.size ?? 1;
    const target = STANDARD_CHARACTER_HEIGHT * (def?.scale ?? 1) * size;
    this.scale = (target * HEAD_BONE_FRACTION) / Math.max(0.3, headY);
    this.height = target;

    // A bigger head reads better from the isometric camera (and is cute).
    const headScale = def?.headScale ?? 1;
    const rawHead = vrm.humanoid.getRawBoneNode('head');
    if (rawHead && headScale !== 1) rawHead.scale.setScalar(headScale);

    // Where bubbles attach: from the head joint up past the hair (measured), plus the definition's
    // offset
    const box = new Box3().setFromObject(vrm.scene);
    const topAboveHead = Math.max(0.1, box.max.y - headY) * this.scale * headScale;
    const attach = def?.bubbleAttach ?? [0, 0, 0];
    this.bubbleOffset = [attach[0], attach[1] + Math.max(0, topAboveHead - 0.2), attach[2]];

    this.root.name = `VrmRig:${def?.id ?? vrm.meta.metaVersion}`;
    this.root.scale.setScalar(this.scale);
    this.root.position.y = def?.heightOffset ?? 0;
    this.root.add(vrm.scene);

    this.skirt = findSkirtChains(vrm);
    this.thighRadiusLocal = this.skirt.length > 0 ? estimateThighRadius(vrm) : 0;
    const raw = (
      name: 'hips' | 'leftUpperLeg' | 'leftLowerLeg' | 'rightUpperLeg' | 'rightLowerLeg',
    ) => vrm.humanoid.getRawBoneNode(name);
    const hipsNode = raw('hips');
    const lh = raw('leftUpperLeg');
    const lk = raw('leftLowerLeg');
    const rh = raw('rightUpperLeg');
    const rk = raw('rightLowerLeg');
    this.drapeBody =
      this.skirt.length > 0 && hipsNode && lh && lk && rh && rk
        ? {
            hips: hipsNode,
            leftHip: lh,
            leftKnee: lk,
            rightHip: rh,
            rightKnee: rk,
            thighRadius: 0,
          }
        : null;
    this.modesty = buildModestyLayer(vrm);
    this.lapCover = needsLapCover(this.skirt)
      ? new LapCover(this.modesty?.info.color ?? '#6b6b8f')
      : null;
    if (this.lapCover) this.root.add(this.lapCover.group);

    this.resolveExpressions(def);
    this.collectOutlines();
    this.setOutline(OUTLINE_WIDTH, OUTLINE_COLOR);

    this.fingers = new FingerRig(
      (name) => vrm.humanoid.getNormalizedBoneNode(name as VRMHumanBoneName) ?? null,
      this.flipXZ,
    );

    this.blender.setTarget({ relaxed: 0.3 });
    this.blender.snap();
  }

  getBone(name: VRMHumanBoneName): Object3D | null {
    return this.vrm.humanoid.getNormalizedBoneNode(name);
  }

  // Find each role's expression: the definition's name, then the VRM preset, then any name that
  // matches
  private resolveExpressions(def: CharacterDef | null): void {
    const manager = this.vrm.expressionManager;
    if (!manager) return;
    const names = Object.keys(manager.expressionMap);
    const lower = new Map(names.map((n) => [n.toLowerCase(), n]));
    for (const role of ROLES) {
      const wanted = def?.expressions?.[role] ?? role;
      const found = manager.expressionMap[wanted] ? wanted : lower.get(wanted.toLowerCase());
      if (found) this.expressionNames[role] = found;
    }
  }

  setFace(target: ExpressionTarget): void {
    this.blender.setTarget(target);
  }

  setBlink(amount: number): void {
    this.blink = amount;
  }

  setMouth(amount: number): void {
    this.mouth = amount;
  }

  private collectOutlines(): void {
    const seen = new Set<unknown>();
    this.vrm.scene.traverse((o) => {
      const material = (o as Mesh).material as unknown;
      const list = Array.isArray(material) ? material : material ? [material] : [];
      for (const m of list) {
        const mat = m as OutlineMaterial;
        if (mat && mat.isOutline && !seen.has(mat)) {
          seen.add(mat);
          this.outlines.push(mat);
        }
      }
    });
  }

  private setOutline(width: number, color: string | Color): void {
    for (const m of this.outlines) {
      m.outlineWidthFactor = width;
      m.outlineColorFactor.set(color as Color);
    }
  }

  setHover(amount: number): void {
    const k = Math.min(1, Math.max(0, amount));
    if (Math.abs(k - this.hover) < 0.001) return;
    this.hover = k;
    const width = OUTLINE_WIDTH + (OUTLINE_HOVER_WIDTH - OUTLINE_WIDTH) * k;
    const color = _hover.copy(this.baseOutline).lerp(this.hoverOutline, k);
    this.setOutline(width, color);
  }

  lookAt(world: Vector3 | null): void {
    if (world === null) {
      this.lookTarget = null;
      return;
    }
    this.lookTarget ??= new Vector3();
    this.lookTarget.copy(world);
  }

  setSpringsActive(on: boolean): void {
    this.springsOn = on;
  }

  setSeated(seated: boolean): void {
    this.seatedTarget = seated ? 1 : 0;
  }

  // 0..1 how far the skirt is draped right now (diagnostics and tests).
  get seatedDrape(): number {
    return this.seatedAmount;
  }

  private setSkirtSimulated(on: boolean): void {
    const manager = this.vrm.springBoneManager;
    if (!manager || this.skirt.length === 0) return;
    if (!on && !this.skirtDetached) {
      const names = new Set(this.skirt.flatMap((c) => c.bones));
      const joints = [...manager.joints].filter((j) => names.has(j.bone));
      this.skirtJoints = joints;
      for (const j of joints) manager.deleteJoint(j);
      this.skirtDetached = true;
    } else if (on && this.skirtDetached) {
      for (const j of this.skirtJoints as Parameters<typeof manager.addJoint>[0][]) {
        j.reset();
        manager.addJoint(j);
      }
      this.skirtJoints = [];
      this.skirtDetached = false;
    }
  }

  /** Skirt and thigh colliders: see CharacterRig.setLegCollision */
  setLegCollision(on: boolean): void {
    if (on === this.legCollision) return;
    this.legCollision = on;
    const manager = this.vrm.springBoneManager;
    if (!manager) return;
    if (!this.legColliders) {
      const legs = new Set<Object3D | null>(
        (['leftUpperLeg', 'rightUpperLeg', 'leftLowerLeg', 'rightLowerLeg'] as const).map((b) =>
          this.vrm.humanoid.getRawBoneNode(b),
        ),
      );
      this.legColliders = [];
      for (const joint of manager.joints) {
        const original = joint.colliderGroups;
        const without = original
          .map((g) => ({ colliders: g.colliders.filter((c) => !legs.has(c.parent)) }))
          .filter((g) => g.colliders.length > 0);
        this.legColliders.push({ joint, original, without });
      }
    }
    for (const { joint, original, without } of this.legColliders) {
      joint.colliderGroups = on ? original : without;
    }
  }

  setFingers(left: HandShape, right: HandShape): void {
    this.fingers.set(left, right);
  }

  update(dt: number): void {
    const vrm = this.vrm;
    this.time += dt;
    this.blender.update(dt);
    const manager = vrm.expressionManager;
    if (manager) {
      for (const role of ROLES) {
        const name = this.expressionNames[role];
        if (name) manager.setValue(name, this.blender.get(role));
      }
      manager.setValue('blink', this.blink * this.blender.blinkRoom());
      manager.setValue('aa', this.mouth);
    }

    // Eyes: toward the target with a tiny wandering offset, so nobody stares dead ahead
    if (vrm.lookAt) {
      if (this.lookTarget) {
        if (this.time >= this.lookNext) {
          this.lookNext = this.time + 0.8 + Math.random() * 2.4;
          this.lookJitter.set(
            (Math.random() - 0.5) * 0.5,
            (Math.random() - 0.5) * 0.25,
            (Math.random() - 0.5) * 0.5,
          );
        }
        _v.copy(this.lookTarget).add(this.lookJitter);
        vrm.lookAt.lookAt(_v);
      } else {
        vrm.lookAt.reset();
      }
    }

    // Same order as VRM.update, with the spring bones optional
    vrm.humanoid.update();
    vrm.lookAt?.update(dt);
    manager?.update();
    vrm.nodeConstraintManager?.update();
    if (this.springsOn && !this.mini) vrm.springBoneManager?.update(dt);
    this.updateSkirt(dt);
    vrm.materials?.forEach((m) => {
      (m as unknown as { update?: (d: number) => void }).update?.(dt);
    });
  }

  private updateSkirt(dt: number): void {
    if (this.skirt.length === 0) return;
    const step = dt / 0.3;
    if (this.seatedAmount < this.seatedTarget) {
      this.seatedAmount = Math.min(this.seatedTarget, this.seatedAmount + step);
    } else if (this.seatedAmount > this.seatedTarget) {
      this.seatedAmount = Math.max(this.seatedTarget, this.seatedAmount - step);
    }
    // Fully draped: no physics (the pose is written every frame).
    this.setSkirtSimulated(this.seatedAmount < 0.999 && this.springsOn && !this.mini);
    if (this.seatedAmount > 0) {
      const k = this.seatedAmount * this.seatedAmount * (3 - 2 * this.seatedAmount);
      if (this.drapeBody) {
        // world units: the estimate is in scene units, the model is scaled to the standard height
        this.drapeBody.thighRadius = this.thighRadiusLocal * this.vrm.scene.getWorldScale(_scale).x;
        applyDrape(this.skirt, this.seatedAmount >= 0.999 ? 1 : k, this.drapeBody);
      }
    }
    if (this.lapCover && this.drapeBody) {
      const b = this.drapeBody;
      this.lapCover.update(
        this.seatedAmount > 0
          ? [
              {
                hip: b.leftHip.getWorldPosition(new Vector3()),
                knee: b.leftKnee.getWorldPosition(new Vector3()),
              },
              {
                hip: b.rightHip.getWorldPosition(new Vector3()),
                knee: b.rightKnee.getWorldPosition(new Vector3()),
              },
            ]
          : [],
        this.thighRadiusLocal * this.vrm.scene.getWorldScale(_scale).x,
        this.seatedAmount,
        this.root,
      );
    }
  }

  dispose(): void {
    this.modesty?.dispose();
    this.lapCover?.dispose();
    this.root.removeFromParent();
    disposeKeepingPrograms(this.vrm.scene);
  }
}

const _hover = new Color();

export interface LoadedVrm {
  rig: VrmRig;
  license: LicenseSummary;
  stats: VrmLoadStats;
}

export interface LoadVrmOptions extends VrmLoadOptions {
  def?: CharacterDef | null;
  size?: number;
  mini?: boolean;
}

export async function loadVrm(
  data: Uint8Array | ArrayBuffer,
  options: LoadVrmOptions = {},
  fetchMs = 0,
): Promise<LoadedVrm> {
  const buffer =
    data instanceof ArrayBuffer
      ? data
      : (data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer);
  const { vrm, stats } = await parseVrm(buffer, options, fetchMs);
  const license = summarizeVrmLicense(vrm.meta as VrmMetaLike);
  const rig = new VrmRig(vrm, {
    def: options.def ?? null,
    size: options.size,
    mini: options.mini,
    stats,
  });
  return { rig, license, stats };
}
