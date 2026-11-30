import {
  BufferAttribute,
  BufferGeometry,
  CircleGeometry,
  Color,
  Mesh,
  MeshToonMaterial,
  PlaneGeometry,
  RingGeometry,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { roomsOf, type Blueprint } from '@shared/home/blueprint';
import type { Rect } from '@shared/home/geometry';
import { toonGradient } from '../../office/scene/style/toon';
import { levelY } from './plan';
import { warmRamp } from './warmRamp';

export const HELIPAD_ROOM = 'helipad';
/** How far over the terrace's floor line the paint lies (m): the deck panels' top is 0.045 over it */
export const PAINT_LIFT = 0.06;

const PAD = '#5f6b6e';
const PAINT = '#f4f1e8';
const AMBER = '#f2b33d';

export interface HelipadSpec {
  level: number;
  x: number;
  z: number;
  radius: number;
}

export function helipadSpec(bp: Blueprint, expansions: readonly string[] = []): HelipadSpec | null {
  if (bp.style === 'castle') return null;
  for (const f of bp.floors) {
    const room = roomsOf(bp, expansions, f.level).find(
      (r) => r.id === HELIPAD_ROOM && r.kind === 'terrace',
    );
    if (!room) continue;
    const r: Rect = room.rect;
    const radius = Math.min(r.maxX - r.minX, r.maxZ - r.minZ) / 2 - 1.5;
    if (radius < 2) return null;
    return { level: f.level, x: (r.minX + r.maxX) / 2, z: (r.minZ + r.maxZ) / 2, radius };
  }
  return null;
}

function painted(geo: BufferGeometry, color: string, y: number): BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.rotateX(-Math.PI / 2);
  g.translate(0, y, 0);
  const c = new Color(color);
  const n = g.getAttribute('position').count;
  const colors = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) colors.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new BufferAttribute(colors, 3));
  g.deleteAttribute('uv');
  return g;
}

function rect(
  w: number,
  d: number,
  x: number,
  z: number,
  color: string,
  y: number,
): BufferGeometry {
  const g = painted(new PlaneGeometry(w, d), color, y);
  g.translate(x, 0, z);
  return g;
}

export function helipadGeometry(radius: number): BufferGeometry {
  const s = radius / 5;
  const parts: BufferGeometry[] = [
    painted(new CircleGeometry(radius - 0.05, 48), PAD, 0),
    painted(new RingGeometry(radius - 0.45 * s, radius, 64), PAINT, 0.002),
    painted(new RingGeometry(radius - 0.95 * s, radius - 0.75 * s, 64), AMBER, 0.002),
    // the H: two uprights and the bar
    rect(0.7 * s, 4.0 * s, -1.25 * s, 0, PAINT, 0.004),
    rect(0.7 * s, 4.0 * s, 1.25 * s, 0, PAINT, 0.004),
    rect(1.9 * s, 0.7 * s, 0, 0, PAINT, 0.004),
  ];
  // four touchdown marks just outside the circle, on the diagonals
  for (let k = 0; k < 4; k++) {
    const a = Math.PI / 4 + (k * Math.PI) / 2;
    const m = rect(0.9 * s, 0.25 * s, 0, 0, AMBER, 0.002);
    m.rotateY(-a);
    m.translate(Math.cos(a) * (radius + 0.6 * s), 0, Math.sin(a) * (radius + 0.6 * s));
    parts.push(m);
  }
  const merged = mergeGeometries(parts) ?? new BufferGeometry();
  for (const p of parts) p.dispose();
  merged.computeVertexNormals();
  return merged;
}

export class HelipadMarkings {
  readonly mesh: Mesh;
  readonly level: number;

  constructor(spec: HelipadSpec) {
    this.level = spec.level;
    const material = warmRamp(
      new MeshToonMaterial({ vertexColors: true, gradientMap: toonGradient() }),
    );
    this.mesh = new Mesh(helipadGeometry(spec.radius), material);
    this.mesh.position.set(spec.x, levelY(spec.level) + PAINT_LIFT, spec.z);
    this.mesh.receiveShadow = true;
    this.mesh.castShadow = false;
    this.mesh.name = 'helipad-markings';
    this.mesh.matrixAutoUpdate = false;
    this.mesh.updateMatrix();
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as MeshToonMaterial).dispose();
    this.mesh.removeFromParent();
  }
}
