// Where the top of a character's head is on screen, whatever the character is

import { Vector3, type BufferAttribute, type Mesh, type Object3D } from 'three';
import { CAMERA_DIRECTION } from '../scene/homeView';

export const SCREEN_UP = new Vector3(0, 1, 0)
  .addScaledVector(CAMERA_DIRECTION, -CAMERA_DIRECTION.y)
  .normalize();
export const SCREEN_RIGHT = new Vector3().crossVectors(SCREEN_UP, CAMERA_DIRECTION).normalize();

const MAX_SAMPLES = 1800;
const MIN_NEAR = 6;

export interface HeadTop {
  point: Vector3;
  width: number;
}

export interface HeadSearch {
  center: Vector3;
  radius: number;
}

const _v = new Vector3();

export class HeadTopProbe {
  private readonly parts: { mesh: Mesh; indices: Uint32Array }[] = [];
  private readonly xyz: Float32Array;
  private readonly up: Float32Array;
  private readonly near: Uint8Array;
  private samples = 0;

  constructor(
    root: Object3D,
    private readonly band: number,
  ) {
    const meshes: Mesh[] = [];
    let total = 0;
    root.traverse((o) => {
      const mesh = o as Mesh;
      const position = mesh.isMesh
        ? (mesh.geometry?.getAttribute('position') as BufferAttribute | undefined)
        : undefined;
      if (!position || position.count === 0) return;
      meshes.push(mesh);
      total += position.count;
    });
    const stride = Math.max(1, Math.floor(total / MAX_SAMPLES));
    for (const mesh of meshes) {
      const count = (mesh.geometry.getAttribute('position') as BufferAttribute).count;
      const indices: number[] = [];
      for (let i = 0; i < count; i += stride) indices.push(i);
      this.parts.push({ mesh, indices: Uint32Array.from(indices) });
      this.samples += indices.length;
    }
    this.xyz = new Float32Array(this.samples * 3);
    this.up = new Float32Array(this.samples);
    this.near = new Uint8Array(this.samples);
  }

  measure(out: HeadTop, search?: HeadSearch): boolean {
    let n = 0;
    let inside = 0;
    const r2 = search ? search.radius * search.radius : 0;
    for (const { mesh, indices } of this.parts) {
      if (!mesh.visible) continue;
      for (let k = 0; k < indices.length; k++) {
        // (Mesh.getVertexPosition adds the morph targets; a skinned mesh is posed by its bones as
        // well)
        mesh.getVertexPosition(indices[k] as number, _v).applyMatrix4(mesh.matrixWorld);
        this.xyz[n * 3] = _v.x;
        this.xyz[n * 3 + 1] = _v.y;
        this.xyz[n * 3 + 2] = _v.z;
        this.up[n] = _v.dot(SCREEN_UP);
        const close = search ? (_v.distanceToSquared(search.center) <= r2 ? 1 : 0) : 1;
        this.near[n] = close;
        inside += close;
        n++;
      }
    }
    if (n === 0) return false;
    const useNear = inside >= MIN_NEAR;
    let best = Number.NEGATIVE_INFINITY;
    for (let i = 0; i < n; i++) {
      if (useNear && !this.near[i]) continue;
      if ((this.up[i] as number) > best) best = this.up[i] as number;
    }
    if (!Number.isFinite(best)) return false;
    // the head: everything near it within a band of the top
    let sx = 0;
    let sy = 0;
    let sz = 0;
    let m = 0;
    let lo = Number.POSITIVE_INFINITY;
    let hi = Number.NEGATIVE_INFINITY;
    let mean = 0;
    for (let i = 0; i < n; i++) {
      if (useNear && !this.near[i]) continue;
      if ((this.up[i] as number) < best - this.band) continue;
      const x = this.xyz[i * 3] as number;
      const y = this.xyz[i * 3 + 1] as number;
      const z = this.xyz[i * 3 + 2] as number;
      sx += x;
      sy += y;
      sz += z;
      mean += this.up[i] as number;
      const across = x * SCREEN_RIGHT.x + y * SCREEN_RIGHT.y + z * SCREEN_RIGHT.z;
      if (across < lo) lo = across;
      if (across > hi) hi = across;
      m++;
    }
    if (m === 0) return false;
    // the middle of the band, moved up along the screen's up until it is level with the very top
    out.point.set(sx / m, sy / m, sz / m).addScaledVector(SCREEN_UP, best - mean / m);
    out.width = hi - lo;
    return true;
  }
}
