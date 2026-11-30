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

/** Bloom: threshold just above 1 so lit surfaces never glow, only emissive materials do */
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

/** things the AO g-buffer pass must not draw: billboards, decals, glass-like, outlines, DOM-ish */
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
  constructor(private readonly backdrop: Backdrop) {
    super();
    this.needsSwap = false;
  }

  render(renderer: WebGLRenderer, _write: unknown, read: WebGLRenderTarget): void {
    renderer.setRenderTarget(this.renderToScreen ? null : read);
    renderer.clear();
    this.backdrop.render(renderer);
  }
}

export class PostFx {
  private backdrop: Backdrop | null = null;
  private composer: EffectComposer | null = null;
  private gtao: GTAOPass | null = null;
  private grade: ShaderPass | null = null;
  private quality: GraphicsQuality = 'high';
  private deskMode = false;
  private width = 1;
  private height = 1;

  constructor(
    private readonly renderer: WebGLRenderer,
    private readonly scene: Scene,
    private camera: Camera,
  ) {}

  get active(): boolean {
    return this.composer !== null;
  }

  get currentQuality(): GraphicsQuality {
    return this.quality;
  }

  get sceneTarget(): WebGLRenderTarget | null {
    return this.composer?.readBuffer ?? null;
  }

  setQuality(quality: GraphicsQuality): void {
    if (quality === this.quality && (this.composer !== null) === this.wantsComposer()) return;
    this.quality = quality;
    this.rebuild();
  }

  // Draw through another camera (Crew House: the overview is orthographic, first person is
  // perspective).
  setCamera(camera: Camera): void {
    if (camera === this.camera) return;
    this.camera = camera;
    // The passes were built for one projection (the AO pass reads it when it is made): build them
    // again.
    if (this.composer) this.rebuild();
  }

  setDeskMode(on: boolean): void {
    if (on === this.deskMode) return;
    this.deskMode = on;
    this.rebuild();
  }

  private wantsComposer(): boolean {
    return this.quality !== 'off' && !this.deskMode;
  }

  setBackdrop(backdrop: Backdrop | null): void {
    if (backdrop === this.backdrop) return;
    this.backdrop = backdrop;
    this.rebuild();
  }

  setSaturation(value: number): void {
    if (this.grade) this.grade.uniforms.saturation!.value = value;
  }

  private gradePreset: LightingPreset | null = null;

  setGrade(preset: LightingPreset): void {
    if (preset === this.gradePreset) return;
    this.gradePreset = preset;
    this.writeGrade();
  }

  private writeGrade(): void {
    const p = this.gradePreset;
    if (!this.grade || !p) return;
    const u = this.grade.uniforms;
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
    if (!this.composer) return;
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.composer.setSize(width, height);
    this.halveGtao();
  }

  private halveGtao(): void {
    if (!this.gtao) return;
    const ratio = this.renderer.getPixelRatio();
    this.gtao.setSize(
      Math.max(1, Math.round((this.width * ratio) / 2)),
      Math.max(1, Math.round((this.height * ratio) / 2)),
    );
  }

  private rebuild(): void {
    this.disposeComposer();
    if (!this.wantsComposer()) return;
    const renderer = this.renderer;
    const target = new WebGLRenderTarget(1, 1, { type: HalfFloatType });
    const composer = new EffectComposer(renderer, target);
    if (this.backdrop) composer.addPass(new BackdropPass(this.backdrop));
    const renderPass = new RenderPass(this.scene, this.camera);
    renderPass.clear = this.backdrop === null;
    composer.addPass(renderPass);

    if (this.quality === 'high') {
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
      composer.addPass(gtao);
      this.gtao = gtao;
    }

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
    this.grade = grade;
    this.writeGrade();
    composer.addPass(new SMAAPass());

    this.composer = composer;
    this.resize(this.width, this.height);
  }

  /** Draw one frame: through the composer when it is on, else straight to the canvas */
  render(dt: number): void {
    if (this.composer) {
      this.composer.render(dt);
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
    this.gtao = null;
    this.grade = null;
  }

  dispose(): void {
    this.disposeComposer();
  }
}
