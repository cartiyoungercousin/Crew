// The light that sits on the ground of the room

import {
  AdditiveBlending,
  AddEquation,
  Color,
  CustomBlending,
  DynamicDrawUsage,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  Mesh,
  PlaneGeometry,
  Quaternion,
  ShaderMaterial,
  SrcColorFactor,
  Vector3,
  ZeroFactor,
} from 'three';
import type { AtmospherePreset } from '../../../shared/theme/sceneTokens';
import { chairFootprint, type Footprint, type Pool } from './lightPlan';

export const DECAL_Y = 0.034;
const MAX_FOOTPRINTS = 128;
const MAX_POOLS = 96;
const SHADOW_PAD = 0.24;

const UP = new Vector3(0, 1, 0);

function floorQuad(): PlaneGeometry {
  const g = new PlaneGeometry(1, 1);
  g.rotateX(-Math.PI / 2);
  return g;
}

function mark<T extends Mesh | InstancedMesh>(mesh: T, order: number): T {
  mesh.renderOrder = order;
  mesh.frustumCulled = false;
  mesh.userData.noAO = true;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  return mesh;
}

const FOOTPRINT_VERTEX = /* glsl */ `
  attribute vec4 aBox;
  uniform float uPad;
  varying vec2 vP;
  varying vec4 vBox;
  void main() {
    vBox = aBox;
    vec2 ext = (aBox.xy + uPad) * 2.0;
    vP = position.xz * ext;
    gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(vP.x, 0.0, vP.y, 1.0);
  }`;

const FOOTPRINT_FRAGMENT = `
  uniform vec3 uColor;
  uniform float uPad;
  uniform float uGain;
  varying vec2 vP;
  varying vec4 vBox;
  void main() {
    // distance to the rounded rectangle (negative inside): the shadow is darkest at its edge and fades out over uPad
    float r = min(vBox.z, min(vBox.x, vBox.y));
    vec2 q = abs(vP) - (vBox.xy - r);
    float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
    float k = 1.0 - clamp(d / uPad, 0.0, 1.0);
    float a = vBox.w * uGain * k * k * (0.55 + 0.45 * k);
    gl_FragColor = vec4(uColor, a);
    // drawn straight to the canvas (graphics off, desk mode) the colour needs the sRGB encoding the composer's output pass would give it
    gl_FragColor = linearToOutputTexel(gl_FragColor);
  }`;

export class ContactShadows {
  readonly mesh: InstancedMesh;
  private readonly material: ShaderMaterial;
  private readonly box: InstancedBufferAttribute;
  private fixedCount = 0;
  private chairs: { x: number; z: number }[] = [];
  private fixed: Footprint[] = [];
  private readonly m = new Matrix4();
  private readonly q = new Quaternion();
  private readonly p = new Vector3();
  private readonly one = new Vector3(1, 1, 1);

  constructor() {
    const geometry = floorQuad();
    this.box = new InstancedBufferAttribute(new Float32Array(MAX_FOOTPRINTS * 4), 4);
    this.box.setUsage(DynamicDrawUsage);
    geometry.setAttribute('aBox', this.box);
    this.material = new ShaderMaterial({
      uniforms: {
        uColor: { value: new Color('#2A1A12') },
        uPad: { value: SHADOW_PAD },
        uGain: { value: 0.7 },
      },
      vertexShader: FOOTPRINT_VERTEX,
      fragmentShader: FOOTPRINT_FRAGMENT,
      transparent: true,
      depthWrite: false,
    });
    this.mesh = mark(new InstancedMesh(geometry, this.material, MAX_FOOTPRINTS), -11);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.count = 0;
  }

  // The shadows of furniture and desks (they only change when the room does).
  setFixed(footprints: readonly Footprint[]): void {
    this.fixed = footprints.slice(0, MAX_FOOTPRINTS - 24);
    this.fixedCount = this.fixed.length;
    this.fixed.forEach((f, i) => this.write(i, f));
    this.writeChairs();
  }

