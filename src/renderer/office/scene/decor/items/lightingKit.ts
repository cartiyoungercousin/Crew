// Small shared helpers for the lighting family

import { CylinderGeometry, Mesh, Quaternion, Vector3, type BufferGeometry, type Material, type Object3D } from 'three';
import { ball, cyl, ellipsoid, glow, mix, toonMaterial, tube } from './kit';

type Paint = string | Material;
const materialOf = (c: Paint): Material => (typeof c === 'string' ? toonMaterial(c) : c);

const cache = new Map<string, BufferGeometry>();

export function halfPipe(p: Object3D, r: number, len: number, color: Paint, x: number, y: number, z: number): Mesh {
  const key = `hp${r}|${len}`;
  let g = cache.get(key);
  if (!g) {
    g = new CylinderGeometry(r, r, len, 24, 1, false, 0, Math.PI);
    g.rotateZ(Math.PI / 2);
    g.userData.crewKeep = true;
    cache.set(key, g);
  }
  const m = new Mesh(g, materialOf(color));
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  p.add(m);
  return m;
}

export function zcyl(
  p: Object3D,
  rTop: number,
  rBottom: number,
  len: number,
  color: Paint,
  x: number,
  y: number,
  z: number,
  segments = 14,
): Mesh {
  const m = cyl(p, rTop, rBottom, len, color, x, y, z, segments);
  m.rotation.x = Math.PI / 2;
  return m;
}

export const lit = (base: string, k = 0.5): string => mix(base, '#FFAE55', k);

export function patch(
  p: Object3D,
  R: number,
  c: readonly [number, number, number],
  n: readonly [number, number, number],
  rx: number,
  thick: number,
  color: Paint,
): Mesh {
  const dir = new Vector3(n[0], n[1], n[2]).normalize();
  const m = ellipsoid(p, rx, thick, rx, color, c[0] + dir.x * (R - thick * 0.4), c[1] + dir.y * (R - thick * 0.4), c[2] + dir.z * (R - thick * 0.4), 10);
  m.quaternion.copy(new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), dir));
  return m;
}

export function lantern(
  p: Object3D,
  rx: number,
  ry: number,
  color: string,
  rib: string,
  cap: string,
  cx: number,
  cy: number,
  cz: number,
  ribs = 7,
): number {
  ellipsoid(p, rx, ry, rx, glow(color), cx, cy, cz, 16);
  for (let i = 0; i < ribs; i++) {
    const lat = -1.12 + (i * 2.24) / (ribs - 1);
    const rr = rx * Math.cos(lat) + 0.003;
    cyl(p, rr, rr, 0.008, rib, cx, cy + ry * Math.sin(lat), cz, 16);
  }
  const capR = rx * 0.34;
  cyl(p, capR, capR * 1.15, 0.016, cap, cx, cy + ry - 0.003, cz, 12);
  cyl(p, capR * 1.15, capR, 0.016, cap, cx, cy - ry + 0.003, cz, 12);
  return cy + ry + 0.005;
}

export function polyTube(
  p: Object3D,
  pts: readonly (readonly [number, number])[],
  z: number,
  r: number,
  color: Paint,
  closed = false,
): void {
  const n = pts.length;
  const last = closed ? n : n - 1;
  for (let i = 0; i < last; i++) {
    const a = pts[i] as readonly [number, number];
    const b = pts[(i + 1) % n] as readonly [number, number];
    tube(p, [[a[0], a[1], z], [b[0], b[1], z]], r, color, 2);
  }
  for (let i = 0; i < n; i++) {
    const a = pts[i] as readonly [number, number];
    if (!closed && (i === 0 || i === n - 1)) continue;
    ball(p, r, color, a[0], a[1], z, 8);
  }
}
