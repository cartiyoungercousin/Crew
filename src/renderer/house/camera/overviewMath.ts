export const ELEVATION_DEG = 38;
export const BASE_AZIMUTH = Math.PI / 4;
/** Visible height in metres: how close and how far the user can zoom */
export const MIN_VIEW_HEIGHT = 5;
export const MAX_VIEW_HEIGHT = 240;
export const EASE_SECONDS = 0.28;
export const FOCUS_LIFT = 1.1;

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export function azimuthOfStep(step: number): number {
  return BASE_AZIMUTH + step * (Math.PI / 2);
}

export function easeTo(
  current: number,
  target: number,
  dt: number,
  seconds = EASE_SECONDS,
): number {
  if (seconds <= 0) return target;
  const k = 1 - Math.exp((-dt * 5.5) / seconds);
  const next = current + (target - current) * k;
  return Math.abs(target - next) < 1e-4 ? target : next;
}

export function eyeDirection(azimuth: number, elevationDeg = ELEVATION_DEG): Vec3 {
  const e = (elevationDeg * Math.PI) / 180;
  return { x: Math.cos(azimuth) * Math.cos(e), y: Math.sin(e), z: Math.sin(azimuth) * Math.cos(e) };
}

export function groundAxes(azimuth: number): { right: Vec3; up: Vec3 } {
  const cx = Math.cos(azimuth);
  const cz = Math.sin(azimuth);
  // The camera looks along (-cx, -cz); right = forward x up = (cz, -cx).
  return { right: { x: cz, y: 0, z: -cx }, up: { x: -cx, y: 0, z: -cz } };
}

// Move a target by a drag of (dx, dy) pixels: the point under the pointer stays under it.
export function panByPixels(
  target: Vec3,
  azimuth: number,
  dxPx: number,
  dyPx: number,
  metersPerPixel: number,
  elevationDeg = ELEVATION_DEG,
): Vec3 {
  const { right, up } = groundAxes(azimuth);
  const sinE = Math.sin((elevationDeg * Math.PI) / 180);
  // Dragging right moves the world right (so the target moves left); dragging down moves the target
  // up-screen.
  const mx = -dxPx * metersPerPixel;
  const mz = (dyPx * metersPerPixel) / sinE;
  return {
    x: target.x + right.x * mx + up.x * mz,
    y: target.y,
    z: target.z + right.z * mx + up.z * mz,
  };
}

/** Pan by a key press: `forward` and `side` in metres along the screen's up and right on the ground */
export function panByKeys(target: Vec3, azimuth: number, side: number, forward: number): Vec3 {
  const { right, up } = groundAxes(azimuth);
  return {
    x: target.x + right.x * side + up.x * forward,
    y: target.y,
    z: target.z + right.z * side + up.z * forward,
  };
}

export interface Box {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
}

// the size (width, height in metres) the camera sees a box as, for this azimuth
export function projectedExtent(
  box: Box,
  azimuth: number,
  elevationDeg = ELEVATION_DEG,
): { w: number; h: number } {
  const { right } = groundAxes(azimuth);
  const dir = eyeDirection(azimuth, elevationDeg);
  // Screen up = up projected perpendicular to the view direction.
  const up = { x: -dir.x * dir.y, y: 1 - dir.y * dir.y, z: -dir.z * dir.y };
  const upLen = Math.hypot(up.x, up.y, up.z) || 1;
  let minR = Infinity;
  let maxR = -Infinity;
  let minU = Infinity;
  let maxU = -Infinity;
  for (const x of [box.minX, box.maxX])
    for (const y of [box.minY, box.maxY])
      for (const z of [box.minZ, box.maxZ]) {
        const r = x * right.x + z * right.z;
        const u = (x * up.x + y * up.y + z * up.z) / upLen;
        minR = Math.min(minR, r);
        maxR = Math.max(maxR, r);
        minU = Math.min(minU, u);
        maxU = Math.max(maxU, u);
      }
  return { w: maxR - minR, h: maxU - minU };
}

// The visible height (metres) that fits a box in a window of this aspect ratio, with a margin.
export function fitViewHeight(
  box: Box,
  azimuth: number,
  aspect: number,
  margin = 1.18,
  elevationDeg = ELEVATION_DEG,
): number {
  const ext = projectedExtent(box, azimuth, elevationDeg);
  const h = Math.max(ext.h, ext.w / Math.max(0.3, aspect)) * margin;
  return Math.min(MAX_VIEW_HEIGHT, Math.max(MIN_VIEW_HEIGHT, h));
}

export function clampViewHeight(h: number): number {
  return Math.min(MAX_VIEW_HEIGHT, Math.max(MIN_VIEW_HEIGHT, h));
}

export function zoomFactorFromWheel(deltaY: number): number {
  return Math.exp(Math.max(-300, Math.min(300, deltaY)) * 0.0016);
}

export function clampPoint(
  p: Vec3,
  min: { x: number; z: number },
  max: { x: number; z: number },
): Vec3 {
  return {
    x: Math.min(max.x, Math.max(min.x, p.x)),
    y: p.y,
    z: Math.min(max.z, Math.max(min.z, p.z)),
  };
}

export function levelAtHeight(y: number): number {
  return Math.floor((y + 0.2) / 3.2);
}
