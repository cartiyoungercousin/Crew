import {
  AdditiveBlending,
  CanvasTexture,
  CapsuleGeometry,
  Color,
  ConeGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  SphereGeometry,
  SRGBColorSpace,
  Sprite,
  SpriteMaterial,
  Vector3,
} from 'three';
import { addOutline } from '../scene/style/outline';
import { toonMaterial } from '../scene/style/toon';
import { REST_KNOBS, emberPose, type EmberKnobs, type EmberPose } from './emberPose';

export const FUR = '#EC7B2E';
export const FUR_LIGHT = '#F6A35A';
export const CREAM = '#FFF1DB';
export const SOCK = '#3B2A24';
export const NOSE = '#2A1D1A';
/** Hair-thin outline: the fox is a fifth of a metre tall, so the props' 1 cm ink would swallow him */
const OUTLINE = 0.0035;

const sphere = new SphereGeometry(1, 14, 10);
const cone = new ConeGeometry(1, 1, 10);
const capsule = new CapsuleGeometry(0.014, 0.07, 3, 8);
const scratch = new Vector3();

let glowTexture: CanvasTexture | null = null;
function glowMap(): CanvasTexture {
  if (glowTexture) return glowTexture;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,236,170,1)');
  g.addColorStop(0.28, 'rgba(255,200,110,0.55)');
  g.addColorStop(1, 'rgba(255,170,80,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  glowTexture = new CanvasTexture(c);
  glowTexture.colorSpace = SRGBColorSpace;
  return glowTexture;
}

function part(
  parent: Object3D,
  geometry: Mesh['geometry'],
  material: Mesh['material'],
  at: [number, number, number],
  scale: [number, number, number] = [1, 1, 1],
  outline = true,
): Mesh {
  const m = new Mesh(geometry, material);
  m.userData.noOutline = !outline;
  m.position.set(...at);
  m.scale.set(...scale);
  m.castShadow = false;
  m.receiveShadow = false;
  parent.add(m);
  return m;
}

export class EmberFox {
  readonly group = new Group();
  // the knobs he is easing toward, and the ones he shows now.
  target: EmberKnobs = { ...REST_KNOBS };
  readonly knobs: EmberKnobs = { ...REST_KNOBS };
  pose: EmberPose = emberPose(REST_KNOBS);

  private readonly body = new Group();
  private readonly neck = new Group();
  private readonly earL = new Group();
  private readonly earR = new Group();
  private readonly legs: Record<'fl' | 'fr' | 'bl' | 'br', Group> = {
    fl: new Group(),
    fr: new Group(),
    bl: new Group(),
    br: new Group(),
  };
  private readonly tail: Group[] = [new Group(), new Group(), new Group(), new Group()];
  private readonly eyes: Mesh[] = [];
  private readonly sparkles: Mesh[] = [];
  private readonly glow: Sprite;
  private readonly glowMaterial: SpriteMaterial;
  private readonly tipMaterial: MeshBasicMaterial;

