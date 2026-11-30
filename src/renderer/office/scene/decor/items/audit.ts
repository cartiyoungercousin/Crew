// A check of what a builder really made against what its shop row says (size, height, footing,
// glow, cost).

import { Box3, Group, Mesh, Vector3, type BufferGeometry, type Material, type Object3D } from 'three';
import type { OfficeItem } from '@shared/roomStyle/shopTypes';
import type { SlotKind } from '@shared/roomStyle/slots';

export const TOL = {
  footing: 0.02,
  /** The piece may stick out of its declared footprint by this much */
  overhang: 0.02,
  height: 0.04,
  touch: 0.012,
} as const;

export const MAX_TRIANGLES = 5000;
export const MAX_MATERIALS = 12;

export interface PieceReport {
  size: { w: number; d: number; h: number };
  // The centre of the footprint, from the origin.
  centre: { x: number; z: number };
  min: { x: number; y: number; z: number };
  triangles: number;
  materials: number;
  parts: number;
  glows: boolean;
  moves: boolean;
}

const triangles = (g: BufferGeometry): number =>
  (g.index ? g.index.count : (g.getAttribute('position')?.count ?? 0)) / 3;

function meshes(root: Object3D): Mesh[] {
  const out: Mesh[] = [];
  root.updateMatrixWorld(true);
  root.traverse((o) => {
    if ((o as Mesh).isMesh) out.push(o as Mesh);
  });
  return out;
}

// The exact box of a mesh in the world (its vertices, not the turned corners of its local box
const boxOf = (m: Mesh): Box3 => new Box3().setFromObject(m, true);

export function measure(group: Group, animates: boolean): PieceReport {
  const all = meshes(group);
  const whole = new Box3();
  const mats = new Set<Material>();
  let tris = 0;
  let glows = false;
  for (const m of all) {
    whole.union(boxOf(m));
    const material = Array.isArray(m.material) ? m.material : [m.material];
    for (const x of material) {
      mats.add(x);
      if ((x as Material).userData?.glow === true) glows = true;
    }
    tris += triangles(m.geometry);
  }
  const size = whole.getSize(new Vector3());
  const centre = whole.getCenter(new Vector3());
  return {
    size: { w: size.x, d: size.z, h: size.y },
    centre: { x: centre.x, z: centre.z },
    min: { x: whole.min.x, y: whole.min.y, z: whole.min.z },
    triangles: Math.round(tris),
    materials: mats.size,
    parts: all.length,
    glows,
    moves: animates,
  };
}

export function loosePartCount(group: Group): number {
  const boxes = meshes(group).map((m) => boxOf(m).expandByScalar(TOL.touch));
  if (boxes.length === 0) return 0;
  const seen = new Set<number>([0]);
  const queue = [0];
  while (queue.length > 0) {
    const i = queue.pop() as number;
    for (let j = 0; j < boxes.length; j++)
      if (!seen.has(j) && (boxes[i] as Box3).intersectsBox(boxes[j] as Box3)) {
        seen.add(j);
        queue.push(j);
      }
  }
  return boxes.length - seen.size;
}

export function auditPiece(
  item: OfficeItem,
  kind: SlotKind,
  group: Group,
  animates: boolean,
): string[] {
  const out: string[] = [];
  const r = measure(group, animates);
  const wall = kind === 'wall';
  const s = item.size;
  if (!s) {
    out.push('a built-in piece must say its floor size');
    return out;
  }
  // the footing: on the floor / surface at y = 0, or against the wall at z = 0
  if (wall) {
    if (Math.abs(r.min.z) > TOL.footing) out.push(`back is ${r.min.z.toFixed(3)} m off the wall (z = 0)`);
    if (Math.abs(r.min.y) > TOL.footing) out.push(`bottom is ${r.min.y.toFixed(3)} m from y = 0`);
  } else if (Math.abs(r.min.y) > TOL.footing) {
    out.push(`bottom is ${r.min.y.toFixed(3)} m from the surface (y = 0): it floats or sinks`);
  }
  // the height it says
  if (Math.abs(r.size.h - item.height) > Math.max(TOL.height, item.height * 0.1))
    out.push(`is ${r.size.h.toFixed(2)} m tall, the row says ${item.height}`);
  // the footprint it says
  if (r.size.w > s.w + 2 * TOL.overhang) out.push(`is ${r.size.w.toFixed(2)} m wide, the row says ${s.w}`);
  if (r.size.d > s.d + 2 * TOL.overhang) out.push(`is ${r.size.d.toFixed(2)} m deep, the row says ${s.d}`);
  if (Math.max(r.size.w, r.size.d) < Math.max(s.w, s.d) * 0.7)
    out.push(`is much smaller than its row (${r.size.w.toFixed(2)} x ${r.size.d.toFixed(2)} against ${s.w} x ${s.d})`);
  // centred (a floor piece turns about its middle; a flush one is pushed to its wall by its depth)
  if (wall) {
    if (Math.abs(r.centre.x) > 0.06 + s.w * 0.1) out.push(`is off centre along the wall by ${r.centre.x.toFixed(2)} m`);
  } else {
    if (Math.abs(r.centre.x) > 0.04 + s.w * 0.06) out.push(`is off centre in x by ${r.centre.x.toFixed(2)} m`);
    if (Math.abs(r.centre.z) > 0.04 + s.d * 0.06) out.push(`is off centre in z by ${r.centre.z.toFixed(2)} m`);
  }
  const loose = loosePartCount(group);
  if (loose > 0) out.push(`${loose} part(s) touch nothing (floating)`);
  if (r.triangles > MAX_TRIANGLES) out.push(`${r.triangles} triangles (the limit is ${MAX_TRIANGLES})`);
  if (r.materials > MAX_MATERIALS) out.push(`${r.materials} materials (the limit is ${MAX_MATERIALS})`);
  if (item.light && !r.glows) out.push('says it gives light but has no glow() part');
  if (!item.light && r.glows) out.push('has a glow() part but the row has no `light`');
  if ((item.moves === true) !== animates) out.push(item.moves ? 'says it moves but has no animate' : 'has an animate but the row does not say `moves`');
  return out;
}
