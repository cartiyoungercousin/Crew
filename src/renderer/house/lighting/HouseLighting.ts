// The house's lights (Crew House C5)

import {
  Color,
  DirectionalLight,
  Group,
  HemisphereLight,
  Matrix4,
  OrthographicCamera,
  PCFShadowMap,
  PointLight,
  Vector3,
  type Scene,
  type WebGLRenderer,
} from 'three';
import { LAMP_COLOR, LIGHTING_PRESETS, type LightingPreset } from '../../shared/theme/sceneTokens';
import { neutralPrecompensate, type ShadowQuality } from '../../office/scene/style/lighting';
import { LightingFade, type Lighting } from '../../office/scene/style/timeOfDay';

export const MAX_HOUSE_LAMPS = 6;
export const LAMP_INTENSITY = 1.1;
export const LAMP_DECAY = 1;
const LAMP_DISTANCE = 8;
// A house is bigger and emptier than the office room: a moonlit night needs a little more light to
// read.
const NIGHT_KEY_BOOST = 1.1;
const NIGHT_HEMI_BOOST = 0.75;
const INTERIOR_HEMI_DAY = 0.08;
const INTERIOR_HEMI_NIGHT = 0.4;
/** The lamp factor of the golden hour: the lamps start to come on there, but it is not dark yet */
const GOLDEN_LAMPS = LIGHTING_PRESETS.golden.lamps;

export function darkness(lamps: number): number {
  return Math.min(1, Math.max(0, (lamps - GOLDEN_LAMPS) / (1 - GOLDEN_LAMPS)));
}

export function lampLevel(lamps: number): number {
  return Math.min(1, Math.max(0, lamps)) * (0.5 + 0.5 * darkness(lamps));
}
const INTERIOR_WARM = '#FFE2BC';
const SHADOW_SIZE: Record<ShadowQuality, number> = { high: 2048, low: 1024, off: 1024 };
export const HOUSE_KEY_Z = -5.5;
export function houseKeyOffset(
  offset: readonly [number, number, number],
): [number, number, number] {
  return [offset[0], offset[1], HOUSE_KEY_Z];
}
export const HOUSE_HEMI_BOOST = 1.2;
const GROUND_Y = -0.3;

const WARM = new Color(INTERIOR_WARM);
// The ground colour a ceiling is lit by indoors by day: warm plaster white.
const CEILING_FILL = new Color('#FFF1DA');
const CEILING_FILL_GAIN = 0.2;

export interface ShadowBox {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
}

export class HouseLighting {
  readonly key = new DirectionalLight(0xffffff, 1.5);
  readonly hemi = new HemisphereLight(0xffffff, 0xffffff, 1.5);
  readonly group = new Group();
  readonly fade = new LightingFade(LIGHTING_PRESETS.day);

  private readonly lamps: PointLight[] = [];
  private readonly background = new Color(LIGHTING_PRESETS.day.background);
  private readonly clearColor = new Color(LIGHTING_PRESETS.day.background);
  private compensate = true;
  private flat = true;
  private quality: ShadowQuality = 'high';
  shadowPeriodMs = 2000;
  private interior = 0;
  private shadowDirty = true;
  private shadowSince = 0;
  private box: ShadowBox = { minX: 0, maxX: 40, minY: -4, maxY: 12, minZ: 0, maxZ: 48 };
  private readonly center = new Vector3(20, 0, 20);

  constructor(private readonly scene: Scene) {
    this.group.name = 'HouseLighting';
    this.key.castShadow = true;
    this.key.shadow.bias = -0.0004;
    this.key.shadow.normalBias = 0.04;
    this.key.shadow.radius = 3;
    this.key.shadow.mapSize.set(SHADOW_SIZE.high, SHADOW_SIZE.high);
    this.group.add(this.key, this.key.target, this.hemi);
    for (let i = 0; i < MAX_HOUSE_LAMPS; i++) {
      const lamp = new PointLight(LAMP_COLOR, 0, LAMP_DISTANCE, LAMP_DECAY);
      lamp.castShadow = false;
      this.lamps.push(lamp);
      this.group.add(lamp);
    }
    scene.add(this.group);
    this.apply(this.fade.current);
  }

  setTarget(lighting: Lighting, instant = false): void {
    if (this.fade.setTarget(lighting, instant)) this.apply(this.fade.current);
  }

  get night(): number {
    return this.fade.current.lamps;
  }

  get saturation(): number {
    return this.fade.current.saturation;
  }

  get clear(): Color {
    return this.clearColor;
  }

  /** Fit the key light's shadow camera to a box (the building), refreshing the shadow map */
  setShadowBox(box: ShadowBox): void {
    this.box = box;
    this.center.set(
      (box.minX + box.maxX) / 2,
      (box.minY + box.maxY) / 2,
      (box.minZ + box.maxZ) / 2,
    );
    this.apply(this.fade.current);
    this.invalidateShadows();
  }

  invalidateShadows(): void {
    this.shadowDirty = true;
  }

  setBackgroundCompensation(on: boolean): void {
    if (on === this.compensate) return;
    this.compensate = on;
    this.apply(this.fade.current);
  }

