import {
  BufferAttribute,
  ClampToEdgeWrapping,
  DataTexture,
  LinearFilter,
  RGBAFormat,
  UnsignedByteType,
  type BufferGeometry,
  type Matrix4,
  type Texture,
  Vector3,
} from 'three';

const SIZE = 128;

export function poolProfile(s: number): number {
  const t = Math.min(1, Math.max(0, s));
  const f = 1 - t * t;
  return f * f * f;
}

export function poolPeak(alphas: readonly number[]): number {
  return Math.min(0.5, Math.max(0.12, Math.max(0, ...alphas) * 1.4));
}

export function poolPixels(size = SIZE): Uint8Array {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = ((x + 0.5) / size - 0.5) * 2;
      const dy = ((y + 0.5) / size - 0.5) * 2;
      const v = Math.round(255 * poolProfile(Math.hypot(dx, dy)));
      const o = (y * size + x) * 4;
      data[o] = v;
      data[o + 1] = v;
      data[o + 2] = v;
      data[o + 3] = 255;
    }
  }
  return data;
}

export function makePoolTexture(): Texture {
  const t = new DataTexture(poolPixels(), SIZE, SIZE, RGBAFormat, UnsignedByteType);
  t.wrapS = ClampToEdgeWrapping;
  t.wrapT = ClampToEdgeWrapping;
  t.magFilter = LinearFilter;
  t.minFilter = LinearFilter;
  t.generateMipmaps = false;
  t.needsUpdate = true;
  return t;
}

export function withPoolUv(
  geometry: BufferGeometry,
  matrix: Matrix4,
  radius: number,
): BufferGeometry {
  const g = geometry.clone();
  const pos = g.getAttribute('position');
  const uv = new Float32Array(pos.count * 2);
  const v = new Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).applyMatrix4(matrix);
    uv[i * 2] = v.x / (2 * radius) + 0.5;
    uv[i * 2 + 1] = v.z / (2 * radius) + 0.5;
  }
  g.setAttribute('uv', new BufferAttribute(uv, 2));
  return g;
}
