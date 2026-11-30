// The living light of the Treehouse Office (a room theme)

import {
  AdditiveBlending,
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  Group,
  Mesh,
  PlaneGeometry,
  Points,
  ShaderMaterial,
} from 'three';
import type { TimeOfDayName } from '../../../shared/theme/sceneTokens';
import {
  FIREFLY_COUNT,
  FX_FADE_SECONDS,
  FX_LOOKS,
  approach,
  layoutFireflies,
} from './treehouseModel';

const DAPPLE_VERT = /* glsl */ `
  varying vec2 vWorld;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const DAPPLE_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uDay;
  uniform vec3 uTint;
  varying vec2 vWorld;
  float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float vn(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(h(i), h(i + vec2(1.0, 0.0)), f.x), mix(h(i + vec2(0.0, 1.0)), h(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  void main() {
    vec2 p = vWorld;
    // a breeze in the canopy: the two layers sway and drift in different directions
    vec2 wind = vec2(sin(uTime * 0.21) * 0.32 + uTime * 0.025, cos(uTime * 0.17) * 0.28);
    float n = vn(p * 1.8 + wind) * 0.6 + vn(p * 3.9 - wind * 1.7 + 7.3) * 0.4;
    float sun = smoothstep(0.54, 0.76, n);
    float leaf = smoothstep(0.46, 0.26, n);
    // a little more light by the window wall (x = 0) and the back wall (z = 0), where the canopy is thinner
    float lean = 0.8 + 0.35 * smoothstep(5.0, 0.0, min(p.x, p.y + 1.0));
    float a = (sun * 0.2 * lean + leaf * 0.085) * uDay;
    if (a < 0.004) discard;
    vec3 shadeCol = vec3(0.10, 0.20, 0.10);
    vec3 col = mix(shadeCol, uTint, sun / max(sun + leaf, 0.0001));
    gl_FragColor = vec4(col, a);
    #include <colorspace_fragment>
  }
`;

const FLY_VERT = /* glsl */ `
  attribute vec4 aSeed;  // phase, speed, radius, seconds per blink
  uniform float uTime;
  uniform float uPx;
  uniform float uNight;
  uniform float uSteady;
  varying float vA;
  void main() {
    float t = uTime * aSeed.y + aSeed.x * 40.0;
    vec3 p = position;
    p.x += sin(t * 0.9 + aSeed.x * 6.28) * aSeed.z + sin(t * 0.37) * aSeed.z * 0.6;
    p.z += cos(t * 0.7 + aSeed.x * 3.1) * aSeed.z + cos(t * 0.53) * aSeed.z * 0.6;
    p.y += sin(t * 0.6 + aSeed.x * 9.0) * 0.17 + sin(t * 1.3) * 0.045;
    float blink = smoothstep(0.1, 0.9, 0.5 + 0.5 * sin(uTime * 6.2831 / aSeed.w + aSeed.x * 20.0));
    vA = mix(blink, 0.7, uSteady) * uNight;
    gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(p, 1.0);
    gl_PointSize = uPx * (0.75 + 0.45 * mix(blink, 0.7, uSteady));
  }
`;

const FLY_FRAG = /* glsl */ `
  varying float vA;
  void main() {
    vec2 q = gl_PointCoord * 2.0 - 1.0;
    float d = dot(q, q);
    float core = smoothstep(0.16, 0.0, d);
    float glow = exp(-d * 4.2);
    float a = (core + glow * 0.62) * vA;
    if (a < 0.01) discard;
    // the core is a little over 1.0 so the bloom pass gives it a halo; the rest is a soft warm glow
    vec3 col = vec3(1.0, 0.92, 0.46) * (0.85 + core * 1.5);
    gl_FragColor = vec4(col, a);
    #include <colorspace_fragment>
  }
`;

export class TreehouseFx {
  readonly group = new Group();
  private readonly dapple: Mesh;
  private readonly dappleUniforms = {
    uTime: { value: 0 },
    uDay: { value: 1 },
    uTint: { value: new Color('#FFF0B0') },
  };
  private readonly flyUniforms = {
    uTime: { value: 0 },
    uPx: { value: 12 },
    uNight: { value: 0 },
    uSteady: { value: 0 },
  };
  private flies: Points | null = null;
  private layoutKey = '';
  private width = 8;
  private depth = 8;
  private active = false;
  private target: TimeOfDayName = 'day';
  private day = 1;
  private night = 0;
  private readonly tint = new Color('#FFF0B0');
  private readonly tintTarget = new Color('#FFF0B0');

