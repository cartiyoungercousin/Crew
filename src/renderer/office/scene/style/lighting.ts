import {
  Color,
  DirectionalLight,
  Group,
  HemisphereLight,
  Matrix4,
  MeshBasicMaterial,
  OrthographicCamera,
  PCFShadowMap,
  PointLight,
  Vector3,
  type Scene,
  type WebGLRenderer,
} from 'three';
import {
  LAMP_COLOR,
  LIGHTING_PRESETS,
  type LightingPreset,
} from '../../../shared/theme/sceneTokens';
import { WALL_HEIGHT } from '../layout';
import { LightingFade, type BlendMove, type Lighting, type SkyBlend } from './timeOfDay';

export const MAX_DESK_LAMPS = 8;
const LAMP_INTENSITY = 0.9;
const LAMP_DISTANCE = 2.6;
const LAMP_HEIGHT = 0.95;
const WARM_LAMPS = 0.9;
const WARM_MIX = 0.3;
const WARM_TINT = new Color('#FFC890');

export type ShadowQuality = 'high' | 'low' | 'off';

export function neutralPrecompensate(color: Color): Color {
  const min = Math.min(color.r, color.g, color.b);
  // Toe: offset = x - 6.25 x^2 for x < 0.08, else 0.04. Solving c' = c - offset for c:
  const d = min < 0.04 ? Math.sqrt(min) / 2.5 - min : 0.04;
  return new Color(color.r + d, color.g + d, color.b + d);
}

const SHADOW_MAP_SIZE: Record<ShadowQuality, number> = { high: 2048, low: 1024, off: 1024 };

export class LightingRig {
  readonly key = new DirectionalLight(0xffffff, 1.5);
  readonly hemi = new HemisphereLight(0xffffff, 0xffffff, 1.5);
  readonly group = new Group();
  readonly fade = new LightingFade(LIGHTING_PRESETS.day);

  private readonly lamps: PointLight[] = [];
  private readonly glassMaterial: MeshBasicMaterial;
  private roomCenter = new Vector3(4, 0.5, 4);
  private roomSize = { width: 8, depth: 8 };
  // the shadow map is stale: render it on the next frame.
  private shadowDirty = true;
  private shadowSince = 0;
  private quality: ShadowQuality = 'high';
  private compensateBackground = true;
  private readonly background = new Color(LIGHTING_PRESETS.day.background);
  private readonly clearColor = new Color(LIGHTING_PRESETS.day.background);
  private flatBackground = true;

  constructor(private readonly scene: Scene) {
    this.group.name = 'LightingRig';
    this.key.castShadow = true;
    this.key.shadow.bias = -0.0004;
    this.key.shadow.normalBias = 0.03;
    this.key.shadow.radius = 3;
    this.key.shadow.mapSize.set(SHADOW_MAP_SIZE.high, SHADOW_MAP_SIZE.high);
    this.group.add(this.key, this.key.target, this.hemi);

    for (let i = 0; i < MAX_DESK_LAMPS; i++) {
      const lamp = new PointLight(LAMP_COLOR, 0, LAMP_DISTANCE, 2);
      lamp.castShadow = false;
      this.lamps.push(lamp);
      this.group.add(lamp);
    }

    this.glassMaterial = new MeshBasicMaterial({ color: new Color(LIGHTING_PRESETS.day.window) });
    this.glassMaterial.toneMapped = false;

    scene.add(this.group);
    this.apply(this.fade.current);
  }

  get glassMat(): MeshBasicMaterial {
    return this.glassMaterial;
  }

  /** Tell the rig how big the room is (rebuilds the shadow frustum) */
  setRoom(width: number, depth: number): void {
    this.roomSize = { width, depth };
    this.roomCenter.set(width / 2, 0.5, depth / 2);
    this.apply(this.fade.current);
    this.invalidateShadows();
  }

  setBackgroundCompensation(on: boolean): void {
    if (on === this.compensateBackground) return;
    this.compensateBackground = on;
    this.apply(this.fade.current);
  }

  // Flat clear colour on (no backdrop: graphics low or off) or off (the animated backdrop draws the
  // sky).
  setFlatBackground(on: boolean): void {
    if (on === this.flatBackground) return;
    this.flatBackground = on;
    this.scene.background = on ? this.clearColor : null;
  }

  invalidateShadows(): void {
    this.shadowDirty = true;
  }

  setQuality(quality: ShadowQuality, renderer: WebGLRenderer): void {
    this.quality = quality;
    const on = quality !== 'off';
    renderer.shadowMap.enabled = on;
    renderer.shadowMap.type = PCFShadowMap;
    renderer.shadowMap.autoUpdate = false;
    this.key.castShadow = on;
    const size = SHADOW_MAP_SIZE[quality];
    if (this.key.shadow.mapSize.x !== size) {
      this.key.shadow.mapSize.set(size, size);
      this.key.shadow.map?.dispose();
      this.key.shadow.map = null;
    }
    this.shadowDirty = true;
  }

  setTarget(lighting: Lighting, instant = false): void {
    if (this.fade.setTarget(lighting, instant)) this.apply(this.fade.current);
  }

  setBlend(blend: SkyBlend, how: BlendMove): void {
    if (this.fade.setBlend(blend, how)) this.apply(this.fade.current);
  }

  private warmth = 0;

  setWarmth(k: number): void {
    const next = Math.min(1, Math.max(0, k));
    if (next === this.warmth) return;
    this.warmth = next;
    this.apply(this.fade.current);
  }

  // The room theme's tint (themes.ts): the key light and the fill turn a little toward it.
  private themeTint: Color | null = null;
  private themeMix = 0;

