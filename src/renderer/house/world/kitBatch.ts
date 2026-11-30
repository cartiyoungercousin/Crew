import {
  BoxGeometry,
  BufferGeometry,
  CircleGeometry,
  CylinderGeometry,
  Group,
  IcosahedronGeometry,
  Matrix4,
  Mesh,
  Quaternion,
  SphereGeometry,
  Vector3,
  type Material,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const _m = new Matrix4();
const _q = new Quaternion();
const _r = new Quaternion();
const _s = new Vector3();
const _t = new Vector3();
const UP = new Vector3(0, 1, 0);
const FWD = new Vector3(0, 0, 1);
const RIGHT = new Vector3(1, 0, 0);

export class Batch<Part extends string> {
  readonly parts = new Map<Part, BufferGeometry[]>();

  box(
    part: Part,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    yaw = 0,
    /** A turn about the box's own z (before the yaw): a piece of an arch follows its curve */
    roll = 0,
    pitch = 0,
  ): void {
    const g = new BoxGeometry(w, h, d);
    _q.setFromAxisAngle(UP, yaw);
    if (roll !== 0) _q.multiply(_r.setFromAxisAngle(FWD, roll));
    if (pitch !== 0) _q.multiply(_r.setFromAxisAngle(RIGHT, pitch));
    _m.compose(_t.set(x, y, z), _q, _s.set(1, 1, 1));
    g.applyMatrix4(_m);
    this.push(part, g);
  }

  cyl(
    part: Part,
    x: number,
    y: number,
    z: number,
    r0: number,
    r1: number,
    h: number,
    seg = 8,
  ): void {
    const g = new CylinderGeometry(r1, r0, h, seg);
    g.translate(x, y, z);
    this.push(part, g);
  }

  // A cylinder lying along the direction `yaw` (a log, a bar), centred at (x, y, z).
  log(part: Part, x: number, y: number, z: number, r: number, len: number, yaw = 0, seg = 7): void {
    const g = new CylinderGeometry(r, r, len, seg);
    g.rotateZ(Math.PI / 2);
    g.rotateY(yaw);
    g.translate(x, y, z);
    this.push(part, g);
  }

  // A low-poly blob (a clump of leaves, a rose, a stone), squashed by `sy`.
  blob(part: Part, x: number, y: number, z: number, r: number, sy = 1): void {
    const g = new IcosahedronGeometry(r, 0);
    if (sy !== 1) g.scale(1, sy, 1);
    g.translate(x, y, z);
    this.push(part, g);
  }

  ball(part: Part, x: number, y: number, z: number, r: number): void {
    const g = new SphereGeometry(r, 10, 7);
    g.translate(x, y, z);
    this.push(part, g);
  }

  disc(
    part: Part,
    x: number,
    y: number,
    z: number,
    r: number,
    sx = 1,
    sz = 1,
    seg = 28,
    yaw = 0,
  ): void {
    const g = new CircleGeometry(r, seg);
    g.rotateX(-Math.PI / 2);
    g.scale(sx, 1, sz);
    if (yaw !== 0) g.rotateY(yaw);
    g.translate(x, y, z);
    this.push(part, g);
  }

  private push(part: Part, g: BufferGeometry): void {
    const list = this.parts.get(part) ?? [];
    list.push(g.index ? g.toNonIndexed() : g);
    if (g.index) g.dispose();
    this.parts.set(part, list);
  }

  take(part: Part): BufferGeometry | null {
    const list = this.parts.get(part) ?? [];
    this.parts.delete(part);
    if (list.length === 0) return null;
    const merged = mergeGeometries(list, false);
    for (const g of list) g.dispose();
    merged?.computeBoundingSphere();
    return merged;
  }

  /** One mesh per part, added to `into`; their geometries are the caller's to dispose */
  bake(
    materials: Readonly<Record<Part, Material>>,
    into: Group,
    opts: { cast?: (part: Part) => boolean; name?: string } = {},
  ): Mesh[] {
    const out: Mesh[] = [];
    for (const part of [...this.parts.keys()]) {
      const merged = this.take(part);
      if (!merged) continue;
      const mesh = new Mesh(merged, materials[part]);
      mesh.name = `${opts.name ?? 'Grounds'}:${part}`;
      mesh.castShadow = opts.cast?.(part) ?? false;
      mesh.receiveShadow = !(materials[part] as { isMeshBasicMaterial?: boolean })
        .isMeshBasicMaterial;
      mesh.matrixAutoUpdate = false;
      into.add(mesh);
      out.push(mesh);
    }
    return out;
  }
}