  /** A flat clear colour (graphics low / off: no animated sky) or none (the backdrop paints the sky) */
  setFlatBackground(on: boolean): void {
    this.flat = on;
    this.scene.background = on ? this.clearColor : null;
  }

  setQuality(quality: ShadowQuality, renderer: WebGLRenderer): void {
    this.quality = quality;
    const on = quality !== 'off';
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = PCFShadowMap;
    renderer.shadowMap.autoUpdate = false;
    this.key.castShadow = true;
    this.key.shadow.intensity = on ? 1 : 0;
    const size = SHADOW_SIZE[quality];
    // (off: the hidden map keeps its size; it is not drawn, so there is nothing to gain from making
    // a new one)
    if (on && this.key.shadow.mapSize.x !== size) {
      this.key.shadow.mapSize.set(size, size);
      this.key.shadow.map?.dispose();
      this.key.shadow.map = null;
    }
    this.shadowDirty = true;
  }

  /** Warm point lights over lamps (world positions; up to MAX_HOUSE_LAMPS, the rest stay dark) */
  setLamps(positions: readonly { x: number; y: number; z: number }[]): void {
    this.lamps.forEach((lamp, i) => {
      const p = positions[i];
      lamp.userData.on = !!p;
      if (p) lamp.position.set(p.x, p.y, p.z);
    });
    this.applyLamps();
  }

  setInterior(k: number): void {
    const v = Math.min(1, Math.max(0, k));
    if (Math.abs(v - this.interior) < 0.01) return;
    this.interior = v;
    this.apply(this.fade.current);
  }

  private applyLamps(): void {
    const factor = lampLevel(this.fade.current.lamps);
    for (const lamp of this.lamps) lamp.intensity = lamp.userData.on ? LAMP_INTENSITY * factor : 0;
  }

  update(dt: number, nowMs: number, renderer: WebGLRenderer): boolean {
    const changed = this.fade.step(dt);
    if (changed) this.apply(this.fade.current);
    if (
      this.quality !== 'off' &&
      (this.shadowDirty || nowMs - this.shadowSince > this.shadowPeriodMs)
    ) {
      renderer.shadowMap.needsUpdate = true;
      this.shadowDirty = false;
      this.shadowSince = nowMs;
    }
    return changed;
  }

  private apply(p: LightingPreset): void {
    this.key.color.set(p.keyColor);
    const night = darkness(p.lamps);
    this.key.intensity = p.keyIntensity * (1 + NIGHT_KEY_BOOST * night);
    // The presets' offsets are sized for a small room; stretch them to the house
    const k = 2.4;
    const [ox, oy, oz] = houseKeyOffset(p.keyOffset);
    this.key.position.set(
      this.center.x + ox * k,
      this.center.y + oy * k + 6,
      this.center.z + oz * k,
    );
    this.key.target.position.copy(this.center);
    this.key.target.updateMatrixWorld();
    this.key.updateMatrixWorld();
    this.fitShadowCamera();
    this.hemi.color.set(p.hemiSky);
    this.hemi.groundColor.set(p.hemiGround);
    if (this.interior > 0) {
      this.hemi.color.lerp(WARM, this.interior * 0.3);
      this.hemi.groundColor.lerp(WARM, this.interior * 0.2);
      // A ceiling faces straight down
      this.hemi.groundColor.lerp(CEILING_FILL, this.interior * CEILING_FILL_GAIN * (1 - night));
    }
    this.hemi.intensity =
      p.hemiIntensity *
      HOUSE_HEMI_BOOST *
      (1 + NIGHT_HEMI_BOOST * night) *
      (1 + (INTERIOR_HEMI_DAY + (INTERIOR_HEMI_NIGHT - INTERIOR_HEMI_DAY) * night) * this.interior);
    this.background.set(p.background);
    this.clearColor.copy(this.compensate ? neutralPrecompensate(this.background) : this.background);
    this.scene.background = this.flat ? this.clearColor : null;
    this.applyLamps();
    this.shadowDirty = true;
  }

  private fitShadowCamera(): void {
    const cam = this.key.shadow.camera as OrthographicCamera;
    const eye = this.key.position;
    const view = new Matrix4().lookAt(eye, this.key.target.position, new Vector3(0, 1, 0));
    view.setPosition(eye);
    const inverse = view.clone().invert();
    const p = new Vector3();
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    const b = this.box;
    const grow = (): void => {
      minX = Math.min(minX, p.x);
      maxX = Math.max(maxX, p.x);
      minY = Math.min(minY, p.y);
      maxY = Math.max(maxY, p.y);
      minZ = Math.min(minZ, p.z);
      maxZ = Math.max(maxZ, p.z);
    };
    // The light travels from the key to the target
    const dir = this.key.target.position.clone().sub(this.key.position).normalize();
    for (const x of [b.minX, b.maxX])
      for (const z of [b.minZ, b.maxZ])
        for (const y of [b.minY, b.maxY]) {
          p.set(x, y, z).applyMatrix4(inverse);
          grow();
          if (y === b.maxY && dir.y < -0.05) {
            const t = (y - GROUND_Y) / -dir.y;
            p.set(x + dir.x * t, GROUND_Y, z + dir.z * t).applyMatrix4(inverse);
            grow();
          }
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
  }
}
