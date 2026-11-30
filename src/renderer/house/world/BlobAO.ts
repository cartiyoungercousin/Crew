// Blob ambient occlusion (Crew House housefx)

import {
  BufferGeometry,
  Float32BufferAttribute,
  Color,
  DataTexture,
  InstancedMesh,
  LinearFilter,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  RGBAFormat,
  UnsignedByteType,
  Group,
  type Texture,
} from 'three';
import type { Rect } from '@shared/home/geometry';
import { TERRAIN_Y } from './moduleIndex';

const INK = '#2B2233';
/** Band widths outward from the footprint (m) and the alpha of each band */
export const BLOB_SPREAD = [0.45, 0.9, 1.45] as const;
export const BLOB_ALPHA = [0.17, 0.1, 0.05] as const;
const PX_PER_M = 16;

export function distToRects(x: number, z: number, rects: readonly Rect[]): number {
  let best = Infinity;
  for (const r of rects) {
    const dx = Math.max(r.minX - x, 0, x - r.maxX);
    const dz = Math.max(r.minZ - z, 0, z - r.maxZ);
    best = Math.min(best, Math.hypot(dx, dz));
  }
  return best;
}

export function blobAlpha(distance: number): number {
  for (let i = 0; i < BLOB_SPREAD.length; i++)
    if (distance <= (BLOB_SPREAD[i] as number)) return BLOB_ALPHA[i] as number;
  return 0;
}

export interface ContactBlob {
  x: number;
  z: number;
  w: number;
  d: number;
  yaw: number;
  y: number;
  fringe: number;
}

export const CONTACT_ALPHA = 0.3;

export function contactGeometry(blobs: readonly ContactBlob[]): BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  const edgesUv = [0, 0.5, 0.5, 1];
  for (const b of blobs) {
    const xs = [-b.w / 2 - b.fringe, -b.w / 2, b.w / 2, b.w / 2 + b.fringe];
    const zs = [-b.d / 2 - b.fringe, -b.d / 2, b.d / 2, b.d / 2 + b.fringe];
    const c = Math.cos(b.yaw);
    const s = Math.sin(b.yaw);
    const base = pos.length / 3;
    for (let j = 0; j < 4; j++)
      for (let i = 0; i < 4; i++) {
        const lx = xs[i] as number;
        const lz = zs[j] as number;
        // three.js rotation.y: local (x, z) -> (x c + z s, -x s + z c)
        pos.push(b.x + lx * c + lz * s, b.y, b.z - lx * s + lz * c);
        uv.push(edgesUv[i] as number, edgesUv[j] as number);
      }
    for (let j = 0; j < 3; j++)
      for (let i = 0; i < 3; i++) {
        const a = base + j * 4 + i;
        // (x0,z0) (x0,z1) (x1,z0): the normal points up
        index.push(a, a + 4, a + 1, a + 1, a + 4, a + 5);
      }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setAttribute(
    'normal',
    new Float32BufferAttribute(
      new Array(pos.length).fill(0).map((_, k) => (k % 3 === 1 ? 1 : 0)),
      3,
    ),
  );
  g.setIndex(index);
  g.computeBoundingSphere();
  return g;
}

let contactTexture: DataTexture | null = null;
function contactTex(): DataTexture {
  if (contactTexture) return contactTexture;
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  for (let j = 0; j < size; j++)
    for (let i = 0; i < size; i++) {
      const d = Math.hypot((i + 0.5) / size - 0.5, (j + 0.5) / size - 0.5) / 0.5;
      const k = Math.max(0, 1 - d);
      const o = (j * size + i) * 4;
      data[o] = data[o + 1] = data[o + 2] = 255;
      data[o + 3] = Math.round(CONTACT_ALPHA * Math.pow(k, 1.6) * 255);
    }
  const t = new DataTexture(data, size, size, RGBAFormat, UnsignedByteType);
  t.magFilter = LinearFilter;
  t.minFilter = LinearFilter;
  t.generateMipmaps = false;
  t.needsUpdate = true;
  contactTexture = t;
  return t;
}

export function contactMesh(blobs: readonly ContactBlob[]): Mesh | null {
  if (blobs.length === 0) return null;
  const mesh = new Mesh(
    contactGeometry(blobs),
    new MeshBasicMaterial({
      color: new Color(INK),
      map: contactTex(),
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -8,
      toneMapped: false,
    }),
  );
  mesh.name = 'ContactShadows';
  mesh.renderOrder = 1;
  mesh.userData.noAO = true;
  return mesh;
}

