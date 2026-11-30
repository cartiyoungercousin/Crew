import type { OrthographicCamera } from 'three';

export const PITCH = 0.16;
const DISTANCE = 2400;

export interface PxRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export function configureCamera(camera: OrthographicCamera, width: number, height: number): void {
  const cos = Math.cos(PITCH);
  const sin = Math.sin(PITCH);
  camera.left = -width / 2;
  camera.right = width / 2;
  camera.top = (height / 2) * cos;
  camera.bottom = -(height / 2) * cos;
  camera.near = 1;
  camera.far = DISTANCE * 2;
  camera.position.set(width / 2, height / 2 + sin * DISTANCE, cos * DISTANCE);
  camera.up.set(0, 1, 0);
  camera.lookAt(width / 2, height / 2, 0);
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld(true);
}

export function cropCamera(
  camera: OrthographicCamera,
  rect: PxRect,
  width: number,
  height: number,
): void {
  const cos = Math.cos(PITCH);
  // The base frustum maps window x 0..width to -width/2..width/2 around the camera x
  camera.left = rect.left - width / 2;
  camera.right = rect.right - width / 2;
  // y: screen row r maps to three y = height - r; in view space that is (y - height/2) * cos
  camera.top = (height / 2 - rect.top) * cos;
  camera.bottom = (height / 2 - rect.bottom) * cos;
  camera.updateProjectionMatrix();
}

export const laneZ = (depth: number): number => (1 - depth) * 60 - 30;

export const rectW = (r: PxRect): number => r.right - r.left;
export const rectH = (r: PxRect): number => r.bottom - r.top;

export function inflate(r: PxRect, by: number): PxRect {
  return { left: r.left - by, top: r.top - by, right: r.right + by, bottom: r.bottom + by };
}

export function union(a: PxRect, b: PxRect): PxRect {
  return {
    left: Math.min(a.left, b.left),
    top: Math.min(a.top, b.top),
    right: Math.max(a.right, b.right),
    bottom: Math.max(a.bottom, b.bottom),
  };
}

export function overlaps(a: PxRect, b: PxRect, gap = 0): boolean {
  return (
    a.left - gap < b.right &&
    b.left - gap < a.right &&
    a.top - gap < b.bottom &&
    b.top - gap < a.bottom
  );
}

export function clampRect(r: PxRect, width: number, height: number): PxRect {
  return {
    left: Math.max(0, Math.floor(r.left)),
    top: Math.max(0, Math.floor(r.top)),
    right: Math.min(width, Math.ceil(r.right)),
    bottom: Math.min(height, Math.ceil(r.bottom)),
  };
}

export const emptyRect = (r: PxRect): boolean => r.right <= r.left || r.bottom <= r.top;

export function mergeRects(rects: readonly PxRect[], gap: number, maxCount: number): PxRect[] {
  const list = rects.filter((r) => !emptyRect(r)).map((r) => ({ ...r }));
  let changed = true;
  while (changed) {
    changed = false;
    outer: for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        if (overlaps(list[i]!, list[j]!, gap)) {
          list[i] = union(list[i]!, list[j]!);
          list.splice(j, 1);
          changed = true;
          break outer;
        }
      }
    }
  }
  while (list.length > maxCount) {
    let best = [0, 1] as [number, number];
    let bestCost = Infinity;
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const u = union(list[i]!, list[j]!);
        const cost =
          rectW(u) * rectH(u) -
          rectW(list[i]!) * rectH(list[i]!) -
          rectW(list[j]!) * rectH(list[j]!);
        if (cost < bestCost) {
          bestCost = cost;
          best = [i, j];
        }
      }
    }
    list[best[0]] = union(list[best[0]]!, list[best[1]]!);
    list.splice(best[1], 1);
  }
  return list;
}

export interface Circle {
  x: number;
  y: number;
  r: number;
}

export const circleHit = (c: Circle, x: number, y: number, slop = 0): boolean =>
  Math.hypot(x - c.x, y - c.y) <= c.r + slop;

export function hitCircle(
  circles: readonly { id: string; circle: Circle }[],
  x: number,
  y: number,
  slop = 3,
): string | null {
  for (let i = circles.length - 1; i >= 0; i--) {
    const e = circles[i]!;
    if (circleHit(e.circle, x, y, slop)) return e.id;
  }
  return null;
}

export interface BodyHit {
  x: number;
  y0: number;
  y1: number;
  r: number;
}

export function bodyHit(x: number, feetY: number, size: number, pad = 8): BodyHit {
  const r = size * 0.5 + pad;
  const top = feetY - size * 1.3;
  const bottom = feetY + 6;
  const y0 = Math.min(top + r, (top + bottom) / 2);
  const y1 = Math.max(bottom - r, (top + bottom) / 2);
  return { x, y0, y1, r };
}

export function bodyHitTest(h: BodyHit, x: number, y: number, slop = 0): boolean {
  const cy = Math.min(h.y1, Math.max(h.y0, y));
  return Math.hypot(x - h.x, y - cy) <= h.r + slop;
}

export function hitBody(
  bodies: readonly { id: string; hit: BodyHit }[],
  x: number,
  y: number,
  slop = 3,
): string | null {
  for (let i = bodies.length - 1; i >= 0; i--) {
    const e = bodies[i]!;
    if (bodyHitTest(e.hit, x, y, slop)) return e.id;
  }
  return null;
}

export function buddyRect(x: number, y: number, size: number, wide = 1): PxRect {
  const w = size * 0.95 * wide;
  return { left: x - w, right: x + w, top: y - size * 2.35, bottom: y + size * 0.45 };
}
