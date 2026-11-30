// The build camera (Crew House C8)

import { OrthographicCamera, Vector3 } from 'three';
import type { HouseCamera } from './OverviewCamera';

export interface FloorBox {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export function fitHeight(box: FloorBox, aspect: number, margin = 1.5, minHeight = 6): number {
  const w = box.maxX - box.minX + margin * 2;
  const d = box.maxZ - box.minZ + margin * 2;
  return Math.max(minHeight, d, w / Math.max(0.2, aspect));
}

export const MIN_VIEW_HEIGHT = 3;
export const MAX_VIEW_HEIGHT = 90;

export function clampHeight(h: number): number {
  return Math.min(MAX_VIEW_HEIGHT, Math.max(MIN_VIEW_HEIGHT, h));
}

export function panDelta(
  dxPx: number,
  dyPx: number,
  viewHeight: number,
  pxHeight: number,
): { x: number; z: number } {
  const unit = viewHeight / Math.max(1, pxHeight);
  return { x: dxPx * unit, z: dyPx * unit };
}

const DISTANCE = 120;

export class BuildCamera implements HouseCamera {
  readonly camera = new OrthographicCamera(-1, 1, 1, -1, 1, 400);
  // Reduced motion: every change lands at once.
  reducedMotion = false;

  private readonly target = new Vector3(20, 0, 14);
  private readonly goalTarget = new Vector3(20, 0, 14);
  private viewHeight = 24;
  private goalHeight = 24;
  private aspect = 1.6;
  private moving = true;
  private bounds: FloorBox = { minX: -10, maxX: 60, minZ: -10, maxZ: 60 };

  constructor() {
    this.camera.up.set(0, 0, 1);
    this.apply();
  }

  setAspect(aspect: number): void {
    this.aspect = Math.max(0.2, aspect);
    this.moving = true;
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

  setBounds(b: FloorBox): void {
    this.bounds = b;
  }

  frame(box: FloorBox, instant = false): void {
    this.goalTarget.set((box.minX + box.maxX) / 2, this.goalTarget.y, (box.minZ + box.maxZ) / 2);
    this.goalHeight = clampHeight(fitHeight(box, this.aspect));
    if (instant || this.reducedMotion) this.snap();
    this.moving = true;
  }

  /** The floor plane the camera looks at (the level's y) */
  setPlane(y: number): void {
    this.goalTarget.y = y;
    this.target.y = y;
    this.moving = true;
  }

  snap(): void {
    this.target.copy(this.goalTarget);
    this.viewHeight = this.goalHeight;
    this.apply();
  }

  panPixels(dx: number, dy: number, pxHeight: number): void {
    const d = panDelta(dx, dy, this.viewHeight, pxHeight);
    this.goalTarget.x += d.x;
    this.goalTarget.z += d.z;
    this.clampTarget();
    this.target.copy(this.goalTarget);
    this.moving = true;
  }

  panKeys(right: number, up: number, dt: number): void {
    const speed = (this.viewHeight / 1.5) * dt;
    this.goalTarget.x -= right * speed;
    this.goalTarget.z += up * speed;
    this.clampTarget();
    this.moving = true;
  }

  // Zoom by a factor (below 1 is closer), keeping the floor point under (ndcX, ndcY) where it is.
  zoom(factor: number, ndcX = 0, ndcY = 0): void {
    const before = this.unproject(ndcX, ndcY, this.goalTarget.y, true);
    this.goalHeight = clampHeight(this.goalHeight * factor);
    // the point under the cursor must stay put: shift the target by how far it moved
    const half = this.goalHeight / 2;
    const w = half * this.aspect;
    // screen right = world -x, screen up = world +z
    const after = { x: this.goalTarget.x - ndcX * w, z: this.goalTarget.z + ndcY * half };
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
    const half = h / 2;
    return { x: t.x - ndcX * half * this.aspect, y: planeY, z: t.z + ndcY * half };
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
    const settled =
      this.target.distanceToSquared(this.goalTarget) < 1e-5 &&
      Math.abs(this.viewHeight - this.goalHeight) < 1e-3;
    if (settled) {
      this.target.copy(this.goalTarget);
      this.viewHeight = this.goalHeight;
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
    cam.position.set(this.target.x, this.target.y + DISTANCE, this.target.z);
    cam.up.set(0, 0, 1);
    cam.lookAt(this.target);
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
  }
}
