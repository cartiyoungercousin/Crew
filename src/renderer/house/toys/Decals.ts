// Decals of the prank toys (Crew House)

import {
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  DoubleSide,
  Mesh,
  ShaderMaterial,
  SRGBColorSpace,
  UniformsLib,
  UniformsUtils,
} from 'three';
import { flatQuad, projectDecal } from './decalProject';
import { ATLAS_COLS, RAW_CELLS, drawAtlas } from './stencilArt';

export const MAX_DECALS = 256;

export interface DecalSpec {
  id: string;
  cell: number;
  x: number;
  y: number;
  z: number;
  nx: number;
  ny: number;
  nz: number;
  /** Metres across */
  size: number;
  /** Radians about the normal */
  spin: number;
  color?: string;
  alpha?: number;
}

/** Finds the triangles (world metres, nine numbers each) of the real surface round a point */
export type SurfaceProvider = (
  at: { x: number; y: number; z: number },
  radius: number,
) => ArrayLike<number> | null;

const VERT = /* glsl */ `
  attribute float aCell;
  attribute vec3 aTint;
  attribute float aAlpha;
  varying vec2 vUv;
  varying vec3 vTint;
  varying float vAlpha;
  varying float vRaw;
  uniform float uCols;
  uniform float uRawFrom;
  #include <fog_pars_vertex>
  void main() {
    float col = mod(aCell, uCols);
    float row = floor(aCell / uCols);
    vUv = vec2((col + uv.x) / uCols, 1.0 - (row + 1.0 - uv.y) / uCols);
    vTint = aTint;
    vAlpha = aAlpha;
    vRaw = step(uRawFrom - 0.5, aCell);
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`;

const FRAG = /* glsl */ `
  uniform sampler2D uMap;
  uniform float uLight;
  varying vec2 vUv;
  varying vec3 vTint;
  varying float vAlpha;
  varying float vRaw;
  #include <fog_pars_fragment>
  void main() {
    vec4 t = texture2D(uMap, vUv);
    // a stencil is a white mask: the can's paint goes in, with a hint of the mask's own softness
    vec3 paint = vTint * (0.92 + 0.08 * t.r);
    vec3 col = mix(paint, t.rgb, vRaw);
    float a = t.a * vAlpha;
    if (a < 0.01) discard;
    gl_FragColor = vec4(col * uLight, a);
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`;

const _c = new Color();

interface Slot {
  spec: DecalSpec;
  /** 0..1 now (fades) */
  alpha: number;
  fadeLeft: number;
  fadeTotal: number;
  // The conformed geometry (world positions and cell uvs).
  pos: Float32Array;
  uv: Float32Array;
  first: number;
}

export class Decals {
  readonly mesh: Mesh;
  private readonly slots: (Slot | null)[] = new Array(MAX_DECALS).fill(null);
  private readonly byId = new Map<string, number>();
  private readonly texture: CanvasTexture;
  private readonly material: ShaderMaterial;
  private geometry = new BufferGeometry();
  private capacity = 0;
  private dirty = true;
  surface: SurfaceProvider | null = null;

  constructor() {
    const canvas = document.createElement('canvas');
    drawAtlas(canvas);
    this.texture = new CanvasTexture(canvas);
    this.texture.colorSpace = SRGBColorSpace;
    this.texture.anisotropy = 4;
    this.material = new ShaderMaterial({
      uniforms: UniformsUtils.merge([
        UniformsLib.fog,
        {
          uMap: { value: this.texture },
          uCols: { value: ATLAS_COLS },
          uRawFrom: { value: Math.min(...RAW_CELLS) },
          uLight: { value: 1 },
        },
      ]),
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      fog: true,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -40,
    });
    this.mesh = new Mesh(this.geometry, this.material);
    this.mesh.name = 'Decals';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 4;
    this.mesh.userData.noAO = true;
    this.mesh.userData.noDecal = true;
    this.mesh.receiveShadow = false;
    this.mesh.castShadow = false;
    this.geometry.setDrawRange(0, 0);
  }

  get count(): number {
    let n = 0;
    for (const s of this.slots) if (s) n++;
    return n;
  }

  has(id: string): boolean {
    return this.byId.has(id);
  }

  ids(): string[] {
    return [...this.byId.keys()];
  }

  triangles(id: string): number {
    const i = this.byId.get(id);
    const s = i === undefined ? null : this.slots[i];
    return s ? s.pos.length / 9 : 0;
  }

  // Light multiplier: 1 by day, lower at night so paint does not glow.
  setLight(k: number): void {
    this.material.uniforms.uLight.value = k;
  }

