import { Quaternion, Vector3, type Material, type Mesh, type Object3D } from 'three';
import { cyl, ring, toonMaterial, type ItemMotion } from './kit';

export type V3 = readonly [number, number, number];
type Paint = string | Material;

const UP = new Vector3(0, 1, 0);
const FRONT = new Vector3(0, 0, 1);
const mm = (v: number): number => Math.round(v * 1000) / 1000;

// A (tapering) round rod from a to b: radius rA at a, rB at b.
export function rod(p: Object3D, a: V3, b: V3, rA: number, rB: number, color: Paint, seg = 8): Mesh {
  const dir = new Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const len = Math.max(0.002, dir.length());
  dir.normalize();
  const m = cyl(p, rB, rA, mm(len), color, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2, seg);
  m.quaternion.copy(new Quaternion().setFromUnitVectors(UP, dir));
  return m;
}

/** A ring of radius R (tube r) centred at c, its axis along dir */
export function ringAlong(p: Object3D, R: number, r: number, color: Paint, c: V3, dir: V3): Mesh {
  const m = ring(p, R, r, color, c[0], c[1], c[2]);
  m.quaternion.copy(new Quaternion().setFromUnitVectors(FRONT, new Vector3(dir[0], dir[1], dir[2]).normalize()));
  return m;
}

export function bandAlong(p: Object3D, R: number, w: number, color: Paint, c: V3, dir: V3, seg = 14): Mesh {
  const m = cyl(p, R, R, w, color, c[0], c[1], c[2], seg);
  m.quaternion.copy(new Quaternion().setFromUnitVectors(UP, new Vector3(dir[0], dir[1], dir[2]).normalize()));
  return m;
}

export function glassMaterial(color: string, opacity = 0.3): Material {
  const m = toonMaterial(color).clone();
  m.transparent = true;
  m.opacity = opacity;
  m.depthWrite = false;
  return m;
}

export const calm = (motion: ItemMotion): number => (motion === 'full' ? 1 : motion === 'lean' ? 0.5 : 0);

export const yawed = (x: number, z: number, yaw: number): [number, number] => [
  x * Math.cos(yaw) + z * Math.sin(yaw),
  -x * Math.sin(yaw) + z * Math.cos(yaw),
];
