// Helpers for the wall pieces (wallArt.ts)

import {
  BufferGeometry,
  CatmullRomCurve3,
  CylinderGeometry,
  ExtrudeGeometry,
  Mesh,
  Shape,
  Vector2,
  Vector3,
  type Material,
  type Object3D,
} from 'three';
import { box, toonMaterial } from './kit';

type Paint = string | number | Material;
export type Pt = readonly [number, number];

const cache = new Map<string, BufferGeometry>();
function keep<T extends BufferGeometry>(key: string, make: () => T): T {
  let g = cache.get(key) as T | undefined;
  if (!g) {
    g = make();
    g.userData.crewKeep = true;
    cache.set(key, g);
  }
  return g;
}

function put(p: Object3D, g: BufferGeometry, color: Paint, x: number, y: number, z: number): Mesh {
  const m = new Mesh(g, typeof color === 'string' || typeof color === 'number' ? toonMaterial(color) : color);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  p.add(m);
  return m;
}

const round = (n: number): number => Math.round(n * 10000) / 10000;

function outline(points: readonly Pt[], smooth: boolean): Pt[] {
  if (!smooth) return points.map((q) => [q[0], q[1]] as const);
  const curve = new CatmullRomCurve3(
    points.map(([x, y]) => new Vector3(x, y, 0)),
    true,
    'catmullrom',
    0.5,
  );
  const out = curve.getPoints(points.length * 6).map((v) => [round(v.x), round(v.y)] as const);
  out.pop();
  return out;
}

export function slab(
  p: Object3D,
  points: readonly Pt[],
  depth: number,
  color: Paint,
  x: number,
  y: number,
  z: number,
  smooth = false,
  hole?: readonly Pt[],
): Mesh {
  const key = `slab${depth}|${smooth}|${points.join(';')}|${hole ? hole.join(';') : ''}`;
  const g = keep(key, () => {
    const shape = new Shape(outline(points, smooth).map(([a, b]) => new Vector2(a, b)));
    if (hole) shape.holes.push(new Shape(outline(hole, false).map(([a, b]) => new Vector2(a, b))));
    const geo = new ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 1 });
    geo.clearGroups();
    return geo;
  });
  return put(p, g, color, x, y, z);
}

export function archPoints(w: number, h: number, y0 = 0, steps = 14): Pt[] {
  const r = w / 2;
  const out: Pt[] = [
    [-r, y0],
    [r, y0],
  ];
  const spring = y0 + h - r;
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * Math.PI;
    out.push([round(r * Math.cos(a)), round(spring + r * Math.sin(a))]);
  }
  return out;
}

/** A half disc standing on y = 0 (a hill, a rainbow band): `rx` wide, `ry` high */
export function hillPoints(rx: number, ry: number, steps = 12): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * Math.PI;
    out.push([round(rx * Math.cos(a)), round(ry * Math.sin(a))]);
  }
  return out;
}

export function ngon(r: number, n: number, rotate = 0): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const a = rotate + (i / n) * Math.PI * 2;
    out.push([round(r * Math.cos(a)), round(r * Math.sin(a))]);
  }
  return out;
}

export function disc(
  p: Object3D,
  r: number,
  thick: number,
  color: Paint,
  x: number,
  y: number,
  z: number,
  seg = 28,
): Mesh {
  return put(
    p,
    keep(`disc${r}|${thick}|${seg}`, () => new CylinderGeometry(r, r, thick, seg).rotateX(Math.PI / 2)),
    color,
    x,
    y,
    z,
  );
}

export function wedge(
  p: Object3D,
  r: number,
  a0: number,
  a1: number,
  thick: number,
  color: Paint,
  x: number,
  y: number,
  z: number,
): Mesh {
  return put(
    p,
    keep(
      `wedge${r}|${a0}|${a1}|${thick}`,
      () => new CylinderGeometry(r, r, thick, 1, 1, false, a0, a1 - a0).rotateX(Math.PI / 2).rotateZ(Math.PI),
    ),
    color,
    x,
    y,
    z,
  );
}

export function pictureFrame(
  g: Object3D,
  cx: number,
  cy: number,
  w: number,
  h: number,
  depth: number,
  border: number,
  woodColor: string,
  edgeColor: string,
  matColor: string,
  backColor: string,
): { z: number; iw: number; ih: number } {
  box(g, w, h, 0.012, backColor, cx, cy, 0.006);
  const lip = 0.008;
  const t = Math.max(border - lip, 0.01);
  const lipD = depth * 0.72;
  box(g, w, t, depth, woodColor, cx, cy + h / 2 - t / 2, depth / 2);
  box(g, w, t, depth, woodColor, cx, cy - h / 2 + t / 2, depth / 2);
  box(g, t, h - 2 * t, depth, woodColor, cx - w / 2 + t / 2, cy, depth / 2);
  box(g, t, h - 2 * t, depth, woodColor, cx + w / 2 - t / 2, cy, depth / 2);
  // a lower, lighter step on the inside edge gives the frame its profile
  const iw = w - 2 * t;
  const ih = h - 2 * t;
  box(g, iw, lip, lipD, edgeColor, cx, cy + ih / 2 - lip / 2, lipD / 2);
  box(g, iw, lip, lipD, edgeColor, cx, cy - ih / 2 + lip / 2, lipD / 2);
  box(g, lip, ih - 2 * lip, lipD, edgeColor, cx - iw / 2 + lip / 2, cy, lipD / 2);
  box(g, lip, ih - 2 * lip, lipD, edgeColor, cx + iw / 2 - lip / 2, cy, lipD / 2);
  box(g, iw - 2 * lip, ih - 2 * lip, 0.012, matColor, cx, cy, 0.012 + 0.003);
  return { z: 0.018, iw: iw - 2 * lip - 0.03, ih: ih - 2 * lip - 0.03 };
}