  /** Where the chairs stand now (they roll back when their user gets up): a soft disc under each */
  setChairs(chairs: readonly { x: number; z: number }[]): void {
    let same = chairs.length === this.chairs.length;
    for (let i = 0; same && i < chairs.length; i++) {
      const a = chairs[i] as { x: number; z: number };
      const b = this.chairs[i] as { x: number; z: number };
      if (Math.abs(a.x - b.x) > 1e-3 || Math.abs(a.z - b.z) > 1e-3) same = false;
    }
    if (same) return;
    this.chairs = chairs.map((c) => ({ x: c.x, z: c.z }));
    this.writeChairs();
  }

  private writeChairs(): void {
    const room = MAX_FOOTPRINTS - this.fixedCount;
    const n = Math.min(room, this.chairs.length);
    for (let i = 0; i < n; i++) {
      const c = this.chairs[i] as { x: number; z: number };
      this.write(this.fixedCount + i, chairFootprint(c.x, c.z));
    }
    this.mesh.count = this.fixedCount + n;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.box.needsUpdate = true;
  }

  private write(i: number, f: Footprint): void {
    this.q.setFromAxisAngle(UP, f.yaw);
    this.p.set(f.x, DECAL_Y, f.z);
    this.m.compose(this.p, this.q, this.one);
    this.mesh.setMatrixAt(i, this.m);
    this.box.setXYZW(i, f.hx, f.hz, f.round, f.strength);
  }

  // `ao`: the soft-shadow pass is on and already darkens the contact, so these are lighter.
  setLook(preset: AtmospherePreset, ao: boolean): void {
    this.material.uniforms.uGain!.value = ao ? 0.62 : 0.95;
    (this.material.uniforms.uColor!.value as Color).set(preset.grade.shadow).multiplyScalar(0.55);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
    this.mesh.dispose();
  }
}

const SHADE_VERTEX = /* glsl */ `
  varying vec2 vXZ;
  uniform vec2 uSize;
  void main() {
    vXZ = (position.xz + 0.5) * uSize;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(vXZ.x, ${DECAL_Y - 0.004}, vXZ.y, 1.0);
  }`;

const SHADE_FRAGMENT = `
  uniform vec3 uTint;
  uniform float uStrength;
  uniform vec2 uSize;
  varying vec2 vXZ;
  void main() {
    float dx = vXZ.x;
    float dz = vXZ.y;
    // the foot of the two walls (where they meet the floor and the light is least), the corner behind the desks, and a faint
    // dimming toward the open edges so the lit middle of the room reads as the middle
    float footX = exp(-dx / 0.55);
    float footZ = exp(-dz / 0.55);
    float corner = exp(-(dx * dx + dz * dz) / 5.0);
    float openX = smoothstep(1.6, 0.0, uSize.x - dx);
    float openZ = smoothstep(1.6, 0.0, uSize.y - dz);
    float a = 0.42 * footX + 0.42 * footZ + 0.3 * corner + 0.22 * max(openX, openZ);
    a = clamp(a, 0.0, 1.0) * uStrength;
    // a multiply: white leaves the floor as it is, the tint darkens it
    gl_FragColor = vec4(mix(vec3(1.0), uTint, a), 1.0);
  }`;

export class WallShade {
  readonly mesh: Mesh;
  private readonly material: ShaderMaterial;

  constructor() {
    this.material = new ShaderMaterial({
      uniforms: {
        uTint: { value: new Color('#6A5A6A') },
        uStrength: { value: 0 },
        uSize: { value: { x: 8, y: 8 } },
      },
      vertexShader: SHADE_VERTEX,
      fragmentShader: SHADE_FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: CustomBlending,
      blendEquation: AddEquation,
      blendSrc: ZeroFactor,
      blendDst: SrcColorFactor,
    });
    this.mesh = mark(new Mesh(floorQuad(), this.material), -14);
  }

