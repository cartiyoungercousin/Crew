// The pool's water (Crew House C5): a toon water surface over the basin

import { Color, DoubleSide, Mesh, PlaneGeometry, ShaderMaterial, Vector2, Vector4 } from 'three';

export const MAX_RIPPLES = 8;

const VERT = /* glsl */ `
  varying vec2 vXZ;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vXZ = world.xz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }`;

const FRAG = /* glsl */ `
  precision highp float;
  uniform float uTime;
  uniform vec3 uShallow;
  uniform vec3 uDeep;
  uniform vec3 uCaustic;
  uniform float uNight;
  uniform float uLights;
  uniform float uGlow;
  uniform float uOpacity;
  uniform vec2 uMin;
  uniform vec2 uMax;
  uniform vec4 uRipple[${MAX_RIPPLES}];
  varying vec2 vXZ;

  float band(vec2 p, float t) {
    float a = sin(p.x * 1.7 + t * 0.9 + sin(p.y * 1.3 + t * 0.7) * 1.4);
    float b = sin(p.y * 2.1 - t * 0.8 + sin(p.x * 1.9 - t * 0.5) * 1.2);
    float v = 1.0 - abs(a + b) * 0.5;
    return smoothstep(0.72, 1.0, v);
  }

  void main() {
    // Ripples first: they bend the caustics a little and add a bright ring.
    vec2 p = vXZ;
    float ring = 0.0;
    for (int i = 0; i < ${MAX_RIPPLES}; i++) {
      vec4 r = uRipple[i];
      if (r.z <= 0.0) continue;
      float d = distance(vXZ, r.xy);
      float fade = exp(-d * 1.1) * r.z * smoothstep(0.0, 0.25, r.w) * exp(-r.w * 0.55);
      float w = sin(d * 16.0 - r.w * 7.0);
      p += normalize(vXZ - r.xy + 1e-4) * w * fade * 0.16;
      ring += max(0.0, w) * fade;
    }
    float c = band(p * 1.15, uTime * 0.6) * 0.65 + band(p * 2.3 + 7.0, uTime * 0.9) * 0.45;
    // Depth: shallow at the edge, deep in the middle.
    float edge = min(min(vXZ.x - uMin.x, uMax.x - vXZ.x), min(vXZ.y - uMin.y, uMax.y - vXZ.y));
    float deep = smoothstep(0.0, 2.4, edge);
    vec3 base = mix(uShallow, uDeep, deep);
    base *= mix(1.0, 0.42, uNight);
    vec3 color = base + uCaustic * c * mix(0.55, 0.22, uNight) + vec3(1.0) * ring * 0.45;
    // Pool lights: the water glows from inside after dark.
    color += uLights * uNight * uGlow * (vec3(0.25, 1.05, 1.15) * (0.55 + 0.45 * deep) + uCaustic * c * 0.8);
    float alpha = uOpacity * mix(0.85, 1.0, deep) + ring * 0.1;
    gl_FragColor = vec4(color, clamp(alpha, 0.0, 0.96));
  }`;

export class PoolWater {
  readonly mesh: Mesh;
  private readonly material: ShaderMaterial;
  private readonly ripples: Vector4[];
  private time = 0;

  constructor(
    readonly center: { x: number; z: number },
    readonly size: { w: number; d: number },
    y: number,
    private readonly offset: { x: number; z: number } = { x: 0, z: 0 },
  ) {
    const geometry = new PlaneGeometry(size.w, size.d, 1, 1);
    geometry.rotateX(-Math.PI / 2);
    this.ripples = Array.from({ length: MAX_RIPPLES }, () => new Vector4(0, 0, 0, 0));
    this.material = new ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      toneMapped: false,
      uniforms: {
        uTime: { value: 0 },
        uShallow: { value: new Color('#8ED8E4') },
        uDeep: { value: new Color('#3FA2C4') },
        uCaustic: { value: new Color('#E9FBFF') },
        uNight: { value: 0 },
        uLights: { value: 0 },
        uGlow: { value: 1 },
        uOpacity: { value: 0.66 },
        uMin: {
          value: new Vector2(center.x - size.w / 2 + offset.x, center.z - size.d / 2 + offset.z),
        },
        uMax: {
          value: new Vector2(center.x + size.w / 2 + offset.x, center.z + size.d / 2 + offset.z),
        },
        uRipple: { value: this.ripples },
      },
    });
    this.mesh = new Mesh(geometry, this.material);
    this.mesh.position.set(center.x, y, center.z);
    this.mesh.renderOrder = 5;
    this.mesh.name = 'PoolWater';
    this.mesh.frustumCulled = true;
  }

  setNight(night: number): void {
    this.material.uniforms.uNight!.value = night;
  }

  // The pool lights (a catalog item): the water glows at night.
  setLights(on: boolean): void {
    this.material.uniforms.uLights!.value = on ? 1 : 0;
  }

  setGlow(scale: number): void {
    this.material.uniforms.uGlow!.value = scale;
  }

  // Where swimmers are right now: up to MAX_RIPPLES (x, z in the lot's frame, strength 0..1, age in
  // seconds)
  setRipples(list: readonly { x: number; z: number; amp: number; age: number }[]): void {
    for (let i = 0; i < MAX_RIPPLES; i++) {
      const r = list[i];
      if (r) this.ripples[i]!.set(r.x + this.offset.x, r.z + this.offset.z, r.amp, r.age);
      else this.ripples[i]!.set(0, 0, 0, 0);
    }
  }

  update(dt: number): void {
    this.time += dt;
    this.material.uniforms.uTime!.value = this.time;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