export class BlobAO {
  readonly group = new Group();
  private readonly owned: { dispose(): void }[] = [];

  constructor() {
    this.group.name = 'BlobAO';
  }

  setBuilding(rects: readonly Rect[], y = TERRAIN_Y + 0.006): void {
    if (rects.length === 0) return;
    const margin = (BLOB_SPREAD[BLOB_SPREAD.length - 1] as number) + 0.3;
    const minX = Math.min(...rects.map((r) => r.minX)) - margin;
    const maxX = Math.max(...rects.map((r) => r.maxX)) + margin;
    const minZ = Math.min(...rects.map((r) => r.minZ)) - margin;
    const maxZ = Math.max(...rects.map((r) => r.maxZ)) + margin;
    const w = Math.ceil((maxX - minX) * PX_PER_M);
    const h = Math.ceil((maxZ - minZ) * PX_PER_M);
    const data = new Uint8Array(w * h * 4);
    for (let j = 0; j < h; j++)
      for (let i = 0; i < w; i++) {
        const x = minX + (i + 0.5) / PX_PER_M;
        // texture row 0 is the plane's v = 0 edge, which is its far (maxZ) edge once the plane lies
        // flat
        const z = maxZ - (j + 0.5) / PX_PER_M;
        const k = (j * w + i) * 4;
        data[k] = data[k + 1] = data[k + 2] = 255;
        // the alpha channel carries the band's own alpha, so the three bands differ
        data[k + 3] = Math.round(blobAlpha(distToRects(x, z, rects)) * 255);
      }
    const texture = new DataTexture(data, w, h, RGBAFormat, UnsignedByteType);
    texture.magFilter = LinearFilter;
    texture.minFilter = LinearFilter;
    texture.generateMipmaps = false;
    texture.flipY = false;
    texture.needsUpdate = true;
    const material = this.material(texture);
    const geometry = new PlaneGeometry(maxX - minX, maxZ - minZ);
    geometry.rotateX(-Math.PI / 2);
    const mesh = new Mesh(geometry, material);
    mesh.position.set((minX + maxX) / 2, y, (minZ + maxZ) / 2);
    mesh.renderOrder = 2;
    mesh.name = 'BuildingBlob';
    mesh.frustumCulled = true;
    this.group.add(mesh);
    this.owned.push(geometry, material, texture);
  }

  setDiscs(discs: readonly { x: number; z: number; r: number }[], y = TERRAIN_Y + 0.006): void {
    if (discs.length === 0) return;
    const size = 64;
    const data = new Uint8Array(size * size * 4);
    for (let j = 0; j < size; j++)
      for (let i = 0; i < size; i++) {
        const u = ((i + 0.5) / size) * 2 - 1;
        const v = ((j + 0.5) / size) * 2 - 1;
        // 0 at the centre .. 1 at the rim; the bands are the kit's, scaled to the disc
        const d = Math.hypot(u, v);
        const alpha =
          d <= 0.5 ? BLOB_ALPHA[0] : d <= 0.75 ? BLOB_ALPHA[1] : d <= 1 ? BLOB_ALPHA[2] : 0;
        const k = (j * size + i) * 4;
        data[k] = data[k + 1] = data[k + 2] = 255;
        data[k + 3] = Math.round(alpha * 255);
      }
    const texture = new DataTexture(data, size, size, RGBAFormat, UnsignedByteType);
    texture.magFilter = LinearFilter;
    texture.minFilter = LinearFilter;
    texture.generateMipmaps = false;
    texture.needsUpdate = true;
    const material = this.material(texture);
    const geometry = new PlaneGeometry(2, 2);
    geometry.rotateX(-Math.PI / 2);
    const mesh = new InstancedMesh(geometry, material, discs.length);
    const m = new Matrix4();
    discs.forEach((d, i) => {
      m.makeScale(d.r, 1, d.r).setPosition(d.x, y, d.z);
      mesh.setMatrixAt(i, m);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
    mesh.renderOrder = 2;
    mesh.name = 'DiscBlobs';
    this.group.add(mesh);
    this.owned.push(geometry, material, texture);
  }

  private material(map: Texture): MeshBasicMaterial {
    return new MeshBasicMaterial({
      color: new Color(INK),
      map,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -10,
      polygonOffsetUnits: -40,
    });
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const o of this.owned) o.dispose();
    this.owned.length = 0;
    this.group.clear();
  }
}
