import {
  Color,
  CylinderGeometry,
  Group,
  InstancedMesh,
  Material,
  Mesh,
  MeshToonMaterial,
  Object3D,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
  TorusGeometry,
  Vector3,
  type Texture,
} from 'three';
import { GLOW_DECAY_MS, GLOW_PER_BEAN, JAR_BEAN_SLOTS, jarBeanCount } from '../../shared/beans/jar';
import { toonMaterial } from './style/toon';
import { makeGlowTexture } from './textures';

/** Jar size in metres: a squat mason jar next to the coffee machine */
const JAR_RADIUS = 0.07;
const JAR_HEIGHT = 0.19;
/** Beans stay inside this radius and between these heights */
const BEAN_AREA = 0.054;
const BEAN_FLOOR = 0.015;
const BEAN_LAYER = 0.0185;
const BEANS_PER_LAYER = 14;

const ROAST = ['#94592B', '#7F4A22', '#A5683A'] as const;
const GLASS = '#CFE9F7';
const BAND = '#C9A24B';
const GLOW = '#FFB752';

const GLOW_OPACITY = 0.4;
const BEAN_LIGHT = 0.85;

const _p = new Vector3();
const _e = new Object3D();

function jitter(a: number, b: number): number {
  let h = (a * 2_654_435_761 + b * 40_503) | 0;
  h = Math.imul(h ^ (h >>> 15), 2_246_822_519);
  return ((h ^ (h >>> 13)) >>> 0) / 4_294_967_296;
}

export class BeanJar {
  readonly group = new Group();
  private readonly beans: InstancedMesh;
  private readonly beanMaterial: MeshToonMaterial;
  private readonly glow: Sprite;
  private readonly glowTexture: Texture;
  private readonly materials: Material[] = [];
  private level = 0;
  private lastT = 0;
  private fill = 0;

  constructor() {
    this.group.name = 'BeanJar';

    // Glass: a see-through body, a base, and a brass band round the neck
    const glass = toonMaterial(GLASS, { unique: true });
    glass.transparent = true;
    glass.opacity = 0.26;
    glass.depthWrite = false;
    this.materials.push(glass);
    const body = new Mesh(
      new CylinderGeometry(JAR_RADIUS, JAR_RADIUS * 0.94, JAR_HEIGHT, 24),
      glass,
    );
    body.position.y = JAR_HEIGHT / 2;
    body.renderOrder = 2;
    this.group.add(body);

    const band = toonMaterial(BAND, { unique: true });
    this.materials.push(band);
    const ring = new Mesh(new TorusGeometry(JAR_RADIUS * 0.98, 0.0045, 8, 28), band);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = JAR_HEIGHT - 0.004;
    ring.castShadow = true;
    this.group.add(ring);

    // Beans: flattened ellipsoids in three roasts, laid in rings from the floor up
    const beanMat = toonMaterial('#FFFFFF', { unique: true });
    beanMat.emissive.set(GLOW);
    beanMat.emissiveIntensity = 0;
    this.beanMaterial = beanMat;
    this.materials.push(beanMat);
    const geometry = new SphereGeometry(0.0155, 8, 6);
    this.beans = new InstancedMesh(geometry, beanMat, JAR_BEAN_SLOTS);
    this.beans.castShadow = false;
    this.beans.receiveShadow = false;
    const color = new Color();
    for (let i = 0; i < JAR_BEAN_SLOTS; i++) {
      const layer = Math.floor(i / BEANS_PER_LAYER);
      const k = i % BEANS_PER_LAYER;
      // Vogel's spiral fills the circle evenly; every layer is turned a little so beans do not
      // stack in columns
      const r = BEAN_AREA * Math.sqrt((k + 0.5) / BEANS_PER_LAYER) * (0.9 + 0.1 * jitter(i, 1));
      const a = k * 2.399963 + layer * 0.85 + jitter(i, 2) * 0.4;
      _p.set(
        Math.cos(a) * r,
        BEAN_FLOOR + layer * BEAN_LAYER + jitter(i, 3) * 0.004,
        Math.sin(a) * r,
      );
      _e.position.copy(_p);
      _e.rotation.set(
        jitter(i, 4) * 0.8 - 0.4,
        jitter(i, 5) * Math.PI * 2,
        jitter(i, 6) * 0.8 - 0.4,
      );
      _e.scale.set(1, 0.72, 0.8);
      _e.updateMatrix();
      this.beans.setMatrixAt(i, _e.matrix);
      this.beans.setColorAt(i, color.set(ROAST[Math.floor(jitter(i, 7) * ROAST.length)]!));
    }
    this.beans.instanceMatrix.needsUpdate = true;
    if (this.beans.instanceColor) this.beans.instanceColor.needsUpdate = true;
    this.beans.count = 0;
    this.beans.frustumCulled = false;
    this.beans.userData.keep = true;
    this.beans.matrixAutoUpdate = false;
    this.group.add(this.beans);

    // The glow: a warm additive halo behind the jar, faded in and out by `pulse`
    this.glowTexture = makeGlowTexture();
    const glowMat = new SpriteMaterial({
      map: this.glowTexture,
      color: GLOW,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      depthTest: false, // a halo over the counter, not cut off by it
      toneMapped: false,
    });
    this.materials.push(glowMat);
    this.glow = new Sprite(glowMat);
    this.glow.scale.set(0.75, 0.75, 1);
    this.glow.position.y = JAR_HEIGHT * 0.5;
    this.glow.visible = false;
    this.glow.raycast = () => undefined;
    this.glow.renderOrder = 3;
    this.group.add(this.glow);

    for (const child of this.group.children) child.userData.keep = true;
    this.group.userData.keep = true;
  }

  /** 0 (empty) .. 1 (full): how many beans show */
  setFill(fill: number): void {
    this.fill = fill;
    this.beans.count = jarBeanCount(fill);
  }

  get fillNow(): number {
    return this.fill;
  }

  get beansShown(): number {
    return this.beans.count;
  }

  pulse(strength = GLOW_PER_BEAN): void {
    this.level = Math.min(1, this.level + strength);
    this.glow.visible = true;
  }

  update(t: number, reducedMotion: boolean): boolean {
    const dt = Math.max(0, Math.min(0.25, t - this.lastT));
    this.lastT = t;
    if (this.level <= 0) {
      if (this.glow.visible) this.glow.visible = false;
      return false;
    }
    this.level = Math.max(0, this.level - (dt * 1000) / GLOW_DECAY_MS);
    // reduced motion: no pulsing, only a short steady glow
    const k = reducedMotion ? (this.level > 0 ? 0.5 : 0) : this.level;
    (this.glow.material as SpriteMaterial).opacity = GLOW_OPACITY * k;
    this.beanMaterial.emissiveIntensity = BEAN_LIGHT * k;
    if (this.level <= 0) {
      this.glow.visible = false;
      this.beanMaterial.emissiveIntensity = 0;
    }
    return this.level > 0;
  }

  get animating(): boolean {
    return this.level > 0;
  }

  mouthWorld(out: Vector3): Vector3 {
    this.group.updateWorldMatrix(true, false);
    return out.set(0, JAR_HEIGHT + 0.02, 0).applyMatrix4(this.group.matrixWorld);
  }

  dispose(): void {
    this.beans.dispose();
    this.beans.geometry.dispose();
    this.glowTexture.dispose();
    for (const m of this.materials) m.dispose();
    for (const child of this.group.children) {
      const mesh = child as Mesh;
      if (mesh.isMesh && mesh !== (this.beans as unknown as Mesh)) mesh.geometry.dispose();
    }
    this.group.removeFromParent();
  }
}
