// Decals of the prank toys (Crew House)

import {
  CanvasTexture,
  Color,
  DoubleSide,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  PlaneGeometry,
  ShaderMaterial,
  SRGBColorSpace,
  UniformsLib,
  UniformsUtils,
  Vector3,
} from 'three';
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

const VERT = `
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
    vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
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

const _m = new Matrix4();
const _x = new Vector3();
const _y = new Vector3();
const _z = new Vector3();
const _c = new Color();

interface Slot {
  spec: DecalSpec;
  alpha: number;
  /** Seconds left of a fade-out, or 0 */
  fadeLeft: number;
  fadeTotal: number;
}

export class Decals {
  readonly mesh: InstancedMesh;
  private readonly slots: (Slot | null)[] = new Array(MAX_DECALS).fill(null);
  private readonly byId = new Map<string, number>();
  private readonly cell: InstancedBufferAttribute;
  private readonly tint: InstancedBufferAttribute;
  private readonly alpha: InstancedBufferAttribute;
  private readonly texture: CanvasTexture;
  private readonly material: ShaderMaterial;
  private readonly geometry: PlaneGeometry;
  private dirty = true;
  private highest = 0;

  constructor() {
    const canvas = document.createElement('canvas');
    drawAtlas(canvas);
    this.texture = new CanvasTexture(canvas);
    this.texture.colorSpace = SRGBColorSpace;
    this.texture.anisotropy = 4;
    this.geometry = new PlaneGeometry(1, 1);
    this.cell = new InstancedBufferAttribute(new Float32Array(MAX_DECALS), 1);
    this.tint = new InstancedBufferAttribute(new Float32Array(MAX_DECALS * 3), 3);
    this.alpha = new InstancedBufferAttribute(new Float32Array(MAX_DECALS), 1);
    this.geometry.setAttribute('aCell', this.cell);
    this.geometry.setAttribute('aTint', this.tint);
    this.geometry.setAttribute('aAlpha', this.alpha);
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
    this.mesh = new InstancedMesh(this.geometry, this.material, MAX_DECALS);
    this.mesh.name = 'Decals';
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.renderOrder = 4;
    this.mesh.userData.noAO = true;
    this.mesh.receiveShadow = false;
    this.mesh.castShadow = false;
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

  setLight(k: number): void {
    this.material.uniforms.uLight.value = k;
  }

  add(spec: DecalSpec): boolean {
    const old = this.byId.get(spec.id);
    const i = old ?? this.slots.findIndex((s) => s === null);
    if (i < 0) return false;
    if (old !== undefined) this.byId.delete(spec.id);
    this.byId.set(spec.id, i);
    this.slots[i] = { spec, alpha: spec.alpha ?? 1, fadeLeft: 0, fadeTotal: 0 };
    this.highest = Math.max(this.highest, i + 1);
    this.write(i);
    this.dirty = true;
    return true;
  }

  remove(id: string): void {
    const i = this.byId.get(id);
    if (i === undefined) return;
    this.byId.delete(id);
    this.slots[i] = null;
    this.alpha.setX(i, 0);
    this.alpha.needsUpdate = true;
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
    if (!s || i === undefined) return;
    s.alpha = a;
    this.alpha.setX(i, a);
    this.alpha.needsUpdate = true;
  }

  clear(): void {
    this.slots.fill(null);
    this.byId.clear();
    this.highest = 0;
    this.mesh.count = 0;
    this.dirty = true;
  }

  private write(i: number): void {
    const s = this.slots[i];
    if (!s) return;
    const d = s.spec;
    // the quad's z is the surface normal; its x is across the surface (horizontal on a wall),
    // turned by the spin
    _z.set(d.nx, d.ny, d.nz).normalize();
    if (Math.abs(_z.y) > 0.9) _x.set(1, 0, 0);
    else _x.set(0, 1, 0).cross(_z).normalize();
    _y.crossVectors(_z, _x).normalize();
    const c = Math.cos(d.spin);
    const sn = Math.sin(d.spin);
    const xr = _x.clone().multiplyScalar(c).addScaledVector(_y, sn);
    const yr = _y.clone().multiplyScalar(c).addScaledVector(_x, -sn);
    _m.makeBasis(xr.multiplyScalar(d.size), yr.multiplyScalar(d.size), _z.clone());
    // a hair off the surface (the polygon offset does the rest)
    _m.setPosition(d.x + d.nx * 0.004, d.y + d.ny * 0.004, d.z + d.nz * 0.004);
    this.mesh.setMatrixAt(i, _m);
    this.cell.setX(i, d.cell);
    _c.set(d.color ?? '#ffffff');
    this.tint.setXYZ(i, _c.r, _c.g, _c.b);
    this.alpha.setX(i, s.alpha);
    this.cell.needsUpdate = true;
    this.tint.needsUpdate = true;
    this.alpha.needsUpdate = true;
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  /** Advance the fades; call once a frame (cheap when nothing fades) */
  update(dt: number): void {
    let faded = false;
    for (let i = 0; i < this.highest; i++) {
      const s = this.slots[i];
      if (!s || s.fadeLeft <= 0) continue;
      s.fadeLeft -= dt;
      faded = true;
      if (s.fadeLeft <= 0) {
        this.byId.delete(s.spec.id);
        this.slots[i] = null;
        this.alpha.setX(i, 0);
      } else {
        const k = s.fadeLeft / s.fadeTotal;
        this.alpha.setX(i, s.alpha * k);
      }
    }
    if (faded) this.alpha.needsUpdate = true;
    if (this.dirty) {
      this.mesh.count = this.highest;
      this.dirty = false;
    }
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
    this.texture.dispose();
    this.mesh.dispose();
    this.mesh.removeFromParent();
  }
}
