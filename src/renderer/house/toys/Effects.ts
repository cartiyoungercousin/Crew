// particles of the user's tools and the street (Crew House)

import {
  Color,
  DoubleSide,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  PlaneGeometry,
  Quaternion,
  ShaderMaterial,
  UniformsLib,
  UniformsUtils,
  Vector3,
  type Camera,
} from 'three';

export const MAX_PARTICLES = 640;

export const NEAR_CULL = 0.6;

const SPARKLE = ['#FFE7A3', '#FFF6D8', '#F6D06F', '#CFF2C4'];

interface Particle {
  alive: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
  size: number;
  size1: number;
  gravity: number;
  drag: number;
  spin: number;
  roll: number;
  r: number;
  g: number;
  b: number;
  fade: number;
  floor: number;
  shape: number;
}

const _m = new Matrix4();
const _q = new Quaternion();
const _qc = new Quaternion();
const _qr = new Quaternion();
const _p = new Vector3();
const _s = new Vector3();
const _axis = new Vector3(0, 0, 1);
const _c = new Color();
const _eye = new Vector3();

const VERT = /* glsl */ `
  attribute vec3 aColor;
  attribute float aAlpha;
  attribute float aShape;
  varying vec2 vUv;
  varying vec3 vColor;
  varying float vAlpha;
  varying float vShape;
  #include <fog_pars_vertex>
  void main() {
    vUv = uv;
    vColor = aColor;
    vAlpha = aAlpha;
    vShape = aShape;
    vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`;