  add(spec: DecalSpec): boolean {
    const old = this.byId.get(spec.id);
    const i = old ?? this.slots.findIndex((s) => s === null);
    if (i < 0) return false;
    if (old !== undefined) this.byId.delete(spec.id);
    const spec3 = {
      x: spec.x,
      y: spec.y,
      z: spec.z,
      nx: spec.nx,
      ny: spec.ny,
      nz: spec.nz,
      size: spec.size,
      spin: spec.spin,
    };
    const tris = this.surface?.({ x: spec.x, y: spec.y, z: spec.z }, spec.size * 0.75 + 0.2);
    const geo = (tris && tris.length ? projectDecal(tris, spec3) : null) ?? flatQuad(spec3);
    this.byId.set(spec.id, i);
    this.slots[i] = {
      spec,
      alpha: spec.alpha ?? 1,
      fadeLeft: 0,
      fadeTotal: 0,
      pos: geo.pos,
      uv: geo.uv,
      first: 0,
    };
    this.dirty = true;
    return true;
  }

  remove(id: string): void {
    const i = this.byId.get(id);
    if (i === undefined) return;
    this.byId.delete(id);
    this.slots[i] = null;
    this.dirty = true;
  }

  fadeOut(id: string, seconds: number): void {
    const i = this.byId.get(id);
    const s = i === undefined ? null : this.slots[i];
    if (!s) return;
    s.fadeTotal = Math.max(0.05, seconds);
    s.fadeLeft = s.fadeTotal;
  }

  setAlpha(id: string, a: number): void {
    const i = this.byId.get(id);
    const s = i === undefined ? null : this.slots[i];
    if (!s) return;
    s.alpha = a;
    this.writeAlpha(s, a);
  }

  clear(): void {
    this.slots.fill(null);
    this.byId.clear();
    this.dirty = true;
  }

  private writeAlpha(s: Slot, a: number): void {
    // (a decal added since the last rebuild has no place in the mesh yet: the rebuild writes its
    // alpha)
    if (this.dirty) return;
    const attr = this.geometry.getAttribute('aAlpha') as BufferAttribute | undefined;
    if (!attr) return;
    const n = s.pos.length / 3;
    for (let k = 0; k < n; k++) attr.setX(s.first + k, a);
    attr.needsUpdate = true;
  }

  // Lay every decal's pieces end to end in one geometry (when one was added, removed or finished
  // fading).
  private rebuild(): void {
    let total = 0;
    for (const s of this.slots) if (s) total += s.pos.length / 3;
    if (total > this.capacity || this.capacity === 0) {
      this.geometry.dispose();
      this.geometry = new BufferGeometry();
      this.capacity = Math.max(256, Math.ceil(total * 1.5));
      this.geometry.setAttribute(
        'position',
        new BufferAttribute(new Float32Array(this.capacity * 3), 3),
      );
      this.geometry.setAttribute('uv', new BufferAttribute(new Float32Array(this.capacity * 2), 2));
      this.geometry.setAttribute('aCell', new BufferAttribute(new Float32Array(this.capacity), 1));
      this.geometry.setAttribute(
        'aTint',
        new BufferAttribute(new Float32Array(this.capacity * 3), 3),
      );
      this.geometry.setAttribute('aAlpha', new BufferAttribute(new Float32Array(this.capacity), 1));
      this.mesh.geometry = this.geometry;
    }
    const position = this.geometry.getAttribute('position') as BufferAttribute;
    const uv = this.geometry.getAttribute('uv') as BufferAttribute;
    const cell = this.geometry.getAttribute('aCell') as BufferAttribute;
    const tint = this.geometry.getAttribute('aTint') as BufferAttribute;
    const alpha = this.geometry.getAttribute('aAlpha') as BufferAttribute;
    let at = 0;
    for (const s of this.slots) {
      if (!s) continue;
      s.first = at;
      _c.set(s.spec.color ?? '#ffffff');
      const n = s.pos.length / 3;
      const a = s.fadeLeft > 0 ? s.alpha * (s.fadeLeft / s.fadeTotal) : s.alpha;
      (position.array as Float32Array).set(s.pos, at * 3);
      (uv.array as Float32Array).set(s.uv, at * 2);
      for (let k = 0; k < n; k++) {
        cell.setX(at + k, s.spec.cell);
        tint.setXYZ(at + k, _c.r, _c.g, _c.b);
        alpha.setX(at + k, a);
      }
      at += n;
    }
    for (const attr of [position, uv, cell, tint, alpha]) attr.needsUpdate = true;
    this.geometry.setDrawRange(0, at);
    this.dirty = false;
  }

  update(dt: number): void {
    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i];
      if (!s || s.fadeLeft <= 0) continue;
      s.fadeLeft -= dt;
      if (s.fadeLeft <= 0) {
        this.byId.delete(s.spec.id);
        this.slots[i] = null;
        this.dirty = true;
      } else {
        this.writeAlpha(s, s.alpha * (s.fadeLeft / s.fadeTotal));
      }
    }
    if (this.dirty) this.rebuild();
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
    this.texture.dispose();
    this.mesh.removeFromParent();
  }
}
