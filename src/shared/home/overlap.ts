// Do two solid things overlap?

import type { CatalogItem } from './catalog';
import { degToYaw, rotateY } from './geometry';

export interface SolidBox {
  x: number;
  z: number;
  hx: number;
  hz: number;
  /** three.js rotation.y, radians */
  yaw: number;
  /** Heights (absolute). Without them the box is infinitely tall (a footprint only). */
  y0?: number;
  y1?: number;
}

export interface Fixture extends SolidBox {
  id: string;
}

function axes(b: SolidBox): [number, number][] {
  const c = Math.cos(b.yaw);
  const s = Math.sin(b.yaw);
  // the box's local +x and +z in the world (three.js: x' = x cos + z sin, z' = -x sin + z cos)
  return [
    [c, -s],
    [s, c],
  ];
}

function radius(b: SolidBox, ax: number, az: number): number {
  const [[ux, uz], [vx, vz]] = axes(b);
  return b.hx * Math.abs(ux * ax + uz * az) + b.hz * Math.abs(vx * ax + vz * az);
}

export function overlapDepth(a: SolidBox, b: SolidBox): number {
  let depth = Infinity;
  if (a.y0 !== undefined && a.y1 !== undefined && b.y0 !== undefined && b.y1 !== undefined) {
    depth = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
    if (depth <= 0) return 0;
  }
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  for (const [ax, az] of [...axes(a), ...axes(b)]) {
    const d = radius(a, ax, az) + radius(b, ax, az) - Math.abs(dx * ax + dz * az);
    if (d <= 0) return 0;
    depth = Math.min(depth, d);
  }
  return depth;
}

export function boxesOverlap(a: SolidBox, b: SolidBox, margin = 0.01): boolean {
  return overlapDepth(a, b) > margin;
}

// The id of the first fixture `box` overlaps by more than `margin`, or null.
export function firstOverlap(
  box: SolidBox,
  fixtures: readonly Fixture[],
  margin = 0.01,
): string | null {
  for (const f of fixtures) if (boxesOverlap(box, f, margin)) return f.id;
  return null;
}

export function itemBox(
  item: { x: number; z: number; rot: number },
  cat: { footprint?: CatalogItem['footprint'] | null; height: number },
  floorY = 0,
): SolidBox | null {
  const f = cat.footprint;
  if (!f) return null;
  const yaw = degToYaw(item.rot);
  const o = rotateY(f.dx ?? 0, f.dz ?? 0, yaw);
  return {
    x: item.x + o.x,
    z: item.z + o.z,
    hx: f.w / 2,
    hz: f.d / 2,
    yaw,
    y0: floorY,
    y1: floorY + cat.height,
  };
}
