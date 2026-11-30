// Which kit piece is seen when two lie in one plane.

import { BufferAttribute, Matrix4, Vector3, type BufferGeometry } from 'three';
import { moduleInfo } from './moduleIndex';

export const LIFT = 0.002;

const KIND_RANK: Readonly<Record<string, number>> = {
  // openings over the walls they stand in
  door: 1,
  window: 1,
  garage: 1,
  arch: 1,
  deck: 1,
  // corners over the wall ends, the coping over the pool deck
  corner: 2,
  post: 2,
  basin: 2,
  // bands and piers round a storey
  plinth: 3,
  pier: 3,
  podium: 3,
  parapet: 3,
  ledge: 3,
  cornice: 4,
  shopfront: 4,
  // what is fixed to the outside, or stands on a roof or a porch
  portal: 5,
  attach: 5,
  stoop: 5,
  awning: 5,
  canopy: 5,
  balcony: 5,
  juliet: 5,
  roofprop: 5,
  roofGear: 5,
  planter: 6,
};
const KEY_RANK: readonly [RegExp, number][] = [
  [/\/plantPot[A-Z]$/, 1],
  [/\/glassRail\d+$/, 1],
  [/\/railPost$/, 0],
];

const RUNS = new Set([
  'door',
  'window',
  'garage',
  'arch',
  'deck',
  'basin',
  'plinth',
  'podium',
  'parapet',
  'ledge',
  'cornice',
  'shopfront',
]);

const UPRIGHT = new Set(['corner', 'post', 'pier']);

function isRun(key: string): boolean {
  if (/Corner$/.test(key)) return false;
  return RUNS.has(moduleInfo(key)?.kind ?? '') || /\/clad[A-Z]|^castle\/glassRail/.test(key);
}

export function layerRank(key: string): number {
  const own = KEY_RANK.find(([re]) => re.test(key));
  if (own) return own[1];
  const rank = KIND_RANK[moduleInfo(key)?.kind ?? ''] ?? 0;
  return /[a-z]Corner$/.test(key) ? rank + 1 : rank;
}

export interface Liftable {
  geometry: BufferGeometry;
  matrix: Matrix4;
}

const cellOf = (p: Vector3): string =>
  `${Math.round(p.x * 5000)},${Math.round(p.y * 5000)},${Math.round(p.z * 5000)}`;

function offsetOf(own: Vector3, normals: readonly Vector3[], d: number): Vector3 {
  const o = new Vector3();
  const flat = normals.filter((n) => n.dot(own) > -0.95);
  for (let round = 0; round < 12; round++) for (const n of flat) o.addScaledVector(n, d - n.dot(o));
  return o.length() > d * 2 ? o.setLength(d * 2) : o;
}

export function liftParts<T extends Liftable>(
  key: string,
  parts: readonly T[],
  onNew?: (g: BufferGeometry) => void,
): T[] {
  const rank = layerRank(key);
  if (rank === 0 || parts.length === 0) return [...parts];
  const run = isRun(key);
  const upright = UPRIGHT.has(moduleInfo(key)?.kind ?? '');
  // every corner's face normals, in the module's frame, over all the parts (a box in two colours
  // moves as one)
  const spots = parts.map((part) => {
    const pos = part.geometry.getAttribute('position');
    return Array.from({ length: pos.count }, (_, i) =>
      new Vector3().fromBufferAttribute(pos, i).applyMatrix4(part.matrix),
    );
  });
  let x0 = Infinity;
  let x1 = -Infinity;
  for (const p of spots.flat()) {
    x0 = Math.min(x0, p.x);
    x1 = Math.max(x1, p.x);
  }
  const at = new Map<string, Vector3[]>();
  const e1 = new Vector3();
  const e2 = new Vector3();
  const owns = spots.map((pts) => pts.map((): Vector3 | null => null));
  parts.forEach((part, k) => {
    const pts = spots[k] as Vector3[];
    const own = owns[k] as (Vector3 | null)[];
    const index = part.geometry.getIndex();
    const count = index ? index.count : pts.length;
    for (let i = 0; i + 2 < count; i += 3) {
      const tri = [0, 1, 2].map((j) => pts[index ? index.getX(i + j) : i + j] as Vector3) as [
        Vector3,
        Vector3,
        Vector3,
      ];
      const n = new Vector3().crossVectors(
        e1.subVectors(tri[1], tri[0]),
        e2.subVectors(tri[2], tri[0]),
      );
      if (n.length() < 1e-9) continue;
      n.normalize();
      if (upright && Math.abs(n.y) > 0.99) continue;
      // the end of a run: it meets the next piece there
      if (run && Math.abs(n.x) > 0.99 && Math.min(tri[0].x - x0, x1 - tri[0].x) < 0.002) continue;
      for (let j = 0; j < 3; j++) own[index ? index.getX(i + j) : i + j] ??= n;
      for (const p of tri) {
        const cell = cellOf(p);
        const list = at.get(cell);
        if (!list) at.set(cell, [n]);
        else if (!list.some((m) => m.dot(n) > 0.995)) list.push(n);
      }
    }
  });
  return parts.map((part, k) => {
    const back = part.matrix.clone().invert();
    const pts = spots[k] as Vector3[];
    const out = new Float32Array(pts.length * 3);
    const p = new Vector3();
    pts.forEach((q, i) => {
      p.copy(q);
      const normals = at.get(cellOf(q));
      // (a vertex only on the end of a run still follows the sides it meets there)
      const own = owns[k]?.[i] ?? normals?.[0];
      if (normals && own) p.add(offsetOf(own, normals, rank * LIFT));
      p.applyMatrix4(back).toArray(out, i * 3);
    });
    const geometry = part.geometry.clone();
    geometry.setAttribute('position', new BufferAttribute(out, 3));
    geometry.boundingBox = null;
    geometry.boundingSphere = null;
    onNew?.(geometry);
    return { ...part, geometry };
  });
}
