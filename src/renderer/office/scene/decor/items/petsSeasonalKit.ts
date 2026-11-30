// Shared helpers of the pets and seasonal pieces

import { Box3, Group, Mesh, TorusGeometry, type BufferGeometry, type Material, type Object3D } from 'three';
import type { SlotKind } from '@shared/roomStyle/slots';
import { ball, cyl, ellipsoid, toonMaterial } from './kit';

type Paint = string | number | Material;

const cache = new Map<string, BufferGeometry>();
function cached(key: string, make: () => BufferGeometry): BufferGeometry {
  let g = cache.get(key);
  if (!g) {
    g = make();
    g.userData.crewKeep = true;
    cache.set(key, g);
  }
  return g;
}

export function pick<T>(list: readonly T[], i: number): T {
  return list[((i % list.length) + list.length) % list.length] as T;
}

export function band(
  p: Object3D,
  R: number,
  r: number,
  color: Paint,
  x: number,
  y: number,
  z: number,
  rx = Math.PI / 2,
  ry = 0,
  rz = 0,
  arc = Math.PI * 2,
): Mesh {
  const radial = Math.max(8, Math.round((arc / (Math.PI * 2)) * 20));
  const g = cached(`pb${R}|${r}|${arc}`, () => new TorusGeometry(R, r, 5, radial, arc));
  const m = new Mesh(g, typeof color === 'object' ? color : toonMaterial(color));
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  m.castShadow = true;
  m.receiveShadow = true;
  p.add(m);
  return m;
}

export function disc(p: Object3D, r: number, thick: number, color: Paint, x: number, y: number, z: number, seg = 12): Mesh {
  const m = cyl(p, r, r, thick, color, x, y, z, seg);
  m.rotation.x = Math.PI / 2;
  return m;
}

export function barX(p: Object3D, r: number, len: number, color: Paint, x: number, y: number, z: number, seg = 10): Mesh {
  const m = cyl(p, r, r, len, color, x, y, z, seg);
  m.rotation.z = Math.PI / 2;
  return m;
}

export function barZ(p: Object3D, r: number, len: number, color: Paint, x: number, y: number, z: number, seg = 10): Mesh {
  const m = cyl(p, r, r, len, color, x, y, z, seg);
  m.rotation.x = Math.PI / 2;
  return m;
}

export function flatLeaf(
  p: Object3D,
  len: number,
  wid: number,
  color: Paint,
  x: number,
  y: number,
  z: number,
  angle: number,
  tilt = 0,
  seg = 6,
): Group {
  const holder = new Group();
  holder.position.set(x, y, z);
  holder.rotation.order = 'ZXY';
  holder.rotation.set(tilt, 0, angle);
  p.add(holder);
  ellipsoid(holder, wid / 2, len / 2, Math.max(0.004, wid * 0.14), color, 0, len / 2, 0, seg);
  return holder;
}

export function bead(p: Object3D, r: number, color: Paint, x: number, y: number, z: number): Mesh {
  return ball(p, r, color, x, y, z, 6);
}

export function fit(root: Group, kind: SlotKind): Group {
  const outer = new Group();
  outer.name = root.name;
  outer.add(root);
  root.updateMatrixWorld(true);
  const box = new Box3().setFromObject(root, true);
  const cx = (box.min.x + box.max.x) / 2;
  const cz = (box.min.z + box.max.z) / 2;
  root.position.y -= box.min.y;
  root.position.x -= cx;
  root.position.z -= kind === 'wall' ? box.min.z : cz;
  return outer;
}

/** A hook in the wall: a brass plate flat on z = 0 and a knob; the cord ends at `HOOK_Z` */
export const HOOK_Z = 0.034;
export function wallHook(p: Object3D, x: number, y: number, color: Paint = '#B38B45'): void {
  disc(p, 0.024, 0.008, color, x, y, 0.004);
  ball(p, 0.015, color, x, y, 0.02, 8);
}

export type Pt = [number, number, number];

/** A cord hanging between two hooks */
export function sagLine(x0: number, y0: number, x1: number, y1: number, sag: number, z = HOOK_Z, n = 14) {
  const at = (t: number): Pt => [x0 + (x1 - x0) * t, y0 + (y1 - y0) * t - sag * 4 * t * (1 - t), z];
  const points: Pt[] = [];
  for (let i = 0; i <= n; i++) points.push(at(i / n));
  const slope = (t: number): number => (y1 - y0 - sag * 4 * (1 - 2 * t)) / (x1 - x0);
  return { points, at, slope };
}
