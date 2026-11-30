import {
  Color,
  HalfFloatType,
  LinearSRGBColorSpace,
  SRGBColorSpace,
  Vector2,
  WebGLRenderTarget,
  type Camera,
  type Object3D,
  type Scene,
  type WebGLRenderer,
} from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { Pass } from 'three/addons/postprocessing/Pass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import type { GraphicsQuality } from '@shared/settings';
import { SHADOW_LIFT, type LightingPreset } from '../../../shared/theme/sceneTokens';
import type { Backdrop } from '../backdrop/Backdrop';

export const BLOOM = { threshold: 1.05, strength: 0.35, radius: 0.55 } as const;
export const GTAO = {
  radius: 0.35,
  distanceExponent: 1,
  thickness: 1,
  scale: 1.1,
  samples: 8,
  blend: 0.55,
} as const;
export const GRADE = {
  saturation: 1.06,
  contrast: 1.03,
  shadowLift: 0.04,
  vignette: 0.08,
} as const;

const GradeShader = {
  name: 'CrewGrade',
  uniforms: {
    tDiffuse: { value: null as unknown },
    saturation: { value: GRADE.saturation },
    contrast: { value: GRADE.contrast },
    shadowTint: { value: new Color(SHADOW_LIFT) },
    shadowLift: { value: GRADE.shadowLift },
    vignette: { value: GRADE.vignette },
    // the per-time-of-day balance (setGrade): white balance, and the colour the brightest tones
    // lean toward
    tint: { value: new Color('#FFFFFF') },
    highlightTint: { value: new Color('#FFF4DC') },
    highlightAmount: { value: 0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
    }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float saturation;
    uniform float contrast;
    uniform vec3 shadowTint;
    uniform float shadowLift;
    uniform float vignette;
    uniform vec3 tint;
    uniform vec3 highlightTint;
    uniform float highlightAmount;
    varying vec2 vUv;
    void main() {
      vec4 texel = texture2D( tDiffuse, vUv );
      vec3 c = texel.rgb * tint;
      float luma = dot( c, vec3( 0.2126, 0.7152, 0.0722 ) );
      c = mix( vec3( luma ), c, saturation );
      c = ( c - 0.5 ) * contrast + 0.5;
      // Shadows drift toward a tone of the time of day (warm brown by day, blue at night) instead of grey.
      c = mix( c, shadowTint, shadowLift * ( 1.0 - smoothstep( 0.0, 0.55, luma ) ) );
      // The brightest tones lean toward the light of the hour (cream, peach, amber, lamp gold).
      c = mix( c, highlightTint, highlightAmount * smoothstep( 0.55, 1.0, luma ) );
      // Warm vignette: the corners lose a little blue and a little light.
      float edge = smoothstep( 0.35, 0.95, distance( vUv, vec2( 0.5 ) ) );
      c *= 1.0 - vignette * edge * vec3( 0.55, 0.8, 1.0 );
      gl_FragColor = vec4( clamp( c, 0.0, 1.0 ), texel.a );
    }`,
};

const probe = new Color();
const rgb = { r: 0, g: 0, b: 0 };

function displayColor(target: Color, hex: string): void {
  probe.set(hex).getRGB(rgb, SRGBColorSpace);
  target.setRGB(rgb.r, rgb.g, rgb.b, LinearSRGBColorSpace);
}

function hideFromAo(object: Object3D): boolean {
  const o = object as Object3D & {
    isSprite?: boolean;
    isPoints?: boolean;
    isLine?: boolean;
    isMesh?: boolean;
    material?: { transparent?: boolean } | { transparent?: boolean }[];
  };
  if (o.isSprite || o.isPoints || o.isLine) return true;
  if (o.userData.noAO || o.userData.isOutline) return true;
  if (o.isMesh && o.material) {
    const m = Array.isArray(o.material) ? o.material[0] : o.material;
    if (m?.transparent) return true;
  }
  return false;
}

class BackdropPass extends Pass {
  backdrop: Backdrop | null = null;

  constructor() {
    super();
    this.needsSwap = false;
  }

  render(renderer: WebGLRenderer, _write: unknown, read: WebGLRenderTarget): void {
    renderer.setRenderTarget(this.renderToScreen ? null : read);
    renderer.clear();
    this.backdrop?.render(renderer);
  }
}

export interface PassPlan {
  composer: boolean;
  backdrop: boolean;
  ao: boolean;
  bloom: boolean;
  grade: boolean;
  smaa: boolean;
}

export interface PostFxOptions {
  leanOff?: boolean;
}

const NO_PASSES: PassPlan = {
  composer: false,
  backdrop: false,
  ao: false,
  bloom: false,
  grade: false,
  smaa: false,
};

export function planPasses(s: {
  quality: GraphicsQuality;
  deskMode: boolean;
  backdrop: boolean;
  leanOff: boolean;
}): PassPlan {
  if (s.deskMode) return NO_PASSES;
  if (s.quality === 'off') {
    if (!s.leanOff) return NO_PASSES;
    return {
      composer: true,
      backdrop: s.backdrop,
      ao: false,
      bloom: false,
      grade: false,
      smaa: true,
    };
  }
  return {
    composer: true,
    backdrop: s.backdrop,
    ao: s.quality === 'high',
    bloom: true,
    grade: true,
    smaa: true,
  };
}

interface Passes {
  backdrop: BackdropPass;
  render: RenderPass;
  gtao: GTAOPass | null;
  bloom: UnrealBloomPass;
  grade: ShaderPass;
  smaa: SMAAPass;
}

export class PostFx {
  private backdrop: Backdrop | null = null;
  private composer: EffectComposer | null = null;
  private passes: Passes | null = null;
  private quality: GraphicsQuality = 'high';
  private deskMode = false;
  private suspended = false;
  private width = 1;
  private height = 1;
  builds = 0;

  constructor(
    private readonly renderer: WebGLRenderer,
    private readonly scene: Scene,
    private camera: Camera,
    private readonly options: PostFxOptions = {},
  ) {}

  get active(): boolean {
    return this.composer !== null;
  }

  get currentQuality(): GraphicsQuality {
    return this.quality;
  }

  get plan(): PassPlan | null {
    const p = this.passes;
    if (!p) return null;
    return {
      composer: true,
      backdrop: p.backdrop.enabled,
      ao: p.gtao?.enabled ?? false,
      bloom: p.bloom.enabled,
      grade: p.grade.enabled,
      smaa: p.smaa.enabled,
    };
  }

  get isSuspended(): boolean {
    return this.suspended;
  }

  get sceneTarget(): WebGLRenderTarget | null {
    return this.composer?.readBuffer ?? null;
  }

  setQuality(quality: GraphicsQuality): void {
    this.quality = quality;
    this.sync();
  }

  setCamera(camera: Camera): void {
    if (camera === this.camera) return;
    this.camera = camera;
    const p = this.passes;
    if (!p) return;
    p.render.camera = camera;
    if (p.gtao) {
      p.gtao.camera = camera;
      if (p.gtao.enabled) this.matchGtaoProjection(p.gtao);
    }
  }

  setDeskMode(on: boolean): void {
    if (on === this.deskMode) return;
    this.deskMode = on;
    this.sync();
  }

  setBackdrop(backdrop: Backdrop | null): void {
    if (backdrop === this.backdrop) return;
    this.backdrop = backdrop;
    this.sync();
  }

  setSuspended(on: boolean): void {
    if (on === this.suspended) return;
    this.suspended = on;
    this.applySize();
  }

  /** warm grade saturation (night is a little calmer) */
  setSaturation(value: number): void {
    const grade = this.passes?.grade;
    if (grade) grade.uniforms.saturation!.value = value;
  }

  private gradePreset: LightingPreset | null = null;

  setGrade(preset: LightingPreset): void {
    if (preset === this.gradePreset) return;
    this.gradePreset = preset;
    this.writeGrade();
  }

  private writeGrade(): void {
    const p = this.gradePreset;
    const grade = this.passes?.grade;
    if (!grade || !p) return;
    const u = grade.uniforms;
    const g = p.atmosphere.grade;
    u.saturation!.value = p.saturation;
    u.contrast!.value = g.contrast;
    displayColor(u.tint!.value as Color, g.tint);
    displayColor(u.shadowTint!.value as Color, g.shadow);
    u.shadowLift!.value = g.shadowLift;
    displayColor(u.highlightTint!.value as Color, g.highlight);
    u.highlightAmount!.value = g.highlightAmount;
  }

  resize(width: number, height: number): void {
    this.width = width;
    this.height = height;
    this.applySize();
  }

  /** The composer's targets at the canvas size (1 x 1 while suspended) */
  private applySize(): void {
    const composer = this.composer;
    if (!composer) return;
    if (this.suspended) {
      composer.setPixelRatio(1);
      composer.setSize(1, 1);
      this.passes?.gtao?.setSize(1, 1);
      return;
    }
    composer.setPixelRatio(this.renderer.getPixelRatio());
    composer.setSize(this.width, this.height);
    this.halveGtao();
  }

  // The AO pass works at half resolution (its g-buffer and its noise); everything else is full
  // size.
  private halveGtao(): void {
    const gtao = this.passes?.gtao;
    if (!gtao) return;
    if (!gtao.enabled || this.suspended) {
      gtao.setSize(1, 1);
      return;
    }
    const ratio = this.renderer.getPixelRatio();
    gtao.setSize(
      Math.max(1, Math.round((this.width * ratio) / 2)),
      Math.max(1, Math.round((this.height * ratio) / 2)),
    );
  }

  private sync(): void {
    const plan = planPasses({
      quality: this.quality,
      deskMode: this.deskMode,
      backdrop: this.backdrop !== null,
      leanOff: this.options.leanOff === true,
    });
    if (!plan.composer) {
      this.disposeComposer();
      return;
    }
    if (!this.composer) this.build();
    const p = this.passes;
    if (!p) return;
    p.backdrop.backdrop = this.backdrop;
    p.backdrop.enabled = plan.backdrop;
    p.render.clear = !plan.backdrop;
    if (plan.ao && !p.gtao) {
      p.gtao = this.makeGtao();
      // right after the room pass (the backdrop pass, when there is one, comes before it)
      this.composer?.insertPass(p.gtao, this.composer.passes.indexOf(p.render) + 1);
      // (insertPass sized it to the full canvas)
      this.halveGtao();
    } else if (p.gtao && p.gtao.enabled !== plan.ao) {
      p.gtao.enabled = plan.ao;
      if (plan.ao) this.matchGtaoProjection(p.gtao);
      this.halveGtao();
    }
    p.bloom.enabled = plan.bloom;
    p.grade.enabled = plan.grade;
    p.smaa.enabled = plan.smaa;
  }

  private build(): void {
    const renderer = this.renderer;
    const target = new WebGLRenderTarget(1, 1, { type: HalfFloatType });
    const composer = new EffectComposer(renderer, target);
    const backdrop = new BackdropPass();
    composer.addPass(backdrop);
    const render = new RenderPass(this.scene, this.camera);
    composer.addPass(render);
    const bloom = new UnrealBloomPass(
      new Vector2(this.width / 2, this.height / 2),
      BLOOM.strength,
      BLOOM.radius,
      BLOOM.threshold,
    );
    composer.addPass(bloom);
    composer.addPass(new OutputPass());
    const grade = new ShaderPass(GradeShader);
    composer.addPass(grade);
    const smaa = new SMAAPass();
    composer.addPass(smaa);
    this.composer = composer;
    this.passes = { backdrop, render, gtao: null, bloom, grade, smaa };
    this.builds++;
    this.writeGrade();
    this.applySize();
  }

  private makeGtao(): GTAOPass {
    const gtao = new GTAOPass(this.scene, this.camera, 1, 1);
    gtao.updateGtaoMaterial({
      radius: GTAO.radius,
      distanceExponent: GTAO.distanceExponent,
      thickness: GTAO.thickness,
      scale: GTAO.scale,
      samples: GTAO.samples,
    });
    gtao.blendIntensity = GTAO.blend;
    // Keep billboards, decals and outline hulls out of the AO g-buffer
    const patched = gtao as unknown as {
      _overrideVisibility: () => void;
      _visibilityCache: Object3D[];
    };
    patched._overrideVisibility = () => {
      this.scene.traverse((object) => {
        if (object.visible && hideFromAo(object)) {
          object.visible = false;
          patched._visibilityCache.push(object);
        }
      });
    };
    return gtao;
  }

  private matchGtaoProjection(gtao: GTAOPass): void {
    const perspective = (this.camera as Camera & { isPerspectiveCamera?: boolean })
      .isPerspectiveCamera
      ? 1
      : 0;
    const material = gtao.gtaoMaterial;
    if (material.defines.PERSPECTIVE_CAMERA === perspective) return;
    material.defines.PERSPECTIVE_CAMERA = perspective;
    material.needsUpdate = true;
  }

  render(dt: number): void {
    if (this.composer) {
      if (!this.suspended) this.composer.render(dt);
    } else if (this.backdrop) {
      const renderer = this.renderer;
      renderer.setRenderTarget(null);
      renderer.autoClear = false;
      renderer.clear();
      this.backdrop.render(renderer);
      renderer.render(this.scene, this.camera);
      renderer.autoClear = true;
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }

  private disposeComposer(): void {
    if (this.composer) {
      for (const pass of this.composer.passes) pass.dispose?.();
      this.composer.renderTarget1.dispose();
      this.composer.renderTarget2.dispose();
      this.composer.dispose?.();
    }
    this.composer = null;
    this.passes = null;
  }

  dispose(): void {
    this.disposeComposer();
  }
}
