// The small, lived-in things on every desk that no kit model gives

import {
  BufferGeometry,
  CatmullRomCurve3,
  Float32BufferAttribute,
  TubeGeometry,
  Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export interface DeskPoint {
  x: number;
  z: number;
}

// The desk's top: x from 0.1 to 1.0, z from 1.3 to 3.1 (desk centre 0.55, 2.2).
export const DESK_TOP_RECT = { x0: 0.1, x1: 1.0, z0: 1.3, z1: 3.1 } as const;

export const CABLE_RADIUS = 0.0055;

export const CABLES: readonly (readonly DeskPoint[])[] = [
  // keyboard to the monitor
  [
    { x: 0.8, z: 2.2 },
    { x: 0.69, z: 2.27 },
    { x: 0.6, z: 2.17 },
    { x: 0.5, z: 2.23 },
    { x: 0.45, z: 2.2 },
  ],
  // mouse to the monitor
  [
    { x: 0.87, z: 1.82 },
    { x: 0.76, z: 1.72 },
    { x: 0.64, z: 1.84 },
    { x: 0.55, z: 2.0 },
    { x: 0.45, z: 2.1 },
  ],
];

export const PEN_CUP = { x: 0.2, z: 2.72, radius: 0.032, height: 0.075 } as const;
export const STICKY_PAD = { x: 0.52, z: 2.76, size: 0.075, yaw: 0.35 } as const;

export const PENS: readonly { lean: [number, number]; colour: string; length: number }[] = [
  { lean: [0.16, -0.1], colour: '#C4524B', length: 0.1 },
  { lean: [-0.1, 0.14], colour: '#3F6FA8', length: 0.092 },
  { lean: [0.02, 0.2], colour: '#E5B94E', length: 0.105 },
];

export const STICKY_COLOURS: readonly string[] = ['#F2D45C', '#EE9AA6'];

export function buildCableGeometry(y: number): BufferGeometry {
  const tubes = CABLES.map((path) => {
    const curve = new CatmullRomCurve3(path.map((p) => new Vector3(p.x, y + CABLE_RADIUS, p.z)));
    return new TubeGeometry(curve, 18, CABLE_RADIUS, 4, false);
  });
  const merged = mergeGeometries(tubes);
  for (const t of tubes) t.dispose();
  return merged;
}

export function paintShadeGradient(geometry: BufferGeometry): void {
  if (geometry.getAttribute('color')) return;
  const position = geometry.getAttribute('position');
  const normal = geometry.getAttribute('normal');
  if (!position || !normal) return;
  geometry.computeBoundingBox();
  const box = geometry.boundingBox;
  if (!box) return;
  const height = Math.max(1e-6, box.max.y - box.min.y);
  const colors = new Float32Array(position.count * 3);
  for (let i = 0; i < position.count; i++) {
    // the camera looks from +x, +z: those faces catch the room's light
    const facing = Math.max(
      0,
      normal.getX(i) * 0.62 + normal.getZ(i) * 0.62 + normal.getY(i) * 0.3,
    );
    const rise = (position.getY(i) - box.min.y) / height;
    const v = Math.min(1, 0.8 + 0.2 * facing) * (0.9 + 0.1 * rise);
    colors[i * 3] = v;
    colors[i * 3 + 1] = v * 0.985;
    colors[i * 3 + 2] = v * 0.94;
  }
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3));
}