  constructor() {
    this.group.name = 'TreehouseFx';
    this.group.visible = false;
    const plane = new PlaneGeometry(1, 1);
    plane.rotateX(-Math.PI / 2);
    this.dapple = new Mesh(
      plane,
      new ShaderMaterial({
        vertexShader: DAPPLE_VERT,
        fragmentShader: DAPPLE_FRAG,
        uniforms: this.dappleUniforms,
        transparent: true,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    this.dapple.userData.noAO = true;
    this.dapple.renderOrder = 2;
    this.dapple.frustumCulled = false;
    this.group.add(this.dapple);
  }

  setLayout(width: number, depth: number): void {
    this.width = width;
    this.depth = depth;
    this.dapple.scale.set(width, 1, depth);
    this.dapple.position.set(width / 2, 0.03, depth / 2);
    const key = `${width.toFixed(2)}x${depth.toFixed(2)}`;
    if (key === this.layoutKey) return;
    this.layoutKey = key;
    this.buildFlies();
  }

  private buildFlies(): void {
    if (this.flies) {
      this.group.remove(this.flies);
      this.flies.geometry.dispose();
      (this.flies.material as ShaderMaterial).dispose();
    }
    const seeds = layoutFireflies(this.width, this.depth, FIREFLY_COUNT);
    const positions: number[] = [];
    const attrs: number[] = [];
    for (const f of seeds) {
      positions.push(f.x, f.y, f.z);
      attrs.push(f.phase, f.speed, f.radius, f.blink);
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
    geometry.setAttribute('aSeed', new Float32BufferAttribute(attrs, 4));
    const flies = new Points(
      geometry,
      new ShaderMaterial({
        vertexShader: FLY_VERT,
        fragmentShader: FLY_FRAG,
        uniforms: this.flyUniforms,
        transparent: true,
        depthWrite: false,
        blending: AdditiveBlending,
        toneMapped: false,
      }),
    );
    flies.frustumCulled = false;
    flies.renderOrder = 3;
    flies.userData.noAO = true;
    this.flies = flies;
    this.group.add(flies);
  }

  setActive(on: boolean): void {
    if (on === this.active) return;
    this.active = on;
    this.group.visible = on;
  }

  get isActive(): boolean {
    return this.active;
  }

  setPeriod(name: TimeOfDayName, instant = false): void {
    this.target = name;
    this.tintTarget.set(FX_LOOKS[name].tint);
    if (instant) {
      this.day = FX_LOOKS[name].day;
      this.night = FX_LOOKS[name].night;
      this.tint.copy(this.tintTarget);
    }
  }

  get state(): { day: number; night: number } {
    return { day: this.day, night: this.night };
  }

  update(dt: number, time: number, pxPerUnit: number, pixelRatio: number, reduced: boolean): void {
    if (!this.active) return;
    const look = FX_LOOKS[this.target];
    const rate = 1 / FX_FADE_SECONDS;
    this.day = approach(this.day, look.day, rate, dt);
    this.night = approach(this.night, look.night, rate, dt);
    const k = Math.min(1, dt * rate * 2);
    this.tint.lerp(this.tintTarget, k);
    const t = reduced ? 0 : time;
    this.dappleUniforms.uTime.value = t;
    this.dappleUniforms.uDay.value = this.day;
    this.dappleUniforms.uTint.value.copy(this.tint);
    this.flyUniforms.uTime.value = t;
    this.flyUniforms.uNight.value = reduced ? this.night * 0.8 : this.night;
    this.flyUniforms.uSteady.value = reduced ? 1 : 0;
    this.flyUniforms.uPx.value = Math.max(7, pxPerUnit * pixelRatio * 0.3);
    this.group.visible = this.night > 0.004 || this.day > 0.004;
    if (this.flies) this.flies.visible = this.night > 0.004;
    this.dapple.visible = this.day > 0.004;
  }

  dispose(): void {
    this.dapple.geometry.dispose();
    (this.dapple.material as ShaderMaterial).dispose();
    if (this.flies) {
      this.flies.geometry.dispose();
      (this.flies.material as ShaderMaterial).dispose();
    }
    this.group.removeFromParent();
  }
}
