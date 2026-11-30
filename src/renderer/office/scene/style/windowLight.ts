import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  DataTexture,
  DoubleSide,
  Group,
  LinearFilter,
  Mesh,
  MeshBasicMaterial,
  Points,
  PointsMaterial,
  RedFormat,
  RGBAFormat,
  ShaderLib,
  ShaderMaterial,
  UniformsLib,
  UniformsUtils,
  UnsignedByteType,
  type Texture,
} from 'three';
import type { LightingPreset } from '../../../shared/theme/sceneTokens';
import { WINDOW_WIDTH, WINDOW_Y0, WINDOW_Y1 } from '../wallTrim';
import { DECAL_Y } from './groundLight';
import type { LightDetail } from './quality';
import {
  MOTE_COUNT,
  beamFaces,
  beamIntensity,
  beamPoint,
  moteState,
  patchCorners,
  patchIntensity,
  type KeyOffset,
  type WindowRect,
} from './sunLight';

function patchTexture(): DataTexture {
  const n = 128;
  const data = new Uint8Array(n * n);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++)
      data[y * n + x] = Math.round(255 * patchIntensity((x + 0.5) / n, (y + 0.5) / n));
  const t = new DataTexture(data, n, n, RedFormat, UnsignedByteType);
  t.minFilter = t.magFilter = LinearFilter;
  t.generateMipmaps = false;
  t.needsUpdate = true;
  return t;
}

function beamTexture(): DataTexture {
  const n = 64;
  const data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const i = (y * n + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = 255;
      data[i + 3] = Math.round(255 * beamIntensity((x + 0.5) / n, (y + 0.5) / n));
    }
  const t = new DataTexture(data, n, n, RGBAFormat, UnsignedByteType);
  t.minFilter = t.magFilter = LinearFilter;
  t.generateMipmaps = false;
  t.needsUpdate = true;
  return t;
}

function dotTexture(): DataTexture {
  const n = 32;
  const data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const d = Math.hypot((x + 0.5) / n - 0.5, (y + 0.5) / n - 0.5) * 2;
      const a = Math.pow(Math.max(0, 1 - d), 1.6);
      const i = (y * n + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = 255;
      data[i + 3] = Math.round(255 * a);
    }
  const t = new DataTexture(data, n, n, RGBAFormat, UnsignedByteType);
  t.minFilter = t.magFilter = LinearFilter;
  t.generateMipmaps = false;
  t.needsUpdate = true;
  return t;
}

const PATCH_VERTEX = ShaderLib.shadow.vertexShader.replace(
  'void main() {',
  'varying vec2 vPatchUv;\nvoid main() {\n  vPatchUv = uv;',
);