  setThemeTint(color: string | null, mix: number): void {
    const next = color !== null && mix > 0 ? new Color(color) : null;
    const nextMix = next ? Math.min(0.25, Math.max(0, mix)) : 0;
    if (
      (next === null && this.themeTint === null) ||
      (next !== null &&
        this.themeTint !== null &&
        next.equals(this.themeTint) &&
        nextMix === this.themeMix)
    )
      return;
    this.themeTint = next;
    this.themeMix = nextMix;
    this.apply(this.fade.current);
  }

  get lampFactor(): number {
    return Math.max(this.fade.current.lamps, this.warmth * WARM_LAMPS);
  }

  get saturation(): number {
    return this.fade.current.saturation;
  }

  get backgroundColor(): Color {
    return this.background;
  }

  setDeskLamps(
    positions: readonly { x: number; y: number; z: number; reach?: number; power?: number }[],
  ): void {
    this.lamps.forEach((lamp, i) => {
      const p = positions[i];
      lamp.userData.on = !!p;
      lamp.userData.power = p?.power ?? 1;
      lamp.distance = p?.reach ?? LAMP_DISTANCE;
      if (p) lamp.position.set(p.x, p.y + LAMP_HEIGHT - 0.6, p.z);
    });
    this.applyLamps();
  }

  // 1 = the lighting the time of day asks for; less dims the key light, the fill and the lamps
  // together.
  private lightLevel = 1;

  setLightLevel(level: number): void {
    const next = Math.min(1, Math.max(0, level));
    if (next === this.lightLevel) return;
    this.lightLevel = next;
    const p = this.fade.current;
    this.key.intensity = p.keyIntensity * next;
    this.hemi.intensity = p.hemiIntensity * next;
    this.applyLamps();
  }

  private applyLamps(): void {
    const factor = this.lampFactor * this.lightLevel;
    for (const lamp of this.lamps)
      lamp.intensity = lamp.userData.on
        ? LAMP_INTENSITY * factor * ((lamp.userData.power as number | undefined) ?? 1)
        : 0;
  }

  update(dt: number, nowMs: number, renderer: WebGLRenderer): boolean {
    const changed = this.fade.step(dt);
    if (changed) this.apply(this.fade.current);
    // refresh the static shadow map when stale, and a few times a second while chairs move
    if (this.quality !== 'off' && (this.shadowDirty || nowMs - this.shadowSince > 250)) {
      renderer.shadowMap.needsUpdate = true;
      this.shadowDirty = false;
      this.shadowSince = nowMs;
    }
    return changed;
  }

  /** Write one preset (possibly mid-fade) onto the lights and materials */
  private apply(p: LightingPreset): void {
    this.key.color.set(p.keyColor);
    if (this.warmth > 0) this.key.color.lerp(WARM_TINT, this.warmth * WARM_MIX);
    if (this.themeTint) this.key.color.lerp(this.themeTint, this.themeMix);
    this.key.intensity = p.keyIntensity * this.lightLevel;
    this.key.position.set(
      this.roomCenter.x + p.keyOffset[0],
      this.roomCenter.y + p.keyOffset[1],
      this.roomCenter.z + p.keyOffset[2],
    );
    this.key.target.position.copy(this.roomCenter);
    this.key.target.updateMatrixWorld();
    this.key.updateMatrixWorld();
    this.fitShadowCamera();
    this.hemi.color.set(p.hemiSky);
    this.hemi.groundColor.set(p.hemiGround);
    if (this.warmth > 0) {
      this.hemi.color.lerp(WARM_TINT, this.warmth * WARM_MIX);
      this.hemi.groundColor.lerp(WARM_TINT, this.warmth * WARM_MIX * 0.5);
    }
    if (this.themeTint) {
      this.hemi.color.lerp(this.themeTint, this.themeMix);
      this.hemi.groundColor.lerp(this.themeTint, this.themeMix * 0.5);
    }
    this.hemi.intensity = p.hemiIntensity * this.lightLevel;
    this.background.set(p.background);
    // Through the composer the clear colour is tone mapped by the output pass
    this.clearColor.copy(
      this.compensateBackground ? neutralPrecompensate(this.background) : this.background,
    );
    this.scene.background = this.flatBackground ? this.clearColor : null;
    this.glassMaterial.color.set(p.window).multiplyScalar(1.3);
    this.applyLamps();
    this.shadowDirty = true;
  }

  // Fit the key light's orthographic shadow camera around the room box (+1 margin).
  private fitShadowCamera(): void {
    const cam = this.key.shadow.camera as OrthographicCamera;
    const eye = this.key.position;
    const target = this.key.target.position;
    const view = new Matrix4().lookAt(eye, target, new Vector3(0, 1, 0));
    view.setPosition(eye);
    const inverse = view.clone().invert();
    const p = new Vector3();
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    const { width, depth } = this.roomSize;
    for (const x of [0, width])
      for (const z of [0, depth])
        for (const y of [-0.2, WALL_HEIGHT]) {
          p.set(x, y, z).applyMatrix4(inverse);
          minX = Math.min(minX, p.x);
          maxX = Math.max(maxX, p.x);
          minY = Math.min(minY, p.y);
          maxY = Math.max(maxY, p.y);
          minZ = Math.min(minZ, p.z);
          maxZ = Math.max(maxZ, p.z);
        }
    cam.left = minX - 1;
    cam.right = maxX + 1;
    cam.bottom = minY - 1;
    cam.top = maxY + 1;
    cam.near = Math.max(0.1, -maxZ - 1);
    cam.far = -minZ + 1;
    cam.updateProjectionMatrix();
  }

  dispose(): void {
    this.scene.remove(this.group);
    for (const lamp of this.lamps) lamp.dispose();
    this.key.dispose();
    this.hemi.dispose();
    this.glassMaterial.dispose();
  }
}
