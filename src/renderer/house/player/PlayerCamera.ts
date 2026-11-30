import { PerspectiveCamera, Vector3 } from 'three';
import type { HouseCamera } from '../camera/OverviewCamera';
import { FOV_DEFAULT, easeToward } from './playerMath';
import { ARM_LENGTH, ARM_PADDING, easeArm, resolveArm } from './springArm';

export type CameraMode = 'first' | 'third';

/** A ray against the walls: the distance to the first hit within `far`, or null */
export type WallRay = (origin: Vector3, dir: Vector3, far: number) => number | null;

const SHOULDER = 0.32;
const PROBES: readonly [number, number][] = [
  [0, 0],
  [0.16, 0],
  [-0.16, 0],
  [0, 0.16],
  [0, -0.16],
];

const _back = new Vector3();
const _right = new Vector3();
const _up = new Vector3();
const _origin = new Vector3();
const _probe = new Vector3();

export class PlayerCamera implements HouseCamera {
  readonly camera = new PerspectiveCamera(FOV_DEFAULT, 1.6, 0.05, 1200);
  mode: CameraMode = 'first';
  reducedMotion = false;
  readonly eye = new Vector3();
  yaw = 0;
  pitch = 0;
  // the player's chosen field of view (degrees); the camera eases to it, plus the jog kick.
  fovGoal = FOV_DEFAULT;
  wallRay: WallRay | null = null;
  private fov = FOV_DEFAULT;
  private arm = ARM_LENGTH;
  private aspect = 1.6;

  constructor() {
    this.camera.rotation.order = 'YXZ';
  }

  get armLength(): number {
    return this.mode === 'third' ? this.arm : ARM_LENGTH;
  }

  setAspect(aspect: number): void {
    this.aspect = Math.max(0.2, aspect);
    this.camera.aspect = this.aspect;
    this.camera.updateProjectionMatrix();
  }

  snap(): void {
    this.fov = this.fovGoal;
    this.arm = ARM_LENGTH;
  }

  update(dt: number): boolean {
    const cam = this.camera;
    this.fov = this.reducedMotion
      ? this.fovGoal
      : easeToward(this.fov, this.fovGoal, 6, Math.min(dt, 0.1));
    if (Math.abs(cam.fov - this.fov) > 0.001) {
      cam.fov = this.fov;
      cam.updateProjectionMatrix();
    }
    // The camera looks down its own -z: facing +z at yaw 0 is a half turn.
    cam.rotation.set(this.pitch, this.yaw + Math.PI, 0, 'YXZ');
    if (this.mode === 'first') {
      cam.position.copy(this.eye);
      return true;
    }
    // third person: back along the view direction from the shoulder.
    cam.updateMatrixWorld();
    const cp = Math.cos(this.pitch);
    _back.set(-Math.sin(this.yaw) * cp, -Math.sin(this.pitch), -Math.cos(this.yaw) * cp);
    _right.set(-Math.cos(this.yaw), 0, Math.sin(this.yaw));
    _up.set(0, 1, 0);
    // The shoulder itself may be behind a wall (standing close to one): slide the pivot in
    let side = SHOULDER;
    if (this.wallRay) {
      const shoulder = this.wallRay(this.eye, _right, SHOULDER + ARM_PADDING);
      if (shoulder !== null) side = Math.max(0, shoulder - ARM_PADDING);
    }
    _origin.copy(this.eye).addScaledVector(_right, side);
    let reach = ARM_LENGTH;
    if (this.wallRay) {
      for (const [dx, dy] of PROBES) {
        _probe.copy(_origin).addScaledVector(_right, dx).addScaledVector(_up, dy);
        const hit = this.wallRay(_probe, _back, ARM_LENGTH + ARM_PADDING);
        reach = Math.min(reach, resolveArm(ARM_LENGTH, hit));
      }
    }
    this.arm = easeArm(this.arm, reach, dt, this.reducedMotion);
    cam.position.copy(_origin).addScaledVector(_back, this.arm);
    return true;
  }
}
