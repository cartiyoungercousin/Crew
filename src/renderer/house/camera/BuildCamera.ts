// The build camera (Crew House C8)

import { OrthographicCamera, Vector3 } from 'three';
import type { HouseCamera } from './OverviewCamera';

export interface FloorBox {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

// Pixels of the window covered by panels on each side (the floor is framed in what is left).
export interface ViewInsets {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export function fitHeight(
  box: FloorBox,
  aspect: number,
  margin = 1.5,
  minHeight = 6,
  sinElev = 1,
): number {
  const w = box.maxX - box.minX + margin * 2;
  // tilted, the depth of the floor is foreshortened and the low walls stand up a little
  const d = (box.maxZ - box.minZ + margin * 2) * sinElev + 1.2 * Math.sqrt(1 - sinElev * sinElev);
  return Math.max(minHeight, d, w / Math.max(0.2, aspect));
}

export const MIN_VIEW_HEIGHT = 3;
export const MAX_VIEW_HEIGHT = 90;
export const PLAN_ELEVATION = Math.PI / 2;
export const TILT_ELEVATION = (52 * Math.PI) / 180;

export function clampHeight(h: number, min = MIN_VIEW_HEIGHT, max = MAX_VIEW_HEIGHT): number {
  return Math.min(max, Math.max(min, h));
}

export function panDelta(
  dxPx: number,
  dyPx: number,
  viewHeight: number,
  pxHeight: number,
  sinElev = 1,
): { x: number; z: number } {
  const unit = viewHeight / Math.max(1, pxHeight);
  return { x: dxPx * unit, z: (dyPx * unit) / Math.max(0.2, sinElev) };
}

// Where the middle of the free part of the window is, in normalised screen units (0, 0 with no
// panels)
export function insetCentre(insets: ViewInsets, w: number, h: number): { x: number; y: number } {
  return {
    x: (insets.left - insets.right) / Math.max(1, w),
    y: (insets.bottom - insets.top) / Math.max(1, h),
  };
}

const DISTANCE = 120;
const NO_INSETS: ViewInsets = { left: 0, right: 0, top: 0, bottom: 0 };

export class BuildCamera implements HouseCamera {
  readonly camera = new OrthographicCamera(-1, 1, 1, -1, 1, 400);
  // Reduced motion: every change lands at once.
  reducedMotion = false;

  private readonly target = new Vector3(20, 0, 14);
  private readonly goalTarget = new Vector3(20, 0, 14);
  private viewHeight = 24;
  private goalHeight = 24;
  private elev = PLAN_ELEVATION;
  private goalElev = PLAN_ELEVATION;
  private aspect = 1.6;
  private moving = true;
  private bounds: FloorBox = { minX: -10, maxX: 60, minZ: -10, maxZ: 60 };
  private minHeight = MIN_VIEW_HEIGHT;
  private maxHeight = MAX_VIEW_HEIGHT;
  private insets: ViewInsets = NO_INSETS;
  private px = { w: 1600, h: 1000 };
  private lastBox: FloorBox | null = null;

  constructor() {
    this.camera.up.set(0, 0, 1);
    this.apply();
  }

  setAspect(aspect: number): void {
    this.aspect = Math.max(0.2, aspect);
    this.moving = true;
  }

  /** The canvas size in pixels and the panels over it: framing keeps the floor in the free part */
  setInsets(insets: ViewInsets, w: number, h: number): void {
    this.insets = insets;
    this.px = { w: Math.max(1, w), h: Math.max(1, h) };
  }

  get height(): number {
    return this.goalHeight;
  }

  get currentHeight(): number {
    return this.viewHeight;
  }

  get center(): { x: number; z: number } {
    return { x: this.goalTarget.x, z: this.goalTarget.z };
  }

  get tilted(): boolean {
    return this.goalElev < PLAN_ELEVATION - 1e-3;
  }

  setBounds(b: FloorBox): void {
    this.bounds = b;
    this.clampTarget();
  }

  /** Zoom limits for the floor being built (metres of picture height) */
  setZoomRange(min: number, max: number): void {
    this.minHeight = Math.max(MIN_VIEW_HEIGHT, min);
    this.maxHeight = Math.min(MAX_VIEW_HEIGHT, Math.max(this.minHeight + 1, max));
    this.goalHeight = clampHeight(this.goalHeight, this.minHeight, this.maxHeight);
  }

  fitFor(box: FloorBox, elev = this.goalElev): number {
    const fw = (this.px.w - this.insets.left - this.insets.right) / this.px.w;
    const fh = (this.px.h - this.insets.top - this.insets.bottom) / this.px.h;
    const free = { w: Math.max(0.25, fw), h: Math.max(0.25, fh) };
    return fitHeight(box, (this.aspect * free.w) / free.h, 1.5, 6, Math.sin(elev)) / free.h;
  }

