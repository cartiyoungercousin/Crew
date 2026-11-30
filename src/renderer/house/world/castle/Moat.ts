import {
  BufferAttribute,
  BufferGeometry,
  Color,
  Group,
  Mesh,
  MeshToonMaterial,
  ShaderMaterial,
} from 'three';
import type { Rect } from '@shared/home/geometry';
import { toonGradient } from '../../../office/scene/style/toon';
import { TERRAIN_Y } from '../moduleIndex';
import { warmRamp } from '../warmRamp';
import type { MoatPlan } from './castlePlan';
import { PartList } from './geo';

const CELL = 0.25;
export const MASK_LIFT = 0.12;

const WATER_VERT = /* glsl */ `
  varying vec2 vXZ;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vXZ = world.xz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }`;
const WATER_FRAG = /* glsl */ `
  precision highp float;
  uniform float uTime;
  uniform float uNight;
  uniform vec3 uDeep;
  uniform vec3 uLight;
  varying vec2 vXZ;
  void main() {
    float a = sin(vXZ.x * 1.3 + uTime * 0.5 + sin(vXZ.y * 0.9 + uTime * 0.3) * 1.6);
    float b = sin(vXZ.y * 1.7 - uTime * 0.4 + sin(vXZ.x * 1.1 - uTime * 0.25) * 1.3);
    float glint = smoothstep(0.82, 1.0, 1.0 - abs(a + b) * 0.5);
    vec3 c = mix(uDeep, uLight, 0.25 + 0.25 * glint);
    c *= mix(1.0, 0.45, uNight);
    gl_FragColor = vec4(c, 1.0);
  }`;

function cells(strips: readonly Rect[]): Set<string> {
  const s = new Set<string>();
  for (const r of strips)
    for (let i = Math.round(r.minX / CELL); i < Math.round(r.maxX / CELL); i++)
      for (let j = Math.round(r.minZ / CELL); j < Math.round(r.maxZ / CELL); j++)
        s.add(`${i},${j}`);
  return s;
}

export function moatEdges(
  strips: readonly Rect[],
): { axis: 'x' | 'z'; at: number; from: number; to: number; water: 1 | -1 }[] {
  const c = cells(strips);
  const has = (i: number, j: number): boolean => c.has(`${i},${j}`);
  const segs = new Map<string, number[]>(); // "axis|at|water" -> list of cell indices along the line
  for (const key of c) {
    const [i, j] = key.split(',').map(Number) as [number, number];
    // west / east / north / south neighbours
    const sides: [boolean, string, number][] = [
      [!has(i - 1, j), `x|${i}|1`, j],
      [!has(i + 1, j), `x|${i + 1}|-1`, j],
      [!has(i, j - 1), `z|${j}|1`, i],
      [!has(i, j + 1), `z|${j + 1}|-1`, i],
    ];
    for (const [open, k, along] of sides)
      if (open) (segs.get(k) ?? segs.set(k, []).get(k)!).push(along);
  }
  const out: { axis: 'x' | 'z'; at: number; from: number; to: number; water: 1 | -1 }[] = [];
  for (const [k, list] of segs) {
    const [axis, at, water] = k.split('|') as ['x' | 'z', string, string];
    list.sort((a, b) => a - b);
    let s = list[0]!;
    let prev = s;
    for (let n = 1; n <= list.length; n++) {
      const v = list[n];
      if (v === prev + 1) {
        prev = v;
        continue;
      }
      out.push({
        axis,
        at: Number(at) * CELL,
        from: s * CELL,
        to: (prev + 1) * CELL,
        water: Number(water) as 1 | -1,
      });
      if (v !== undefined) {
        s = v;
        prev = v;
      }
    }
  }
  return out;
}

export class Moat {
  readonly group = new Group();
  private readonly water: ShaderMaterial;
  private readonly toon: MeshToonMaterial;
  private readonly mask: ShaderMaterial;

