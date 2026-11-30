// Geometry helpers for Highmoor Castle's procedural pieces

import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  CylinderGeometry,
  Euler,
  Matrix4,
  Quaternion,
  TorusGeometry,
  Vector3,
  type ColorRepresentation,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const _c = new Color();
const _m = new Matrix4();
const _q = new Quaternion();
const _e = new Euler();
const _s = new Vector3();
const _p = new Vector3();

export function placeAt(
  x: number,
  y: number,
  z: number,
  rx = 0,
  ry = 0,
  rz = 0,
  sx = 1,
  sy = 1,
  sz = 1,
): Matrix4 {
  _e.set(rx, ry, rz, 'YXZ');
  _q.setFromEuler(_e);
  _p.set(x, y, z);
  _s.set(sx, sy, sz);
  return new Matrix4().compose(_p, _q, _s);
}

export class PartList {
  private readonly parts: BufferGeometry[] = [];

  add(geo: BufferGeometry, m: Matrix4, color?: ColorRepresentation): void {
    const g = geo.index ? geo.toNonIndexed() : geo;
    if (g !== geo) geo.dispose();
    g.deleteAttribute('uv');
    g.applyMatrix4(m);
    if (color === undefined) {
      this.parts.push(g);
      return;
    }
    _c.set(color);
    const n = g.getAttribute('position').count;
    const cols = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      cols[i * 3] = _c.r;
      cols[i * 3 + 1] = _c.g;
      cols[i * 3 + 2] = _c.b;
    }
    g.setAttribute('color', new BufferAttribute(cols, 3));
    this.parts.push(g);
  }

  /** An axis-aligned box by its centre and size, turned `ry` about y */
  box(
    cx: number,
    cy: number,
    cz: number,
    sx: number,
    sy: number,
    sz: number,
    color: ColorRepresentation,
    ry = 0,
    rx = 0,
    rz = 0,
  ): void {
    this.add(new BoxGeometry(sx, sy, sz), placeAt(cx, cy, cz, rx, ry, rz), color);
  }

  cyl(
    x: number,
    y: number,
    z: number,
    rBottom: number,
    rTop: number,
    h: number,
    color: ColorRepresentation,
    seg = 10,
    rx = 0,
    ry = 0,
    rz = 0,
    open = false,
  ): void {
    const g = new CylinderGeometry(rTop, rBottom, h, seg, 1, open);
    this.add(g, placeAt(x, y, z, rx, ry, rz), color);
  }

  torus(
    x: number,
    y: number,
    z: number,
    R: number,
    r: number,
    color: ColorRepresentation,
    rx = Math.PI / 2,
    ry = 0,
    seg = 16,
  ): void {
    this.add(new TorusGeometry(R, r, 4, seg), placeAt(x, y, z, rx, ry, 0), color);
  }

  /** A flat quad (two triangles) from four corners, both faces */
  quad(
    a: [number, number, number],
    b: [number, number, number],
    c: [number, number, number],
    d: [number, number, number],
    color: ColorRepresentation,
    both = true,
  ): void {
    const pts = both ? [a, b, c, a, c, d, a, c, b, a, d, c] : [a, b, c, a, c, d];
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(pts.flat()), 3));
    g.computeVertexNormals();
    this.add(g, _m.identity(), color);
  }

  get empty(): boolean {
    return this.parts.length === 0;
  }

  // Merge everything added so far into one geometry (null when nothing was added); the list is
  // emptied
  merge(): BufferGeometry | null {
    if (this.parts.length === 0) return null;
    const out = mergeGeometries(this.parts, false);
    for (const p of this.parts) p.dispose();
    this.parts.length = 0;
    return out;
  }
}

export function frame(yaw: number): { fx: number; fz: number; rx: number; rz: number; ry: number } {
  const a = (yaw * Math.PI) / 180;
  return { fx: Math.sin(a), fz: Math.cos(a), rx: Math.cos(a), rz: -Math.sin(a), ry: a };
}