  frame(box: FloorBox, instant = false): void {
    this.lastBox = box;
    const h = clampHeight(this.fitFor(box), this.minHeight, this.maxHeight);
    const c = insetCentre(this.insets, this.px.w, this.px.h);
    const half = h / 2;
    // the box centre must land on the free part's centre: screen right = world -x, screen up =
    // world +z
    this.goalTarget.set(
      (box.minX + box.maxX) / 2 + c.x * half * this.aspect,
      this.goalTarget.y,
      (box.minZ + box.maxZ) / 2 - (c.y * half) / Math.sin(this.goalElev),
    );
    this.goalHeight = h;
    this.clampTarget();
    if (instant || this.reducedMotion) this.snap();
    this.moving = true;
  }

  // the plan (false) or the tilted view (true); the floor stays framed.
  setTilt(tilted: boolean, instant = false): void {
    this.goalElev = tilted ? TILT_ELEVATION : PLAN_ELEVATION;
    if (this.lastBox) this.frame(this.lastBox, instant);
    else if (instant || this.reducedMotion) this.snap();
    this.moving = true;
  }

  setPlane(y: number): void {
    this.goalTarget.y = y;
    this.target.y = y;
    this.moving = true;
  }

  snap(): void {
    this.target.copy(this.goalTarget);
    this.viewHeight = this.goalHeight;
    this.elev = this.goalElev;
    this.apply();
  }

  panPixels(dx: number, dy: number, pxHeight: number): void {
    const d = panDelta(dx, dy, this.viewHeight, pxHeight, Math.sin(this.elev));
    this.goalTarget.x += d.x;
    this.goalTarget.z += d.z;
    this.clampTarget();
    this.target.x = this.goalTarget.x;
    this.target.z = this.goalTarget.z;
    this.moving = true;
  }

  panKeys(right: number, up: number, dt: number): void {
    const speed = (this.viewHeight / 1.5) * dt;
    this.goalTarget.x -= right * speed;
    this.goalTarget.z += (up * speed) / Math.sin(this.goalElev);
    this.clampTarget();
    this.moving = true;
  }

  // Zoom by a factor (below 1 is closer), keeping the floor point under (ndcX, ndcY) where it is.
  zoom(factor: number, ndcX = 0, ndcY = 0): void {
    const before = this.unproject(ndcX, ndcY, this.goalTarget.y, true);
    this.goalHeight = clampHeight(this.goalHeight * factor, this.minHeight, this.maxHeight);
    // the point under the cursor must stay put: shift the target by how far it moved
    const half = this.goalHeight / 2;
    const w = half * this.aspect;
    // screen right = world -x, screen up = world +z
    const after = {
      x: this.goalTarget.x - ndcX * w,
      z: this.goalTarget.z + (ndcY * half) / Math.sin(this.goalElev),
    };
    this.goalTarget.x += before.x - after.x;
    this.goalTarget.z += before.z - after.z;
    this.clampTarget();
    this.moving = true;
  }

  private clampTarget(): void {
    const b = this.bounds;
    this.goalTarget.x = Math.min(b.maxX, Math.max(b.minX, this.goalTarget.x));
    this.goalTarget.z = Math.min(b.maxZ, Math.max(b.minZ, this.goalTarget.z));
  }

  unproject(
    ndcX: number,
    ndcY: number,
    planeY: number,
    useGoal = false,
  ): { x: number; y: number; z: number } {
    const t = useGoal ? this.goalTarget : this.target;
    const h = useGoal ? this.goalHeight : this.viewHeight;
    const e = useGoal ? this.goalElev : this.elev;
    const half = h / 2;
    const s = Math.sin(e);
    const c = Math.cos(e);
    const v = ndcY * half;
    return { x: t.x - ndcX * half * this.aspect, y: planeY, z: t.z + (v - (planeY - t.y) * c) / s };
  }

  metresPerPixel(pxHeight: number): number {
    return this.viewHeight / Math.max(1, pxHeight);
  }

  update(dt: number): boolean {
    if (!this.moving) return false;
    if (this.reducedMotion) {
      this.snap();
      this.moving = false;
      return true;
    }
    const k = 1 - Math.exp(-dt * 12);
    this.target.lerp(this.goalTarget, k);
    this.viewHeight += (this.goalHeight - this.viewHeight) * k;
    this.elev += (this.goalElev - this.elev) * k;
    const settled =
      this.target.distanceToSquared(this.goalTarget) < 1e-5 &&
      Math.abs(this.viewHeight - this.goalHeight) < 1e-3 &&
      Math.abs(this.elev - this.goalElev) < 1e-4;
    if (settled) {
      this.target.copy(this.goalTarget);
      this.viewHeight = this.goalHeight;
      this.elev = this.goalElev;
      this.moving = false;
    }
    this.apply();
    return true;
  }

  private apply(): void {
    const half = this.viewHeight / 2;
    const cam = this.camera;
    cam.left = -half * this.aspect;
    cam.right = half * this.aspect;
    cam.top = half;
    cam.bottom = -half;
    // from the street side (-z), looking down at the target; straight down in the plan
    const s = Math.sin(this.elev);
    const c = Math.cos(this.elev);
    cam.position.set(this.target.x, this.target.y + DISTANCE * s, this.target.z - DISTANCE * c);
    cam.up.set(0, 0, 1);
    cam.lookAt(this.target);
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
  }
}
