// What an animal's legs look like at rest, measured from the real skeleton and skin

import { Mesh, Vector3, type Object3D, type SkinnedMesh } from 'three';
import type { AnimalRig } from './AnimalRig';

export type LegName = 'FL' | 'FR' | 'BL' | 'BR';
export const LEG_ORDER: readonly LegName[] = ['FL', 'FR', 'BL', 'BR'];

export interface LegPoint {
  y: number;
  z: number;
}

export interface LegGeometry {
  leg: LegName;
  style: 'jointed' | 'girdle';
  /** Where the leg swings from: the hip joint (jointed) or the girdle bone (girdle) */
  pivot: LegPoint;
  knee: LegPoint | null;
  ankle: LegPoint | null;
  /** The middle of the sole */
  sole: LegPoint & { x: number };
  contact: readonly LegPoint[];
}

export type LegTable = Readonly<Record<LegName, LegGeometry>>;

const NAME_PATTERN = /^(?:leg(FL|FR|BL|BR)_(?:girdle|upper|lower|paw)|ik(FL|FR|BL|BR))$/;

export interface LegOwnership {
  mesh: SkinnedMesh;
  owner: Int8Array;
}

export function skinnedMeshesOf(rig: Pick<AnimalRig, 'model'>): SkinnedMesh[] {
  const meshes: SkinnedMesh[] = [];
  rig.model.traverse((o) => {
    if ((o as SkinnedMesh).isSkinnedMesh) meshes.push(o as SkinnedMesh);
  });
  return meshes;
}

export function legOwnership(rig: Pick<AnimalRig, 'model'>): LegOwnership[] {
  const out: LegOwnership[] = [];
  for (const mesh of skinnedMeshesOf(rig)) {
    const skin = mesh.geometry.getAttribute('skinIndex');
    const weight = mesh.geometry.getAttribute('skinWeight');
    if (!skin || !weight) continue;
    const names = mesh.skeleton.bones.map((b) => b.name);
    const owner = new Int8Array(skin.count).fill(-1);
    for (let i = 0; i < skin.count; i++) {
      const total = [0, 0, 0, 0];
      for (let c = 0; c < 4; c++) {
        const m = NAME_PATTERN.exec(names[skin.getComponent(i, c)] ?? '');
        if (!m) continue;
        total[LEG_ORDER.indexOf((m[1] ?? m[2]) as LegName)]! += weight.getComponent(i, c);
      }
      let best = -1;
      let bestW = 0.5;
      for (let l = 0; l < 4; l++)
        if (total[l]! > bestW) {
          best = l;
          bestW = total[l]!;
        }
      owner[i] = best;
    }
    out.push({ mesh, owner });
  }
  return out;
}

// A vertex as the skeleton poses it now, in world space.
export function posedVertex(mesh: SkinnedMesh, index: number, out: Vector3): Vector3 {
  mesh.getVertexPosition(index, out);
  return out.applyMatrix4(mesh.matrixWorld);
}

/** A vertex in the model's bind pose (before the skeleton), in world space */
export function boundVertex(mesh: SkinnedMesh, index: number, out: Vector3): Vector3 {
  Mesh.prototype.getVertexPosition.call(mesh, index, out);
  return out.applyMatrix4(mesh.matrixWorld);
}

export function soleVertices(
  owners: readonly LegOwnership[],
): Record<LegName, { mesh: SkinnedMesh; index: number }[]> {
  const out: Record<LegName, { mesh: SkinnedMesh; index: number }[]> = {
    FL: [],
    FR: [],
    BL: [],
    BR: [],
  };
  const v = new Vector3();
  for (let l = 0; l < 4; l++) {
    const mine: { mesh: SkinnedMesh; index: number; y: number }[] = [];
    for (const { mesh, owner } of owners)
      for (let i = 0; i < owner.length; i++)
        if (owner[i] === l) mine.push({ mesh, index: i, y: boundVertex(mesh, i, v).y });
    mine.sort((a, b) => a.y - b.y);
    const take = Math.max(12, Math.round(mine.length * 0.25));
    for (const m of mine.slice(0, take)) out[LEG_ORDER[l]!].push({ mesh: m.mesh, index: m.index });
  }
  return out;
}

export function solePointOf(
  sole: readonly { mesh: SkinnedMesh; index: number }[],
  out: Vector3,
): Vector3 {
  const v = new Vector3();
  out.set(0, 0, 0);
  for (const s of sole) out.add(posedVertex(s.mesh, s.index, v));
  return out.divideScalar(Math.max(1, sole.length));
}

export function soleHeight(sole: readonly { mesh: SkinnedMesh; index: number }[]): number {
  const v = new Vector3();
  let lowest = Infinity;
  for (const s of sole) lowest = Math.min(lowest, posedVertex(s.mesh, s.index, v).y);
  return lowest;
}

const cache = new WeakMap<object, LegTable>();

export function measureLegs(rig: AnimalRig): LegTable | null {
  const hit = cache.get(rig);
  if (hit) return hit;
  rig.resetToRest();
  rig.root.updateMatrixWorld(true);
  rig.root.traverse((o) => {
    const skinned = o as SkinnedMesh;
    if (skinned.isSkinnedMesh) skinned.skeleton.update();
  });
  const soles = soleVertices(legOwnership(rig));
  const world = new Vector3();
  const local = (node: Object3D | undefined): LegPoint | null => {
    if (!node) return null;
    node.getWorldPosition(world);
    rig.root.worldToLocal(world);
    return { y: world.y, z: world.z };
  };
  const table = {} as Record<LegName, LegGeometry>;
  const p = new Vector3();
  for (const leg of LEG_ORDER) {
    if (soles[leg].length === 0) return null;
    const bone = (part: string): Object3D | undefined =>
      rig.bones.get(`leg${leg}_${part}` as never)?.node;
    const girdle = bone('girdle');
    const upper = bone('upper');
    const paw = bone('paw');
    const girdleStyle = !!girdle && !paw;
    solePointOf(soles[leg], p);
    rig.root.worldToLocal(p);
    const contact: LegPoint[] = soles[leg].map((sv) => {
      posedVertex(sv.mesh, sv.index, world);
      rig.root.worldToLocal(world);
      return { y: world.y, z: world.z };
    });
    const pivot = local(girdleStyle ? girdle : upper);
    if (!pivot) return null;
    table[leg] = {
      leg,
      style: girdleStyle ? 'girdle' : 'jointed',
      pivot,
      knee: girdleStyle ? null : local(bone('lower')),
      ankle: girdleStyle ? null : local(paw),
      sole: { x: p.x, y: p.y, z: p.z },
      contact,
    };
  }
  cache.set(rig, table);
  return table;
}
