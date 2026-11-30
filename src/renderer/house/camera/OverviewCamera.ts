import { OrthographicCamera, Vector3, type Camera } from 'three';
import {
  FOCUS_LIFT,
  azimuthOfStep,
  clampPoint,
  clampViewHeight,
  easeTo,
  eyeDirection,
  fitViewHeight,
  groundAxes,
  panByKeys,
  panByPixels,
  type Box,
  type Vec3,
} from './overviewMath';
import { levelY } from '../world/plan';

export interface HouseCamera {
  readonly camera: Camera;
  update(dt: number): boolean;
  setAspect(aspect: number): void;
}

const DISTANCE = 300;

export class OverviewCamera implements HouseCamera {
  readonly camera = new OrthographicCamera(-1, 1, 1, -1, 1, 900);

  private readonly target = new Vector3(20, 1, 12);
  private azimuth = azimuthOfStep(0);
  private viewHeight = 30;
  /** where the camera is heading */
  private readonly goalTarget = new Vector3(20, 1, 12);
  private goalStep = 0;
  private goalViewHeight = 30;
  private aspect = 1.6;
  private bounds = { min: { x: -30, z: -70 }, max: { x: 190, z: 70 } };
  /** Reduced motion: every change lands at once */
  reducedMotion = false;
  private moving = true;

  constructor() {
    this.apply();
  }

  get step(): number {
    return this.goalStep;
  }

  get viewHeightGoal(): number {
    return this.goalViewHeight;
  }

  get currentViewHeight(): number {
    return this.viewHeight;
  }

  get targetPoint(): Vec3 {
    return { x: this.goalTarget.x, y: this.goalTarget.y, z: this.goalTarget.z };
  }

  setAspect(aspect: number): void {
    this.aspect = Math.max(0.2, aspect);
    this.moving = true;
  }

  setBounds(min: { x: number; z: number }, max: { x: number; z: number }): void {
    this.bounds = { min, max };
  }

  /** Quarter turn around the target: +1 anticlockwise, -1 clockwise, seen from above */
  orbit(dir: 1 | -1): void {
    this.goalStep += dir;
    this.moving = true;
  }

  setStep(step: number, instant = false): void {
    this.goalStep = step;
    if (instant) this.azimuth = azimuthOfStep(step);
    this.moving = true;
  }

  // Slide the view with a drag of the pointer, in pixels of a canvas `heightPx` tall.
  panPixels(dx: number, dy: number, heightPx: number): void {
    const mpp = this.viewHeight / Math.max(1, heightPx);
    const moved = panByPixels(this.goalTarget, azimuthOfStep(this.goalStep), dx, dy, mpp);
    this.setGoalTarget(moved.x, this.goalTarget.y, moved.z);
    // A drag is direct: do not let the easing lag behind the pointer
    this.target.x = this.goalTarget.x;
    this.target.z = this.goalTarget.z;
    this.moving = true;
  }

  /** Slide by keys: `side` and `forward` in metres */
  panKeys(side: number, forward: number): void {
    const moved = panByKeys(this.goalTarget, azimuthOfStep(this.goalStep), side, forward);
    this.setGoalTarget(moved.x, this.goalTarget.y, moved.z);
    this.moving = true;
  }

  zoom(factor: number, ndcX = 0, ndcY = 0): void {
    const next = clampViewHeight(this.goalViewHeight * factor);
    const halfH = this.goalViewHeight / 2;
    const halfH2 = next / 2;
    const { right } = groundAxes(azimuthOfStep(this.goalStep));
    const dir = eyeDirection(azimuthOfStep(this.goalStep));
    // Screen up (3D): up projected perpendicular to the view direction.
    const up = new Vector3(-dir.x * dir.y, 1 - dir.y * dir.y, -dir.z * dir.y).normalize();
    const dW = (halfH - halfH2) * this.aspect * ndcX;
    const dH = (halfH - halfH2) * ndcY;
    this.setGoalTarget(
      this.goalTarget.x + right.x * dW + up.x * dH,
      this.goalTarget.y + up.y * dH,
      this.goalTarget.z + right.z * dW + up.z * dH,
    );
    this.goalViewHeight = next;
    this.moving = true;
  }

