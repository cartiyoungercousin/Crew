// The little toolkit the built-in ("proc:...") models are made from

import {
  BufferGeometry,
  CylinderGeometry,
  Group,
  Mesh,
  MeshToonMaterial,
  Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { toonGradient, toonMaterial } from '../style/toon';

export type Factory = () => {
  root: Group;
  procClips?: Record<string, (t: number) => void>;
  /** radius of the model's `wheel_*` nodes in its own units (they turn with the distance travelled) */
  wheelRadius?: number;
};

export const mat = (color: string): MeshToonMaterial => toonMaterial(color);

export function mesh(geometry: BufferGeometry, color: string): Mesh {
  const m = new Mesh(geometry, mat(color));
  m.userData.noAO = true;
  // a built-in model's geometry is its own (a glTF's is shared by every copy)
  m.userData.ownGeometry = true;
  return m;
}

export function merged(meshes: Mesh[], color: string): Mesh {
  const parts = meshes.map((m) => {
    m.updateMatrix();
    const g = m.geometry.clone().applyMatrix4(m.matrix);
    m.geometry.dispose();
    return g;
  });
  return mesh(mergeGeometries(parts, false)!, color);
}

const UP = new Vector3(0, 1, 0);
/** Scratch: the direction of the last limb stretched (the cyclist's knee solver reads it) */
export const limbDir = new Vector3();

/** Stand a unit-height cylinder (a limb, a string, a tube) between two points */
export function stretch(m: Mesh, a: Vector3, b: Vector3): void {
  limbDir.subVectors(b, a);
  const length = limbDir.length();
  m.position.copy(a).addScaledVector(limbDir, 0.5);
  m.scale.set(1, Math.max(1e-4, length), 1);
  m.quaternion.setFromUnitVectors(UP, limbDir.divideScalar(length || 1));
}

/** A thin round bar between two points (a string, a bike tube) */
export function bar(a: Vector3, b: Vector3, radius: number, color: string): Mesh {
  const m = new Mesh(new CylinderGeometry(radius, radius, 1, 6), mat(color));
  m.userData.noAO = true;
  m.userData.ownGeometry = true;
  stretch(m, a, b);
  return m;
}

let rotorMaterial: MeshToonMaterial | null = null;
export function rotorMaterialShared(): MeshToonMaterial {
  if (!rotorMaterial) {
    rotorMaterial = new MeshToonMaterial({
      color: '#8E8579',
      gradientMap: toonGradient(),
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
    });
  }
  return rotorMaterial;
}

export function rotorDisc(radius = 0.19): Mesh {
  const m = new Mesh(new CylinderGeometry(radius, radius, 0.01, 18), rotorMaterialShared());
  m.userData.noAO = true;
  m.userData.ownGeometry = true;
  return m;
}
