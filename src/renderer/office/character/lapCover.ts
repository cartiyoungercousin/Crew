// A fallback for a skirt whose bone rig cannot follow the seated drape (too few chains

import {
  CylinderGeometry,
  Group,
  Matrix4,
  Mesh,
  Quaternion,
  Vector3,
  type MeshToonMaterial,
  type Object3D,
} from 'three';
import { addOutline } from '../scene/style/outline';
import { toonMaterial } from '../scene/style/toon';
import type { SkirtChain } from './skirtDrape';

export const MIN_CHAINS = 4;

export function needsLapCover(chains: readonly Pick<SkirtChain, 'part'>[]): boolean {
  return (
    chains.length > 0 && (chains.length < MIN_CHAINS || !chains.some((c) => c.part === 'front'))
  );
}

export interface CoverPlacement {
  /** World position of the cloth's centre: over the middle of the thigh, a little above its axis */
  position: Vector3;
  // Turns the cloth's long axis (+Z) along the thigh.
  quaternion: Quaternion;
  length: number;
  radius: number;
}

export function lapCoverPlacement(
  hip: Vector3,
  knee: Vector3,
  thighRadius: number,
): CoverPlacement {
  const axis = knee.clone().sub(hip);
  const len = axis.length();
  const dir = len > 1e-9 ? axis.clone().divideScalar(len) : new Vector3(0, 0, 1);
  const radius = thighRadius * 1.1;
  const position = hip
    .clone()
    .addScaledVector(dir, len * 0.5)
    .add(new Vector3(0, radius * 0.35, 0));
  const quaternion = new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), dir);
  // from just in front of the hip joint to the knee
  return { position, quaternion, length: len * 0.5 * 1.04, radius };
}

const _m = new Matrix4();
const _inv = new Matrix4();
const _s = new Vector3();

/** The two cloths of one character. Parent them to the rig root; `update` places them every frame. */
export class LapCover {
  readonly group = new Group();
  private readonly meshes: Mesh[];
  private readonly material: MeshToonMaterial;

  constructor(color: string) {
    this.group.name = 'LapCover';
    this.material = toonMaterial(color);
    // a flattened cylinder: long along +Z, wide across, shallow in height
    const geo = new CylinderGeometry(1, 1, 2, 14, 1);
    geo.rotateX(Math.PI / 2);
    this.meshes = [0, 1].map(() => {
      const mesh = new Mesh(geo, this.material);
      mesh.matrixAutoUpdate = false;
      mesh.visible = false;
      mesh.castShadow = true;
      this.group.add(mesh);
      return mesh;
    });
    addOutline(this.group, 0.006);
  }

  update(
    legs: readonly { hip: Vector3; knee: Vector3 }[],
    thighRadius: number,
    amount: number,
    parent: Object3D,
  ): void {
    parent.updateWorldMatrix(true, false);
    _inv.copy(parent.matrixWorld).invert();
    this.meshes.forEach((mesh, i) => {
      const leg = legs[i];
      mesh.visible = amount > 0.02 && !!leg;
      if (!mesh.visible || !leg) return;
      const p = lapCoverPlacement(leg.hip, leg.knee, thighRadius);
      const grow = Math.min(1, amount);
      _m.compose(
        p.position,
        p.quaternion,
        _s.set(p.radius * grow, p.radius * 0.45 * grow, p.length * grow),
      );
      mesh.matrix.copy(_inv).multiply(_m);
      mesh.matrixWorldNeedsUpdate = true;
    });
  }

  dispose(): void {
    this.group.removeFromParent();
    this.meshes[0]?.geometry.dispose();
  }
}