  setFocusLevel(level: number | 'all', topLevel: number): void {
    const y = level === 'all' ? (levelY(topLevel) + 3.2) / 2 : levelY(level) + FOCUS_LIFT;
    this.goalTarget.y = y;
    this.moving = true;
  }

  lookAt(x: number, z: number, viewHeight?: number, instant = false): void {
    this.setGoalTarget(x, this.goalTarget.y, z);
    if (viewHeight !== undefined) this.goalViewHeight = clampViewHeight(viewHeight);
    if (instant || this.reducedMotion) {
      this.target.x = this.goalTarget.x;
      this.target.z = this.goalTarget.z;
      this.viewHeight = this.goalViewHeight;
    }
    this.moving = true;
  }

  /** Fit a box (the house, the street) in the window */
  frame(box: Box, instant = false, margin = 1.18): void {
    const az = azimuthOfStep(this.goalStep);
    this.goalViewHeight = fitViewHeight(box, az, this.aspect, margin);
    this.setGoalTarget((box.minX + box.maxX) / 2, this.goalTarget.y, (box.minZ + box.maxZ) / 2);
    if (instant || this.reducedMotion) {
      this.target.x = this.goalTarget.x;
      this.target.z = this.goalTarget.z;
      this.viewHeight = this.goalViewHeight;
    }
    this.moving = true;
  }

  // The fit for a box without moving the camera: the view height it needs.
  heightToFit(box: Box): number {
    return fitViewHeight(box, azimuthOfStep(this.goalStep), this.aspect);
  }

  private setGoalTarget(x: number, y: number, z: number): void {
    const c = clampPoint({ x, y, z }, this.bounds.min, this.bounds.max);
    this.goalTarget.set(c.x, y, c.z);
  }

  snap(): void {
    this.target.copy(this.goalTarget);
    this.azimuth = azimuthOfStep(this.goalStep);
    this.viewHeight = this.goalViewHeight;
    this.apply();
  }

  update(dt: number): boolean {
    if (!this.moving) return false;
    const seconds = this.reducedMotion ? 0 : undefined;
    const az = azimuthOfStep(this.goalStep);
    this.azimuth = easeTo(this.azimuth, az, dt, seconds);
    this.viewHeight = easeTo(this.viewHeight, this.goalViewHeight, dt, seconds);
    this.target.x = easeTo(this.target.x, this.goalTarget.x, dt, seconds);
    this.target.y = easeTo(this.target.y, this.goalTarget.y, dt, seconds);
    this.target.z = easeTo(this.target.z, this.goalTarget.z, dt, seconds);
    this.apply();
    const done =
      this.azimuth === az &&
      this.viewHeight === this.goalViewHeight &&
      this.target.x === this.goalTarget.x &&
      this.target.y === this.goalTarget.y &&
      this.target.z === this.goalTarget.z;
    if (done) this.moving = false;
    return true;
  }

  get isMoving(): boolean {
    return this.moving;
  }

  private apply(): void {
    const cam = this.camera;
    const halfH = this.viewHeight / 2;
    cam.top = halfH;
    cam.bottom = -halfH;
    cam.left = -halfH * this.aspect;
    cam.right = halfH * this.aspect;
    cam.zoom = 1;
    cam.updateProjectionMatrix();
    const dir = eyeDirection(this.azimuth);
    cam.position.set(
      this.target.x + dir.x * DISTANCE,
      this.target.y + dir.y * DISTANCE,
      this.target.z + dir.z * DISTANCE,
    );
    cam.lookAt(this.target);
    cam.updateMatrixWorld(true);
  }

  metersPerPixel(heightPx: number): number {
    return this.viewHeight / Math.max(1, heightPx);
  }
}