const PATCH_FRAGMENT = `
uniform vec3 color;
uniform float opacity;
uniform sampler2D map;
varying vec2 vPatchUv;

#include <common>
#include <fog_pars_fragment>
#include <bsdfs>
#include <lights_pars_begin>
#include <logdepthbuf_pars_fragment>
#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>

void main() {
  #include <logdepthbuf_fragment>
  float m = texture2D( map, vPatchUv ).r;
  gl_FragColor = vec4( color, opacity * m * getShadowMask() );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

function patchMaterial(map: Texture): ShaderMaterial {
  const m = new ShaderMaterial({
    uniforms: UniformsUtils.merge([
      UniformsLib.lights,
      { color: { value: new Color('#FFF0C8') }, opacity: { value: 0 }, map: { value: map } },
    ]),
    vertexShader: PATCH_VERTEX,
    fragmentShader: PATCH_FRAGMENT,
    lights: true,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    side: DoubleSide,
  });
  return m;
}

interface WindowView {
  rect: WindowRect;
  patch: Mesh;
  beam: Mesh;
}

const MOTE_GAIN = 2.2;

export class WindowLight {
  readonly group = new Group();

  private readonly patchTex = patchTexture();
  private readonly beamTex = beamTexture();
  private readonly dotTex = dotTexture();
  private readonly patchMat = patchMaterial(this.patchTex);
  private readonly beamMat = new MeshBasicMaterial({
    map: this.beamTex,
    color: new Color('#FFF0C8'),
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: AdditiveBlending,
    side: DoubleSide,
  });
  private readonly moteMat = new PointsMaterial({
    map: this.dotTex,
    size: 3,
    sizeAttenuation: false,
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
  });
  private views: WindowView[] = [];
  private motes: Points | null = null;
  private moteGeometry: BufferGeometry | null = null;
  private key: KeyOffset = [-7, 9, 2.5];
  private sun = new Color('#FFF0C8');
  private moteShare = 0;
  private detail: LightDetail = 3;
  private level = 1;
  private reduced = false;
  private preset: LightingPreset | null = null;

  constructor() {
    this.group.name = 'WindowLight';
    this.moteMat.toneMapped = false;
    this.beamMat.toneMapped = false;
  }

  setWindows(zs: readonly number[]): void {
    this.clear();
    this.views = zs.map((zc) => {
      const rect: WindowRect = {
        z0: zc - WINDOW_WIDTH / 2,
        z1: zc + WINDOW_WIDTH / 2,
        y0: WINDOW_Y0,
        y1: WINDOW_Y1,
      };
      const patch = new Mesh(this.patchGeometry(), this.patchMat);
      patch.receiveShadow = true;
      this.mark(patch, -13);
      const beam = new Mesh(this.beamGeometry(), this.beamMat);
      this.mark(beam, -10);
      this.group.add(patch, beam);
      return { rect, patch, beam };
    });
    this.buildMotes();
    this.place();
    this.syncLook();
  }

  private mark(mesh: Mesh | Points, order: number): void {
    mesh.renderOrder = order;
    mesh.frustumCulled = false;
    mesh.userData.noAO = true;
  }

  private patchGeometry(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(12), 3));
    g.setAttribute(
      'normal',
      new BufferAttribute(new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]), 3),
    );
    g.setAttribute('uv', new BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), 2));
    g.setIndex([0, 2, 1, 0, 3, 2]);
    return g;
  }

  private beamGeometry(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(16 * 3), 3));
    const uv: number[] = [];
    const index: number[] = [];
    for (let f = 0; f < 4; f++) {
      uv.push(0, 0, 1, 0, 1, 1, 0, 1);
      const o = f * 4;
      index.push(o, o + 1, o + 2, o, o + 2, o + 3);
    }
    g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
    g.setIndex(index);
    return g;
  }

  private buildMotes(): void {
    const n = this.views.length * MOTE_COUNT;
    if (n === 0) return;
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(n * 3), 3));
    g.setAttribute('color', new BufferAttribute(new Float32Array(n * 4), 4));
    this.moteGeometry = g;
    this.motes = new Points(g, this.moteMat);
    this.mark(this.motes, -9);
    this.group.add(this.motes);
  }

  private place(): void {
    for (const view of this.views) {
      const corners = patchCorners(this.key, view.rect);
      const pos = view.patch.geometry.getAttribute('position') as BufferAttribute;
      corners.forEach(([x, z], i) => pos.setXYZ(i, x, DECAL_Y + 0.003, z));
      pos.needsUpdate = true;
      view.patch.geometry.computeBoundingSphere();

      const faces = beamFaces(this.key, view.rect);
      const bp = view.beam.geometry.getAttribute('position') as BufferAttribute;
      faces.forEach((face, f) =>
        face.corners.forEach((c, i) => bp.setXYZ(f * 4 + i, c[0], c[1], c[2])),
      );
      bp.needsUpdate = true;
      view.beam.geometry.computeBoundingSphere();
    }
  }

  // Take the look of a lighting preset (possibly mid cross-fade).
  apply(p: LightingPreset): void {
    if (p === this.preset) return;
    this.preset = p;
    const moved =
      p.keyOffset[0] !== this.key[0] ||
      p.keyOffset[1] !== this.key[1] ||
      p.keyOffset[2] !== this.key[2];
    if (moved) {
      this.key = [p.keyOffset[0], p.keyOffset[1], p.keyOffset[2]];
      this.place();
    }
    this.sun.set(p.atmosphere.sun);
    this.moteShare = p.atmosphere.motes;
    this.syncLook();
  }

  setDetail(detail: LightDetail): void {
    if (detail === this.detail) return;
    this.detail = detail;
    this.syncLook();
  }

  setLevel(level: number): void {
    if (level === this.level) return;
    this.level = level;
    this.syncLook();
  }

  private syncLook(): void {
    const a = this.preset?.atmosphere;
    if (!a) return;
    const patch = this.detail >= 1 ? a.patch * this.level : 0;
    const beam = this.detail >= 2 ? a.beam * this.level : 0;
    (this.patchMat.uniforms.color!.value as Color).copy(this.sun);
    this.patchMat.uniforms.opacity!.value = patch;
    this.beamMat.color.copy(this.sun);
    this.beamMat.opacity = beam;
    for (const v of this.views) {
      v.patch.visible = patch > 0.004;
      v.beam.visible = beam > 0.002;
    }
    this.updateMotesVisible();
  }

  private updateMotesVisible(): void {
    if (this.motes)
      this.motes.visible = this.detail >= 3 && !this.reduced && this.moteShare * this.level > 0.02;
  }

  get animating(): boolean {
    return this.motes?.visible ?? false;
  }

  update(t: number, reduced: boolean, pxScale: number): void {
    if (reduced !== this.reduced) {
      this.reduced = reduced;
      this.updateMotesVisible();
    }
    const motes = this.motes;
    if (!motes || !motes.visible || !this.moteGeometry) return;
    const pos = this.moteGeometry.getAttribute('position') as BufferAttribute;
    const col = this.moteGeometry.getAttribute('color') as BufferAttribute;
    const share = this.moteShare * this.level;
    let k = 0;
    for (let w = 0; w < this.views.length; w++) {
      const view = this.views[w] as WindowView;
      for (let i = 0; i < MOTE_COUNT; i++, k++) {
        const m = moteState(i, MOTE_COUNT, t, share, w);
        const p = beamPoint(this.key, view.rect, m.a, m.b, m.s);
        pos.setXYZ(k, p[0], p[1], p[2]);
        const a = m.alpha * 0.8;
        col.setXYZW(k, this.sun.r * MOTE_GAIN, this.sun.g * MOTE_GAIN, this.sun.b * MOTE_GAIN, a);
      }
    }
    pos.needsUpdate = true;
    col.needsUpdate = true;
    this.moteMat.size = Math.min(6, Math.max(1.8, pxScale * 0.03));
  }

  private clear(): void {
    for (const v of this.views) {
      v.patch.geometry.dispose();
      v.beam.geometry.dispose();
      this.group.remove(v.patch, v.beam);
    }
    this.views = [];
    if (this.motes) {
      this.group.remove(this.motes);
      this.moteGeometry?.dispose();
      this.motes = null;
      this.moteGeometry = null;
    }
  }

  dispose(): void {
    this.clear();
    this.patchTex.dispose();
    this.beamTex.dispose();
    this.dotTex.dispose();
    this.patchMat.dispose();
    this.beamMat.dispose();
    this.moteMat.dispose();
    this.group.removeFromParent();
  }
}
