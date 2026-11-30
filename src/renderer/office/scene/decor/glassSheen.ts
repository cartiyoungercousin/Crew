import {
  AdditiveBlending,
  BufferGeometry,
  Color,
  DataTexture,
  Float32BufferAttribute,
  LinearFilter,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  RGBAFormat,
  UnsignedByteType,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { WINDOW_WIDTH, WINDOW_Y0, WINDOW_Y1 } from '../wallTrim';

/** The texture's side (texels) */
export const SHEEN_SIZE = 64;
const DAY_OPACITY = 0.34;
const NIGHT_OPACITY = 0.21;
const DAY_TINT = new Color('#F4FAFF');
const NIGHT_TINT = new Color('#FFD7A6');
const SHEEN_X = -0.016;

export function sheenIntensity(u: number, v: number): number {
  const s = u + v * 0.62;
  const band = (centre: number, width: number): number => {
    const d = (s - centre) / width;
    return Math.exp(-d * d);
  };
  const streaks = 0.75 * band(0.52, 0.11) + 0.9 * band(0.8, 0.035);
  // fade toward the frame, and a little toward the bottom
  const edge = Math.min(1, u * 6, (1 - u) * 6, v * 5, (1 - v) * 7);
  return Math.max(0, Math.min(1, streaks * Math.max(0, edge) * (0.65 + 0.35 * v)));
}

// The RGBA texels of the streak texture (white, the streaks in the alpha).
export function sheenPixels(n: number = SHEEN_SIZE): Uint8Array {
  const data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const i = (y * n + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = 255;
      data[i + 3] = Math.round(255 * sheenIntensity((x + 0.5) / n, (y + 0.5) / n));
    }
  return data;
}

export function sheenShift(index: number): number {
  return [0, -0.22, 0.13, -0.08, 0.2, -0.16][index % 6] as number;
}

export function sheenGeometry(windows: readonly number[]): BufferGeometry | null {
  if (!windows.length) return null;
  const quads = windows.map((zc, i) => {
    const g = new PlaneGeometry(WINDOW_WIDTH, WINDOW_Y1 - WINDOW_Y0);
    g.rotateY(Math.PI / 2);
    g.translate(SHEEN_X, (WINDOW_Y0 + WINDOW_Y1) / 2, zc);
    const uv = g.getAttribute('uv');
    const shifted = new Float32Array(uv.count * 2);
    for (let k = 0; k < uv.count; k++) {
      // (clamped at the texture's edge: a shift slides the streaks across, the faded border keeps
      // them off the frame)
      shifted[k * 2] = uv.getX(k) + sheenShift(i);
      shifted[k * 2 + 1] = uv.getY(k);
    }
    g.setAttribute('uv', new Float32BufferAttribute(shifted, 2));
    return g;
  });
  const merged = mergeGeometries(quads, false);
  for (const q of quads) q.dispose();
  return merged;
}

export class GlassSheen {
  readonly mesh: Mesh | null;
  private readonly material: MeshBasicMaterial | null = null;
  private lamp = -1;

  constructor(windows: readonly number[]) {
    const geometry = sheenGeometry(windows);
    if (!geometry) {
      this.mesh = null;
      return;
    }
    const map = new DataTexture(
      sheenPixels(),
      SHEEN_SIZE,
      SHEEN_SIZE,
      RGBAFormat,
      UnsignedByteType,
    );
    map.minFilter = map.magFilter = LinearFilter;
    map.generateMipmaps = false;
    map.needsUpdate = true;
    this.material = new MeshBasicMaterial({
      map,
      color: DAY_TINT.clone(),
      transparent: true,
      opacity: DAY_OPACITY,
      blending: AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
      fog: false,
    });
    const mesh = new Mesh(geometry, this.material);
    mesh.name = 'glassSheen';
    mesh.renderOrder = 2;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    // (its own material and UVs: not part of the static merge; no ambient occlusion on glass)
    mesh.userData.keep = true;
    mesh.userData.noAO = true;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    this.mesh = mesh;
  }

  setLamp(level: number): void {
    const l = Math.max(0, Math.min(1, level));
    if (!this.material || Math.abs(l - this.lamp) < 0.01) return;
    this.lamp = l;
    this.material.color.copy(DAY_TINT).lerp(NIGHT_TINT, l);
    this.material.opacity = DAY_OPACITY + (NIGHT_OPACITY - DAY_OPACITY) * l;
  }

  dispose(): void {
    this.mesh?.geometry.dispose();
    this.material?.map?.dispose();
    this.material?.dispose();
    this.mesh?.removeFromParent();
  }
}