const FRAG = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vColor;
  varying float vAlpha;
  varying float vShape;
  #include <fog_pars_fragment>
  void main() {
    vec2 q = (vUv - 0.5) * 2.0;
    float d = length(q);
    // shape 0: a soft round puff, shape 1: a little rounded flake of paper
    float soft = 1.0 - smoothstep(0.5, 1.0, d);
    float box = (1.0 - smoothstep(0.82, 1.0, max(abs(q.x), abs(q.y)))) * step(abs(q.y), 0.55);
    float a = mix(soft, box, vShape) * vAlpha;
    if (a < 0.02) discard;
    float shade = mix(0.82 + 0.18 * (1.0 - d), 0.92 + 0.08 * q.y, vShape);
    gl_FragColor = vec4(vColor * shade, a);
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`;

export class Effects {
  readonly group = new Group();
  private readonly parts: Particle[] = [];
  private readonly mesh: InstancedMesh;
  private readonly color: InstancedBufferAttribute;
  private readonly alpha: InstancedBufferAttribute;
  private readonly shape: InstancedBufferAttribute;
  private cursor = 0;
  reduced = false;
  rand: () => number = Math.random;

  constructor() {
    const geo = new PlaneGeometry(1, 1);
    this.color = new InstancedBufferAttribute(new Float32Array(MAX_PARTICLES * 3), 3);
    this.alpha = new InstancedBufferAttribute(new Float32Array(MAX_PARTICLES), 1);
    this.shape = new InstancedBufferAttribute(new Float32Array(MAX_PARTICLES), 1);
    geo.setAttribute('aColor', this.color);
    geo.setAttribute('aAlpha', this.alpha);
    geo.setAttribute('aShape', this.shape);
    const mat = new ShaderMaterial({
      uniforms: UniformsUtils.merge([UniformsLib.fog, {}]),
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      fog: true,
    });
    this.mesh = new InstancedMesh(geo, mat, MAX_PARTICLES);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.renderOrder = 6;
    this.mesh.userData.noAO = true;
    this.group.add(this.mesh);
    for (let i = 0; i < MAX_PARTICLES; i++)
      this.parts.push({
        alive: false,
        x: 0,
        y: 0,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        age: 0,
        life: 1,
        size: 0.1,
        size1: 0.1,
        gravity: 0,
        drag: 0,
        spin: 0,
        roll: 0,
        r: 1,
        g: 1,
        b: 1,
        fade: 0.4,
        floor: 0.02,
        shape: 0,
      });
  }

  get active(): number {
    let n = 0;
    for (const p of this.parts) if (p.alive) n++;
    return n;
  }

  debugCount(): number {
    return this.parts.filter((p) => p.alive).length;
  }

  debugY(i: number): number {
    return this.parts.filter((p) => p.alive)[i]?.y ?? 0;
  }

  private slot(): Particle {
    for (let k = 0; k < this.parts.length; k++) {
      const p = this.parts[(this.cursor + k) % this.parts.length] as Particle;
      if (!p.alive) {
        this.cursor = (this.cursor + k + 1) % this.parts.length;
        return p;
      }
    }
    // full: take the oldest-looking one
    const p = this.parts[this.cursor % this.parts.length] as Particle;
    this.cursor++;
    return p;
  }

  spawn(o: {
    x: number;
    y: number;
    z: number;
    vx?: number;
    vy?: number;
    vz?: number;
    life: number;
    size: number;
    size1?: number;
    color: string;
    gravity?: number;
    drag?: number;
    spin?: number;
    fade?: number;
    shape?: number;
    floor?: number;
  }): void {
    const p = this.slot();
    p.alive = true;
    p.x = o.x;
    p.y = o.y;
    p.z = o.z;
    p.vx = o.vx ?? 0;
    p.vy = o.vy ?? 0;
    p.vz = o.vz ?? 0;
    p.age = 0;
    p.life = o.life;
    p.size = o.size;
    p.size1 = o.size1 ?? o.size;
    p.gravity = o.gravity ?? 0;
    p.drag = o.drag ?? 0;
    p.spin = o.spin ?? 0;
    p.roll = this.rand() * Math.PI * 2;
    _c.set(o.color);
    p.r = _c.r;
    p.g = _c.g;
    p.b = _c.b;
    p.fade = o.fade ?? 0.4;
    p.shape = o.shape ?? 0;
    p.floor = o.floor ?? 0.02;
  }

  private n(count: number): number {
    return this.reduced ? Math.max(3, Math.round(count * 0.25)) : count;
  }

  sparkle(x: number, y: number, z: number, count = 16, radius = 0.35): void {
    const n = this.n(count);
    for (let i = 0; i < n; i++) {
      const a = this.rand() * Math.PI * 2;
      const r = radius * Math.sqrt(this.rand());
      this.spawn({
        x: x + Math.cos(a) * r,
        y: y + this.rand() * radius,
        z: z + Math.sin(a) * r,
        vx: (this.rand() - 0.5) * 0.3,
        vy: 0.35 + this.rand() * 0.6,
        vz: (this.rand() - 0.5) * 0.3,
        life: this.reduced ? 0.5 : 0.8 + this.rand() * 0.7,
        size: 0.07 + this.rand() * 0.05,
        size1: 0.01,
        color: SPARKLE[Math.floor(this.rand() * SPARKLE.length)] as string,
        drag: 1.2,
        spin: (this.rand() - 0.5) * 6,
        fade: 0.6,
        shape: 1,
      });
    }
  }

  pour(
    sx: number,
    sy: number,
    sz: number,
    tx: number,
    ty: number,
    tz: number,
    floor: number,
  ): void {
    const n = this.n(10);
    const t = 0.32;
    for (let i = 0; i < n; i++) {
      const jitter = 0.06;
      const vx = (tx - sx) / t + (this.rand() - 0.5) * jitter * 4;
      const vz = (tz - sz) / t + (this.rand() - 0.5) * jitter * 4;
      const vy = (ty - sy) / t + 0.5 * 9 * t;
      this.spawn({
        x: sx + (this.rand() - 0.5) * jitter,
        y: sy,
        z: sz + (this.rand() - 0.5) * jitter,
        vx,
        vy,
        vz,
        life: this.reduced ? 0.3 : 0.38 + this.rand() * 0.12,
        size: 0.035 + this.rand() * 0.025,
        size1: 0.03,
        color: this.rand() < 0.6 ? '#8CC8F2' : '#D6EEFC',
        gravity: 9,
        fade: 0.2,
        floor,
      });
    }
  }

  puff(x: number, y: number, z: number, count = 5, color = '#F4EEE6', size = 0.7): void {
    const n = this.n(count);
    for (let i = 0; i < n; i++) {
      const a = this.rand() * Math.PI * 2;
      const sp = 0.6 + this.rand() * 1.8;
      this.spawn({
        x: x + (this.rand() - 0.5) * 0.4,
        y: y + this.rand() * 0.3,
        z: z + (this.rand() - 0.5) * 0.4,
        vx: Math.cos(a) * sp,
        vy: 0.6 + this.rand() * 1.2,
        vz: Math.sin(a) * sp,
        life: this.reduced ? 0.5 : 0.8 + this.rand() * 0.5,
        size: size * (0.5 + this.rand() * 0.4),
        size1: size * (1.5 + this.rand() * 0.8),
        color,
        gravity: -0.4,
        drag: 2.2,
        spin: (this.rand() - 0.5) * 2,
        fade: 0.7,
      });
    }
  }

  droplets(x: number, y: number, z: number, count = 24, speed = 3, floor = 0.02): void {
    const n = this.n(count);
    for (let i = 0; i < n; i++) {
      const a = this.rand() * Math.PI * 2;
      const sp = speed * (0.4 + this.rand() * 0.9);
      this.spawn({
        x,
        y,
        z,
        vx: Math.cos(a) * sp,
        vy: 1.5 + this.rand() * speed,
        vz: Math.sin(a) * sp,
        life: this.reduced ? 0.45 : 0.7 + this.rand() * 0.4,
        size: 0.05 + this.rand() * 0.04,
        size1: 0.03,
        color: this.rand() < 0.6 ? '#8CC8F2' : '#D6EEFC',
        gravity: 9,
        drag: 0.4,
        fade: 0.3,
        floor,
      });
    }
  }

  dirt(x: number, y: number, z: number, count = 18): void {
    const n = this.n(count);
    for (let i = 0; i < n; i++) {
      const a = this.rand() * Math.PI * 2;
      const sp = 0.8 + this.rand() * 2.4;
      this.spawn({
        x,
        y,
        z,
        vx: Math.cos(a) * sp,
        vy: 2 + this.rand() * 2.4,
        vz: Math.sin(a) * sp,
        life: this.reduced ? 0.5 : 0.8 + this.rand() * 0.4,
        size: 0.06 + this.rand() * 0.05,
        size1: 0.05,
        color: this.rand() < 0.5 ? '#7B5C40' : '#9C7B58',
        gravity: 11,
        drag: 0.6,
        fade: 0.25,
      });
    }
  }

  mist(x: number, y: number, z: number, nx: number, ny: number, nz: number, color: string): void {
    const n = this.n(14);
    for (let i = 0; i < n; i++) {
      const sp = 0.5 + this.rand() * 1.1;
      this.spawn({
        x,
        y,
        z,
        vx: nx * sp + (this.rand() - 0.5) * 0.9,
        vy: ny * sp + (this.rand() - 0.2) * 0.8,
        vz: nz * sp + (this.rand() - 0.5) * 0.9,
        life: this.reduced ? 0.3 : 0.45 + this.rand() * 0.3,
        size: 0.07,
        size1: 0.22,
        color,
        drag: 3,
        fade: 0.8,
      });
    }
  }

  update(dt: number, camera: Camera): void {
    camera.getWorldQuaternion(_qc);
    camera.getWorldPosition(_eye);
    let top = 0;
    for (let i = 0; i < this.parts.length; i++) {
      const p = this.parts[i] as Particle;
      if (!p.alive) continue;
      p.age += dt;
      if (p.age >= p.life) {
        p.alive = false;
        continue;
      }
      const damp = Math.max(0, 1 - p.drag * dt);
      p.vx *= damp;
      p.vz *= damp;
      p.vy = p.vy * damp - p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      if (p.y < p.floor && p.gravity > 0) {
        p.y = p.floor;
        p.vy = 0;
        p.vx *= 0.5;
        p.vz *= 0.5;
      }
      p.roll += p.spin * dt;
      const k = p.age / p.life;
      const size = p.size + (p.size1 - p.size) * k;
      const dx = p.x - _eye.x;
      const dy = p.y - _eye.y;
      const dz = p.z - _eye.z;
      if (dx * dx + dy * dy + dz * dz < NEAR_CULL * NEAR_CULL) continue;
      const fadeFrom = 1 - p.fade;
      const a = k < fadeFrom ? 1 : Math.max(0, (1 - k) / p.fade);
      _qr.setFromAxisAngle(_axis, p.roll);
      _q.copy(_qc).multiply(_qr);
      _m.compose(
        _p.set(p.x, p.y, p.z),
        _q,
        _s.set(size * (0.4 + 0.6 * a), size * (0.4 + 0.6 * a), 1),
      );
      this.mesh.setMatrixAt(top, _m);
      this.color.setXYZ(top, p.r, p.g, p.b);
      // the fade rides on the instance scale (a quad that shrinks away), the colour stays pure
      top++;
    }
    this.mesh.count = top;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.color.needsUpdate = true;
    this.alpha.needsUpdate = true;
    this.shape.needsUpdate = true;
  }

  dispose(): void {
    (this.mesh.material as ShaderMaterial).dispose();
    this.mesh.geometry.dispose();
    this.mesh.dispose();
    this.group.removeFromParent();
  }
}