  constructor(plan: MoatPlan, bridgeX: [number, number]) {
    this.group.name = 'castle-moat';
    const top = TERRAIN_Y + MASK_LIFT;
    // ---- the mask: the opening, drawn after the opaque scene, depth pushed to the far plane
    const maskGeo = new BufferGeometry();
    const pos: number[] = [];
    // (not under the drawbridge: its deck lies lower than the lid and must stay visible)
    const lid: Rect[] = plan.strips.flatMap((r) =>
      r.minX < bridgeX[0] && r.maxX > bridgeX[1] && r.maxZ < 10
        ? [
            { ...r, maxX: bridgeX[0] },
            { ...r, minX: bridgeX[1] },
          ]
        : [r],
    );
    for (const r of lid)
      pos.push(
        r.minX,
        top,
        r.minZ,
        r.minX,
        top,
        r.maxZ,
        r.maxX,
        top,
        r.maxZ,
        r.minX,
        top,
        r.minZ,
        r.maxX,
        top,
        r.maxZ,
        r.maxX,
        top,
        r.minZ,
      );
    maskGeo.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
    this.mask = new ShaderMaterial({
      vertexShader:
        'void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'void main() { gl_FragColor = vec4(0.0); }',
      colorWrite: false,
      depthWrite: true,
      depthTest: true,
    });
    const mask = new Mesh(maskGeo, this.mask);
    mask.name = 'moat-mask';
    mask.renderOrder = -2;
    mask.frustumCulled = false;
    // ---- the channel: stone walls from the lawn down past the water, a moss band at the
    // waterline, the floor
    const p = new PartList();
    const deep = top - plan.floorY;
    for (const e of moatEdges(plan.strips)) {
      const len = e.to - e.from;
      const mid = (e.from + e.to) / 2;
      // the wall faces the water: a quad from the top to the floor, plus a moss band and course
      // lines on it
      const x0 = e.axis === 'x' ? e.at : e.from;
      const x1 = e.axis === 'x' ? e.at : e.to;
      const z0 = e.axis === 'x' ? e.from : e.at;
      const z1 = e.axis === 'x' ? e.to : e.at;
      const wall = (y0: number, y1: number, color: string, off = 0): void => {
        const ox = e.axis === 'x' ? e.water * off : 0;
        const oz = e.axis === 'z' ? e.water * off : 0;
        p.quad(
          [x0 + ox, y0, z0 + oz],
          [x1 + ox, y0, z1 + oz],
          [x1 + ox, y1, z1 + oz],
          [x0 + ox, y1, z0 + oz],
          color,
          true,
        );
      };
      wall(plan.floorY, top, '#8d8372');
      wall(plan.waterY - 0.05, plan.waterY + 0.32, '#6f8650', 0.004);
      for (const y of [top - 0.3, top - 0.6]) wall(y - 0.015, y + 0.015, '#6f665a', 0.006);
      // a coping kerb on the bank (not where the bridge lands)
      const onBridge =
        e.axis === 'z' && e.from < bridgeX[1] && e.to > bridgeX[0] && e.at < 9 && e.at > 5;
      if (!onBridge) {
        const kx = e.axis === 'x' ? e.at - e.water * 0.17 : mid;
        const kz = e.axis === 'z' ? e.at - e.water * 0.17 : mid;
        p.box(
          kx,
          TERRAIN_Y + 0.06,
          kz,
          e.axis === 'x' ? 0.36 : len,
          0.12,
          e.axis === 'z' ? 0.36 : len,
          '#b3a893',
        );
      } else {
        // where the bridge lands: the kerb on either side of the deck only
        for (const [a, b] of [
          [e.from, bridgeX[0] - 0.2],
          [bridgeX[1] + 0.2, e.to],
        ] as const)
          if (b - a > 0.1)
            p.box(
              (a + b) / 2,
              TERRAIN_Y + 0.06,
              e.at - e.water * 0.17,
              b - a,
              0.12,
              0.36,
              '#b3a893',
            );
      }
    }
    for (const r of plan.strips)
      p.box(
        (r.minX + r.maxX) / 2,
        plan.floorY - 0.05,
        (r.minZ + r.maxZ) / 2,
        r.maxX - r.minX,
        0.1,
        r.maxZ - r.minZ,
        '#4d5a4a',
      );
    void deep;
    this.toon = warmRamp(new MeshToonMaterial({ vertexColors: true, gradientMap: toonGradient() }));
    const channelGeo = p.merge() ?? new BufferGeometry();
    const channel = new Mesh(channelGeo, this.toon);
    channel.name = 'moat-channel';
    channel.renderOrder = -3;
    channel.receiveShadow = true;
    // the kerbs stand on the lawn and draw normally
    const wpos: number[] = [];
    for (const r of plan.strips)
      wpos.push(
        r.minX,
        plan.waterY,
        r.minZ,
        r.minX,
        plan.waterY,
        r.maxZ,
        r.maxX,
        plan.waterY,
        r.maxZ,
        r.minX,
        plan.waterY,
        r.minZ,
        r.maxX,
        plan.waterY,
        r.maxZ,
        r.maxX,
        plan.waterY,
        r.minZ,
      );
    const waterGeo = new BufferGeometry();
    waterGeo.setAttribute('position', new BufferAttribute(new Float32Array(wpos), 3));
    this.water = new ShaderMaterial({
      vertexShader: WATER_VERT,
      fragmentShader: WATER_FRAG,
      uniforms: {
        uTime: { value: 0 },
        uNight: { value: 0 },
        uDeep: { value: new Color('#2f5a5c') },
        uLight: { value: new Color('#7fb3a4') },
      },
    });
    const water = new Mesh(waterGeo, this.water);
    water.name = 'moat-water';
    water.renderOrder = -3;
    water.frustumCulled = false;
    this.group.add(mask, channel, water);
  }

  update(dt: number): void {
    (this.water.uniforms.uTime as { value: number }).value += dt;
  }

  setNight(night: number): void {
    (this.water.uniforms.uNight as { value: number }).value = night;
  }

  dispose(): void {
    this.group.traverse((o) => {
      const m = o as Mesh;
      if (m.isMesh) m.geometry.dispose();
    });
    this.water.dispose();
    this.toon.dispose();
    this.mask.dispose();
    this.group.removeFromParent();
  }
}