  constructor() {
    this.group.name = 'Ember';
    const fur = toonMaterial(FUR);
    const light = toonMaterial(FUR_LIGHT);
    const cream = toonMaterial(CREAM);
    const sock = toonMaterial(SOCK);
    const nose = toonMaterial(NOSE);
    const eyeMat = toonMaterial('#1F1512');
    const inner = toonMaterial('#F4B9A0');

    this.group.add(this.body);
    part(this.body, sphere, fur, [0, 0, 0], [0.058, 0.058, 0.118]);
    part(this.body, sphere, light, [0, 0.014, -0.012], [0.05, 0.04, 0.09]);
    part(this.body, sphere, cream, [0, -0.02, 0.072], [0.045, 0.04, 0.05]);
    part(this.body, sphere, fur, [0, 0.004, -0.072], [0.062, 0.062, 0.07]);

    this.neck.position.set(0, 0.032, 0.092);
    this.body.add(this.neck);
    part(this.neck, sphere, fur, [0, 0.026, 0.026], [0.054, 0.048, 0.052]);
    // a tapered snout and a dark nose
    const snout = part(this.neck, cone, light, [0, 0.016, 0.078], [0.03, 0.062, 0.03]);
    snout.rotation.x = Math.PI / 2;
    part(this.neck, sphere, cream, [0, 0.008, 0.07], [0.022, 0.014, 0.028]);
    part(this.neck, sphere, nose, [0, 0.017, 0.112], [0.0115, 0.0095, 0.0105], false);
    // cheek ruffs
    for (const side of [1, -1]) {
      const cheek = part(this.neck, cone, cream, [side * 0.044, 0.012, 0.03], [0.02, 0.034, 0.02]);
      cheek.rotation.z = -side * 1.35;
      cheek.rotation.x = 0.2;
    }
    // eyes (they squash shut when he sleeps) and a tiny highlight in each
    for (const side of [1, -1]) {
      const eye = part(
        this.neck,
        sphere,
        eyeMat,
        [side * 0.026, 0.036, 0.062],
        [0.0085, 0.0095, 0.006],
        false,
      );
      this.eyes.push(eye);
      const spark = part(
        this.neck,
        sphere,
        toonMaterial('#FFFFFF'),
        [side * 0.0235, 0.0395, 0.0665],
        [0.003, 0.003, 0.002],
        false,
      );
      this.sparkles.push(spark);
    }
    // ears: a dark back with a pink inside, each on its own pivot so it can flick
    for (const [side, pivot] of [
      [1, this.earL],
      [-1, this.earR],
    ] as const) {
      pivot.position.set(side * 0.03, 0.062, 0.012);
      this.neck.add(pivot);
      part(pivot, cone, sock, [0, 0.034, 0], [0.026, 0.074, 0.016]);
      part(pivot, cone, inner, [0, 0.03, 0.006], [0.016, 0.052, 0.008], false);
    }

    const hips: [keyof typeof this.legs, number, number, number][] = [
      ['fl', 0.034, -0.012, 0.07],
      ['fr', -0.034, -0.012, 0.07],
      ['bl', 0.038, -0.004, -0.074],
      ['br', -0.038, -0.004, -0.074],
    ];
    for (const [name, x, y, z] of hips) {
      const hip = this.legs[name];
      hip.position.set(x, y, z);
      this.body.add(hip);
      part(hip, capsule, sock, [0, -0.045, 0]);
    }

    const root = this.tail[0]!;
    root.position.set(0, 0.012, -0.118);
    this.body.add(root);
    const sizes: [number, number][] = [
      [0.04, 0.062],
      [0.05, 0.07],
      [0.05, 0.07],
      [0.04, 0.06],
    ];
    this.tail.forEach((seg, i) => {
      const [r, len] = sizes[i]!;
      const material = i === 3 ? cream : i === 2 ? light : fur;
      part(seg, sphere, material, [0, 0, -len * 0.62], [r, r, len]);
      if (i > 0) {
        this.tail[i - 1]!.add(seg);
        seg.position.set(0, 0, -sizes[i - 1]![1] * 1.15);
      }
    });
    // the tip: a warm core a little above 1.0 (the bloom halos it), and a soft sprite that breathes
    this.tipMaterial = new MeshBasicMaterial({ color: new Color(1.7, 1.38, 0.78) });
    this.tipMaterial.toneMapped = false;
    const last = this.tail[3]!;
    part(last, sphere, this.tipMaterial, [0, 0, -0.11], [0.026, 0.026, 0.026], false);
    this.glowMaterial = new SpriteMaterial({
      map: glowMap(),
      blending: AdditiveBlending,
      depthWrite: false,
      transparent: true,
      opacity: 0.8,
    });
    this.glowMaterial.toneMapped = false;
    this.glow = new Sprite(this.glowMaterial);
    this.glow.position.set(0, 0, -0.11);
    this.glow.scale.set(0.2, 0.2, 1);
    this.glow.userData.noAO = true;
    last.add(this.glow);

    // an outline on a 5 mm eye is a smudge: the little round bits are marked noOutline and skipped
    addOutline(this.group, OUTLINE, '#4A2A16');
    this.apply(emberPose(REST_KNOBS));
  }

  update(dt: number, time: number, glow = 1): void {
    const k = 1 - Math.exp(-14 * Math.max(0, dt));
    const t = this.target as unknown as Record<string, number>;
    const s = this.knobs as unknown as Record<string, number>;
    for (const key of Object.keys(s)) s[key] = s[key]! + (t[key]! - s[key]!) * k;
    this.apply(emberPose(this.knobs));
    // the lantern: a slow breath with a faint flicker on top
    const flicker = 0.84 + 0.12 * Math.sin(time * 2.1) + 0.04 * Math.sin(time * 7.3 + 1.3);
    this.glowMaterial.opacity = Math.min(1, 0.85 * flicker * glow);
    const size = 0.17 + 0.035 * Math.sin(time * 2.1 + 0.5);
    this.glow.scale.set(size, size, 1);
    this.tipMaterial.color.setRGB(
      1.5 + 0.35 * flicker,
      1.2 + 0.25 * flicker,
      0.68 + 0.14 * flicker,
    );
  }

  snapTo(k: EmberKnobs): void {
    Object.assign(this.target, k);
    Object.assign(this.knobs, k);
    this.apply(emberPose(k));
  }

  /** Copy a pose onto the pivots */
  apply(pose: EmberPose): void {
    this.pose = pose;
    this.body.position.y = pose.bodyY;
    this.body.rotation.x = pose.bodyPitch;
    this.body.scale.set(1, pose.bodyScaleY, 1);
    this.neck.rotation.set(pose.neck.pitch, pose.neck.yaw, pose.neck.roll);
    this.earL.rotation.set(pose.earL.pitch, 0, pose.earL.roll);
    this.earR.rotation.set(pose.earR.pitch, 0, pose.earR.roll);
    for (const name of ['fl', 'fr', 'bl', 'br'] as const) {
      const leg = this.legs[name];
      leg.rotation.x = pose.legs[name];
      leg.scale.y = pose.legScaleY;
    }
    this.tail.forEach((seg, i) => {
      const t = pose.tail[i]!;
      seg.rotation.set(t.pitch, t.yaw, 0);
    });
    for (const eye of this.eyes) eye.scale.y = 0.0095 * pose.eyeScaleY;
    // the little glint in each eye goes with the eye: shut eyes have none
    for (const spark of this.sparkles) spark.visible = pose.eyeScaleY > 0.35;
  }

  lanternWorld(out: { x: number; y: number; z: number }): void {
    this.glow.getWorldPosition(scratch);
    out.x = scratch.x;
    out.y = scratch.y;
    out.z = scratch.z;
  }

  setVisible(on: boolean): void {
    this.group.visible = on;
  }

  dispose(): void {
    this.glowMaterial.dispose();
    this.tipMaterial.dispose();
    this.group.removeFromParent();
  }
}
