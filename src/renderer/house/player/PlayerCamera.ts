import { PerspectiveCamera, Quaternion, Vector3 } from 'three';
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
const _goal = new Vector3();
const _turn = new Quaternion();

export class PlayerCamera implements HouseCamera {
  readonly camera = new PerspectiveCamera(FOV_DEFAULT, 1.6, 0.05, 1200);
  mode: CameraMode = 'first';
  reducedMotion = false;
  readonly eye = new Vector3();
  yaw = 0;
  pitch = 0;
  fovGoal = FOV_DEFAULT;
  drive: { pos: Vector3; yaw: number; pitch: number } | null = null;
  private blend: {
    t: number;
    seconds: number;
    from: Vector3;
    turn: Quaternion;
    anchor: Vector3 | null;
  } | null = null;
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

  blendFrom(anchor: Vector3 | null, seconds = 0.5): void {
    if (this.reducedMotion) {
      this.blend = null;
      return;
    }
    const from = this.camera.position.clone();
    if (anchor) from.sub(anchor);
    this.blend = { t: 0, seconds, from, turn: this.camera.quaternion.clone(), anchor };
  }

  setAspect(aspect: number): void {
    this.aspect = Math.max(0.2, aspect);
    this.camera.aspect = this.aspect;
    this.camera.updateProjectionMatrix();
  }

  snap(): void {
    this.fov = this.fovGoal;
    this.arm = ARM_LENGTH;
    this.blend = null;
  }

  update(dt: number): boolean {
    this.aim(dt);
    const b = this.blend;
    if (b) {
      b.t += dt / b.seconds;
      if (b.t >= 1) this.blend = null;
      else {
        const k = b.t * b.t * (3 - 2 * b.t);
        _probe.copy(b.from);
        if (b.anchor) _probe.add(b.anchor);
        this.camera.position.lerpVectors(_probe, _goal.copy(this.camera.position), k);
        this.camera.quaternion.slerpQuaternions(b.turn, _turn.copy(this.camera.quaternion), k);
      }
    }
    return true;
  }

  private aim(dt: number): void {
    const cam = this.camera;
    this.fov = this.reducedMotion
      ? this.fovGoal
      : easeToward(this.fov, this.fovGoal, 6, Math.min(dt, 0.1));
    if (Math.abs(cam.fov - this.fov) > 0.001) {
      cam.fov = this.fov;
      cam.updateProjectionMatrix();
    }
    if (this.drive) {
      cam.rotation.set(this.drive.pitch, this.drive.yaw + Math.PI, 0, 'YXZ');
      cam.position.copy(this.drive.pos);
      return;
    }
    // The camera looks down its own -z: facing +z at yaw 0 is a half turn
    cam.rotation.set(this.pitch, this.yaw + Math.PI, 0, 'YXZ');
    if (this.mode === 'first') {
      cam.position.copy(this.eye);
      return;
    }
    // Third person: back along the view direction from the shoulder.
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
  }
}