  setRoom(width: number, depth: number): void {
    (this.material.uniforms.uSize!.value as { x: number; y: number }).x = width;
    (this.material.uniforms.uSize!.value as { x: number; y: number }).y = depth;
  }

  setLook(strength: number, shadow: string): void {
    this.material.uniforms.uStrength!.value = strength;
    const c = new Color(shadow);
    const m = Math.max(c.r, c.g, c.b, 1e-4);
    (this.material.uniforms.uTint!.value as Color).setRGB(
      Math.sqrt(c.r / m) * 0.6,
      Math.sqrt(c.g / m) * 0.6,
      Math.sqrt(c.b / m) * 0.6,
    );
    this.mesh.visible = strength > 0.003;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}

const POOL_VERTEX = /* glsl */ `
  attribute float aStrength;
  varying vec2 vUv;
  varying float vStrength;
  void main() {
    vUv = position.xz * 2.0;
    vStrength = aStrength;
    gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
  }`;

const POOL_FRAGMENT = `
  uniform vec3 uColor;
  uniform float uGain;
  varying vec2 vUv;
  varying float vStrength;
  void main() {
    float r = length(vUv);
    float k = clamp(1.0 - r, 0.0, 1.0);
    float a = k * k * (0.6 + 0.4 * k) * vStrength * uGain;
    gl_FragColor = vec4(uColor * a, 1.0);
  }`;

// One batch of additive pools of one colour.
export class PoolBatch {
  readonly mesh: InstancedMesh;
  private readonly material: ShaderMaterial;
  private readonly strength: InstancedBufferAttribute;
  private readonly m = new Matrix4();
  private readonly q = new Quaternion();
  private readonly p = new Vector3();
  private readonly s = new Vector3();

  constructor(color: string, order: number) {
    const geometry = floorQuad();
    this.strength = new InstancedBufferAttribute(new Float32Array(MAX_POOLS), 1);
    geometry.setAttribute('aStrength', this.strength);
    this.material = new ShaderMaterial({
      uniforms: { uColor: { value: new Color(color) }, uGain: { value: 0 } },
      vertexShader: POOL_VERTEX,
      fragmentShader: POOL_FRAGMENT,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
    });
    this.mesh = mark(new InstancedMesh(geometry, this.material, MAX_POOLS), order);
    this.mesh.count = 0;
  }

  set(pools: readonly Pool[]): void {
    const n = Math.min(MAX_POOLS, pools.length);
    for (let i = 0; i < n; i++) {
      const pool = pools[i] as Pool;
      this.q.setFromAxisAngle(UP, pool.yaw);
      this.p.set(pool.x, pool.y, pool.z);
      this.s.set(pool.rx * 2, 1, pool.rz * 2);
      this.m.compose(this.p, this.q, this.s);
      this.mesh.setMatrixAt(i, this.m);
      this.strength.setX(i, pool.strength);
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.strength.needsUpdate = true;
  }

  setLook(color: string, gain: number): void {
    (this.material.uniforms.uColor!.value as Color).set(color);
    this.material.uniforms.uGain!.value = gain;
    this.mesh.visible = gain > 0.003 && this.mesh.count > 0;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
    this.mesh.dispose();
  }
}

export class GroundLight {
  readonly group = new Group();
  readonly contact = new ContactShadows();
  readonly shade = new WallShade();
  /** warm pools: desk lamps and floor lamps */
  readonly warm = new PoolBatch('#FFB466', -12);
  readonly cool = new PoolBatch('#8FC4FF', -12);

  constructor() {
    this.group.name = 'GroundLight';
    this.group.add(this.shade.mesh, this.warm.mesh, this.cool.mesh, this.contact.mesh);
  }

  dispose(): void {
    this.contact.dispose();
    this.shade.dispose();
    this.warm.dispose();
    this.cool.dispose();
    this.group.removeFromParent();
  }
}
