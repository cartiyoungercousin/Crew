// what first person adds around the neighbourhood (Crew House C6)

import {
  CircleGeometry,
  Color,
  Fog,
  Group,
  Mesh,
  MeshToonMaterial,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
  type Scene,
} from 'three';
import { toonGradient } from '../../office/scene/style/toon';
import { GRASS } from '../world/Terrain';
import { warmRamp } from '../world/warmRamp';
import { withGrain } from '../world/surfaceGrain';
import { TERRAIN_Y } from '../world/moduleIndex';
import { skyFor, type SkyColors } from './skyPalette';

const DOME_RADIUS = 600;
const VERTEX = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;
const FRAGMENT = `
  uniform vec3 uZenith;
  uniform vec3 uHorizon;
  uniform vec3 uGround;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform float uStars;
  uniform float uDisc;
  uniform float uGlow;
  varying vec3 vDir;
  float hash(vec3 p) {
    p = fract(p * 0.3183099 + 0.1);
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }
  void main() {
    vec3 d = normalize(vDir);
    float h = d.y;
    vec3 col = mix(uHorizon, uZenith, pow(clamp(h, 0.0, 1.0), 0.55));
    col = mix(col, uGround, smoothstep(0.0, -0.25, h));
    float s = max(dot(d, uSunDir), 0.0);
    col += uSunColor * (pow(s, 900.0) * 1.3 * uDisc + pow(s, 14.0) * 0.16 * uDisc);
    // a low sun's wide warm glow, strongest along the horizon (golden hour, dawn)
    col = mix(col, uSunColor, pow(s, 3.0) * uGlow * 0.5 * (1.0 - clamp(h, 0.0, 1.0)));
    if (uStars > 0.01 && h > 0.02) {
      vec3 cell = floor(d * 260.0);
      float star = step(0.9972, hash(cell)) * smoothstep(0.02, 0.25, h);
      col += vec3(star) * uStars * 0.85;
    }
    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

export class Scenery {
  readonly group = new Group();
  private readonly dome: Mesh;
  private readonly lawn: Mesh;
  private readonly material: ShaderMaterial;
  private readonly lawnMaterial: MeshToonMaterial;
  private readonly fog = new Fog('#E2EEF5', 70, 330);
  private on = false;
  private lastKey = '';
  private lastNight = 0;

  constructor(private readonly scene: Scene) {
    this.material = new ShaderMaterial({
      uniforms: {
        uZenith: { value: new Color() },
        uHorizon: { value: new Color() },
        uGround: { value: new Color() },
        uSunDir: { value: new Vector3(0, 1, 0) },
        uSunColor: { value: new Color() },
        uStars: { value: 0 },
        uDisc: { value: 1 },
        uGlow: { value: 0 },
      },
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      depthWrite: false,
      depthTest: false,
      fog: false,
    });
    this.material.side = 1; // BackSide: we are inside the sphere
    this.dome = new Mesh(new SphereGeometry(DOME_RADIUS, 32, 16), this.material);
    this.dome.renderOrder = -1000;
    this.dome.frustumCulled = false;
    this.dome.name = 'SkyDome';
    this.lawnMaterial = withGrain(
      warmRamp(
        new MeshToonMaterial({
          color: new Color(GRASS),
          gradientMap: toonGradient(),
        }),
      ),
      'lawn',
    );
    this.lawn = new Mesh(new CircleGeometry(900, 48), this.lawnMaterial);
    this.lawn.rotation.x = -Math.PI / 2;
    // Under the road sheet (0.12 m below the lawn) and the plate's top: nothing shows through the
    // street's hole.
    this.lawn.position.y = TERRAIN_Y - 0.3;
    this.lawn.name = 'FarLawn';
    this.group.name = 'Scenery';
    this.group.add(this.dome, this.lawn);
  }

  get enabled(): boolean {
    return this.on;
  }

  get farLawnMaterial(): MeshToonMaterial {
    return this.lawnMaterial;
  }

  setEnabled(on: boolean): void {
    if (on === this.on) return;
    this.on = on;
    if (on) {
      this.scene.add(this.group);
      this.scene.fog = this.fog;
    } else {
      this.group.removeFromParent();
      if (this.scene.fog === this.fog) this.scene.fog = null;
    }
  }

  update(hour: number, camera: Vector3): void {
    if (!this.on) return;
    this.dome.position.copy(camera);
    const key = (Math.round(hour * 20) / 20).toString();
    if (key === this.lastKey) return;
    this.lastKey = key;
    this.apply(skyFor(hour));
  }

  /** 0 = day .. 1 = night, as the sky has it now (the far lawn darkens with it) */
  get night(): number {
    return this.lastNight;
  }

  private apply(sky: SkyColors): void {
    const u = this.material.uniforms as Record<string, { value: unknown }>;
    (u.uZenith!.value as Color).set(sky.zenith);
    (u.uHorizon!.value as Color).set(sky.horizon);
    (u.uGround!.value as Color).set(sky.ground);
    (u.uSunColor!.value as Color).set(sky.sunColor);
    (u.uSunDir!.value as Vector3).set(...sky.sunDir);
    u.uStars!.value = sky.stars;
    u.uDisc!.value = sky.disc;
    u.uGlow!.value = sky.glow;
    this.fog.color.set(sky.fog);
    this.lastNight = sky.night;
    // The far lawn is lit like the near one by the scene's lights; the fog blends it into the
    // horizon.
  }

  dispose(): void {
    this.setEnabled(false);
    this.dome.geometry.dispose();
    this.lawn.geometry.dispose();
    this.material.dispose();
    this.lawnMaterial.dispose();
  }
}
