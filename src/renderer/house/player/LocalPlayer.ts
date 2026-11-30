// The user walking in the house (Crew House C6)
// the local `PlayerController`

import { Vector3 } from 'three';
import { CROUCH_HEIGHT, HEIGHT, type CollisionWorld } from './CollisionWorld';
import { levelOfY, type LadderSpec } from './collisionPlan';
import { CLIMB_SPEED, climbStep, findMount, ladderFacing } from './ladder';
import {
  AIR_CONTROL,
  CROUCH_EYE,
  EYE_HEIGHT,
  JUMP_SPEED,
  WALK_SPEED,
  applyLook,
  approachVelocity,
  easeToward,
  headBob,
  jumpNow,
  targetSpeed,
  wishDirection,
  wrapAngle,
  type MoveKeys,
} from './playerMath';
import type { PlayerController, PlayerPose, PlayerSnapshot } from './PlayerController';
import { isSeated, standUpCandidates } from './seat';

export type Locomotion = 'walk' | 'glide' | 'sit' | 'lie' | 'station' | 'cab' | 'climb' | 'drive';

export interface CabClamp {
  // the cab's centre (world x, z) and the shaft's rotation.y; half extents along the shaft's own x
  // and z
  x: number;
  z: number;
  yaw: number;
  halfX: number;
  halfZ: number;
  /** The cab floor now (it moves) */
  floorY: () => number;
  faceYaw: number;
}

// Radians per second the body turns toward where it walks.
const BODY_TURN = 12;
const SIT_EYE = 0.64;
const LIE_EYE = 0.32;
const GLIDE_SECONDS = 0.45;

const _v = new Vector3();

export class LocalPlayer implements PlayerController {
  readonly id = '__owner__';
  readonly isLocal = true;
  readonly feet = new Vector3();
  yaw = 0;
  pitch = 0;
  bodyYaw = 0;
  mode: Locomotion = 'walk';
  keys: MoveKeys = { forward: false, back: false, left: false, right: false };
  sprint = false;
  crouch = false;
  // Ground speed this frame (m/s) and the distance walked (for the gait).
  speed = 0;
  moved = 0;
  /** True while a key is held that moves the player */
  get moving(): boolean {
    return this.keys.forward || this.keys.back || this.keys.left || this.keys.right;
  }
  sensitivity = 1;
  invertY = false;
  headBob = true;
  reducedMotion = false;
  // the height of the seat or the mattress above the floor, for the avatar's pose and the eye.
  surface = 0;
  private standAt: { x: number; z: number } | null = null;
  private seatFacing = 0;
  private vel = { x: 0, z: 0 };
  private readonly vy = { v: 0 };
  private bob = { phase: 0 };
  private eyeHeight = EYE_HEIGHT;
  private glide: {
    from: Vector3;
    to: Vector3;
    t: number;
    next: Locomotion;
    yawFrom: number;
    yawTo: number;
    look: { from: number; to: number } | null;
  } | null = null;
  private cab: CabClamp | null = null;
  private poseOverride: PlayerPose | null = null;
  private detail: string | number | undefined;
  private grounded = true;
  /** Crouched now (held, or kept down by an overhang) */
  private crouched = false;
  private crouchBlend = 0;
  private readonly jumpClock = { sinceGround: 0, buffered: 0 };
  private jumpPressed = false;
  private ladder: LadderSpec | null = null;
  private ladderRest = 0;
  private fromTop = false;

  constructor(private world: CollisionWorld) {}

  jump(): void {
    this.jumpPressed = true;
  }

  get isCrouched(): boolean {
    return this.crouched;
  }

  /** The ladder being climbed, or null */
  get climbing(): LadderSpec | null {
    return this.mode === 'climb' ? this.ladder : null;
  }

  // sprinting now (Shift on the ground, moving, not crouched).
  get sprinting(): boolean {
    return this.mode === 'walk' && this.sprint && !this.crouched && this.speed > WALK_SPEED * 1.2;
  }

  private bodyHeight(): number {
    return HEIGHT - (HEIGHT - CROUCH_HEIGHT) * this.crouchBlend;
  }

  setWorld(world: CollisionWorld): void {
    this.world = world;
  }

  get level(): number {
    return levelOfY(this.feet.y);
  }

  teleport(x: number, y: number, z: number, yaw: number, pitch = 0): void {
    this.feet.set(x, y, z);
    this.yaw = yaw;
    this.bodyYaw = yaw;
    this.pitch = pitch;
    this.vel = { x: 0, z: 0 };
    this.vy.v = 0;
    this.mode = 'walk';
    this.glide = null;
    this.cab = null;
    this.ladder = null;
    this.crouched = false;
    this.crouchBlend = 0;
    this.jumpPressed = false;
    this.surface = 0;
    this.eyeHeight = EYE_HEIGHT;
    this.grounded = this.world.settle(this.feet, 1 / 60, this.vy);
  }

  addLook(dx: number, dy: number): void {
    const l = applyLook(
      { yaw: this.yaw, pitch: this.pitch },
      dx,
      dy,
      this.sensitivity,
      this.invertY,
    );
    this.yaw = l.yaw;
    this.pitch = l.pitch;
  }

  /** Go and sit (or lie) at a spot: a short glide, then the player stays put until they stand up */
  settleAt(
    x: number,
    floorY: number,
    z: number,
    facing: number,
    kind: 'sit' | 'lie' | 'stand',
    surface: number,
    detail?: string | number,
  ): void {
    this.standAt = { x: this.feet.x, z: this.feet.z };
    this.surface = surface;
    this.seatFacing = facing;
    this.detail = detail;
    this.startGlide(new Vector3(x, floorY, z), facing, kind === 'stand' ? 'station' : kind);
  }

  standUp(): void {
    if (!isSeated(this.mode)) return;
    const tries = standUpCandidates(this.mode, this.feet, this.seatFacing, this.standAt);
    let spot: { x: number; z: number } | null = null;
    for (let i = 0; i < tries.length && !spot; i++) {
      const t = tries[i] as { x: number; z: number };
      spot = this.world.nearestFree(t.x, t.z, this.feet.y, i === tries.length - 1 ? 1.4 : 0.5);
    }
    this.surface = 0;
    this.detail = undefined;
    this.startGlide(
      new Vector3(spot?.x ?? this.feet.x, this.feet.y, spot?.z ?? this.feet.z),
      this.yaw,
      'walk',
    );
  }

  private startGlide(to: Vector3, yawTo: number, next: Locomotion): void {
    this.vel = { x: 0, z: 0 };
    const sitting = next !== 'walk';
    if (this.reducedMotion) {
      this.feet.copy(to);
      if (sitting) this.yaw = yawTo;
      this.finishGlide(next);
      return;
    }
    this.mode = 'glide';
    this.glide = {
      from: this.feet.clone(),
      to,
      t: 0,
      next,
      yawFrom: this.bodyYaw,
      yawTo,
      look: sitting ? { from: this.yaw, to: yawTo } : null,
    };
  }

  private finishGlide(next: Locomotion): void {
    this.glide = null;
    this.mode = next;
    if (next === 'walk') {
      this.vy.v = 0;
      this.grounded = this.world.settle(this.feet, 1 / 60, this.vy);
    } else {
      this.bodyYaw = this.seatFacing;
    }
  }

  enterCab(cab: CabClamp): void {
    this.cab = cab;
    this.mode = 'cab';
  }

  // In a car's driver's seat, wherever the car is this frame (`teleport` gets the player out).
  driveAt(x: number, y: number, z: number, yaw: number, surface: number): void {
    if (this.mode !== 'drive') {
      this.glide = null;
      this.cab = null;
      this.ladder = null;
      this.vel = { x: 0, z: 0 };
      this.vy.v = 0;
      this.crouched = false;
      this.crouchBlend = 0;
      this.jumpPressed = false;
      this.mode = 'drive';
    }
    this.feet.set(x, y, z);
    this.bodyYaw = yaw;
    this.surface = surface;
    this.eyeHeight = surface + SIT_EYE;
  }

  leaveCab(): void {
    this.cab = null;
    if (this.mode === 'cab') {
      this.mode = 'walk';
      this.vy.v = 0;
      this.grounded = true;
    }
  }

  /** The pose for the snapshot (an emote overrides it for a while) */
  setPoseOverride(pose: PlayerPose | null, detail?: string | number): void {
    this.poseOverride = pose;
    if (pose) this.detail = detail;
  }

  update(dt: number): void {
    this.moved = 0;
    this.speed = 0;
    switch (this.mode) {
      case 'walk':
        this.walk(dt);
        break;
      case 'climb':
        this.climb(dt);
        break;
      case 'cab':
        this.rideStep(dt);
        break;
      case 'glide':
        this.glideStep(dt);
        break;
      case 'sit':
      case 'lie':
      case 'station':
        // a movement key gets them up (the player calls standUp from the input)
        this.bob.phase *= 0.9;
        break;
    }
    // The eye height eases (sitting down lowers the view, standing raises it).
    const target =
      this.mode === 'sit' || this.mode === 'drive'
        ? this.surface + SIT_EYE
        : this.mode === 'lie'
          ? this.surface + LIE_EYE
          : this.mode === 'station'
            ? EYE_HEIGHT - 0.1
            : EYE_HEIGHT - (EYE_HEIGHT - CROUCH_EYE) * this.crouchBlend;
    this.eyeHeight = this.reducedMotion
      ? target
      : easeToward(this.eyeHeight, target, 9, Math.min(dt, 0.1));
  }

  private walk(dt: number): void {
    const feet = this.feet;
    // Crouch: down at once when asked, up only with room over the head (an overhang keeps the
    // player down).
    if (this.crouch) this.crouched = true;
    else if (this.crouched && this.world.canStand(feet.x, feet.y, feet.z)) this.crouched = false;
    this.crouchBlend = this.reducedMotion
      ? this.crouched
        ? 1
        : 0
      : Math.min(1, Math.max(0, this.crouchBlend + (this.crouched ? 1 : -1) * dt * 7));
    const wish = wishDirection(this.keys, this.yaw);
    // Walking into a ladder takes hold of it
    this.ladderRest = Math.max(0, this.ladderRest - dt);
    const mount = this.ladderRest > 0 ? null : findMount(this.world.ladders, feet, wish);
    if (mount) {
      this.startClimb(mount.ladder, mount.y, mount.from);
      return;
    }
    const speed = targetSpeed(this.sprint, this.crouched);
    this.vel = approachVelocity(
      this.vel,
      { x: wish.x * speed, z: wish.z * speed },
      dt,
      this.grounded ? 1 : AIR_CONTROL,
    );
    // Space: off the ground (not with a ceiling over a crouched head)
    const canJump = !this.crouched || this.world.canStand(feet.x, feet.y, feet.z);
    if (jumpNow(this.jumpClock, this.grounded, this.jumpPressed, dt, canJump)) {
      this.vy.v = JUMP_SPEED;
      this.grounded = false;
      this.crouched = false;
    }
    this.jumpPressed = false;
    const x0 = feet.x;
    const z0 = feet.z;
    // the world cuts the move into short sub-steps (a long frame at a sprint never crosses a thin
    // rail).
    const r = this.world.move(feet, this.vel.x * dt, this.vel.z * dt, dt, this.vy, {
      height: this.bodyHeight(),
      grounded: this.grounded,
    });
    this.grounded = r.grounded;
    this.moved = Math.hypot(feet.x - x0, feet.z - z0);
    this.speed = dt > 0 ? this.moved / dt : 0;
    // A wall the player is pressing into takes the speed out of that direction
    if (r.blocked && dt > 0) {
      this.vel.x = (feet.x - x0) / dt;
      this.vel.z = (feet.z - z0) / dt;
    }
    this.turnBody(dt);
  }

  private startClimb(l: LadderSpec, y: number, from: 'bottom' | 'top'): void {
    this.ladder = l;
    this.vel = { x: 0, z: 0 };
    this.vy.v = 0;
    this.crouched = false;
    this.seatFacing = l.yaw;
    this.fromTop = from === 'top';
    if (from === 'top' && !this.reducedMotion) {
      // from the platform: a short glide over the edge onto the top of the ladder, turning to face
      // it
      this.startGlide(new Vector3(l.x, y, l.z), l.yaw, 'climb');
      return;
    }
    this.feet.y = y;
    this.mode = 'climb';
    this.bodyYaw = l.yaw;
  }

  private climb(dt: number): void {
    const l = this.ladder;
    if (!l) {
      this.mode = 'walk';
      return;
    }
    const f = ladderFacing(l);
    // Space lets go: a small hop back off the ladder; a side step (A or D alone) lets go too
    const sideOnly = (this.keys.left || this.keys.right) && !this.keys.forward && !this.keys.back;
    if (this.jumpPressed || sideOnly) {
      this.jumpPressed = false;
      this.letGo(sideOnly ? 0 : 2.4, sideOnly ? 1.2 : 1.6);
      return;
    }
    const dir = (this.keys.forward ? 1 : 0) - (this.keys.back ? 1 : 0);
    const y0 = this.feet.y;
    const r = climbStep(l, y0, dir, dt, this.sprint ? CLIMB_SPEED * 1.4 : CLIMB_SPEED);
    // the feet ease onto the climbing line (a walker grabs it from up to half a metre away)
    const k = this.reducedMotion ? 1 : Math.min(1, dt * 12);
    this.feet.x += (l.x - this.feet.x) * k;
    this.feet.z += (l.z - this.feet.z) * k;
    this.feet.y = r.y;
    this.bodyYaw = l.yaw;
    this.moved = Math.abs(r.y - y0);
    this.speed = 0;
    if (!this.keys.forward || r.y < l.topY - 0.3) this.fromTop = false;
    if (r.off === 'top' && l.exit && !this.fromTop) {
      this.ladder = null;
      this.startGlide(new Vector3(l.exit.x, l.exit.y, l.exit.z), this.yaw, 'walk');
    } else if (r.off === 'bottom') {
      this.ladder = null;
      this.ladderRest = 0.4;
      this.mode = 'walk';
      this.vy.v = 0;
      // a step back from the rungs, so the next W does not grab the ladder again at once
      this.feet.x -= f.x * 0.05;
      this.feet.z -= f.z * 0.05;
      this.grounded = this.world.settle(this.feet, dt, this.vy);
    }
  }

  // off the ladder into the air: `up` m/s of hop, `back` m/s away from the rungs.
  private letGo(up: number, back: number): void {
    const l = this.ladder;
    this.ladder = null;
    this.ladderRest = 0.5;
    this.mode = 'walk';
    this.grounded = false;
    this.jumpClock.sinceGround = 1;
    if (!l) return;
    const f = ladderFacing(l);
    this.vel = { x: -f.x * back, z: -f.z * back };
    this.vy.v = up;
  }

  private turnBody(dt: number): void {
    const v = Math.hypot(this.vel.x, this.vel.z);
    if (v > 0.3) {
      const heading = Math.atan2(this.vel.x, this.vel.z);
      const d = wrapAngle(heading - this.bodyYaw);
      const step = BODY_TURN * dt;
      this.bodyYaw = wrapAngle(this.bodyYaw + Math.max(-step, Math.min(step, d)));
    }
  }

  private glideStep(dt: number): void {
    const g = this.glide;
    if (!g) {
      this.mode = 'walk';
      return;
    }
    g.t = Math.min(1, g.t + dt / GLIDE_SECONDS);
    const k = g.t * g.t * (3 - 2 * g.t);
    _v.lerpVectors(g.from, g.to, k);
    this.feet.copy(_v);
    this.bodyYaw = wrapAngle(g.yawFrom + wrapAngle(g.yawTo - g.yawFrom) * k);
    if (g.look) this.yaw = wrapAngle(g.look.from + wrapAngle(g.look.to - g.look.from) * k);
    if (g.t >= 1) this.finishGlide(g.next);
  }

  private rideStep(dt: number): void {
    const cab = this.cab;
    if (!cab) {
      this.mode = 'walk';
      return;
    }
    // The view turns to the doors, so the doors closing and opening are what the rider sees.
    const turn = wrapAngle(cab.faceYaw - this.yaw);
    this.yaw = this.reducedMotion
      ? cab.faceYaw
      : wrapAngle(this.yaw + turn * (1 - Math.exp(-3.5 * dt)));
    this.pitch += (0 - this.pitch) * (1 - Math.exp(-3 * dt));
    const wish = wishDirection(this.keys, this.yaw);
    this.vel = approachVelocity(
      this.vel,
      { x: wish.x * WALK_SPEED * 0.6, z: wish.z * WALK_SPEED * 0.6 },
      dt,
    );
    let x = this.feet.x + this.vel.x * dt;
    let z = this.feet.z + this.vel.z * dt;
    const c = Math.cos(cab.yaw);
    const s = Math.sin(cab.yaw);
    const lx = (x - cab.x) * c - (z - cab.z) * s;
    const lz = (x - cab.x) * s + (z - cab.z) * c;
    const cx = Math.max(-cab.halfX, Math.min(cab.halfX, lx));
    const czMax = cab.halfZ;
    const cz = Math.max(-cab.halfZ, Math.min(czMax, lz));
    x = cab.x + cx * c + cz * s;
    z = cab.z - cx * s + cz * c;
    this.moved = Math.hypot(x - this.feet.x, z - this.feet.z);
    this.speed = dt > 0 ? this.moved / dt : 0;
    this.feet.set(x, cab.floorY(), z);
  }

  eye(out: Vector3): Vector3 {
    const bob = headBob(
      this.bob,
      this.moved,
      this.speed,
      this.headBob && !this.reducedMotion && this.mode === 'walk' && this.grounded,
    );
    const side = { x: -Math.cos(this.yaw), z: Math.sin(this.yaw) };
    return out.set(
      this.feet.x + side.x * bob.x,
      this.feet.y + this.eyeHeight + bob.y,
      this.feet.z + side.z * bob.x,
    );
  }

  get isGrounded(): boolean {
    return this.grounded;
  }

  snapshot(): PlayerSnapshot {
    let pose: PlayerPose = 'stand';
    if (this.poseOverride) pose = this.poseOverride;
    else if (this.mode === 'sit' || this.mode === 'drive') pose = 'sit';
    else if (this.mode === 'lie') pose = 'lie';
    else if (this.speed > WALK_SPEED * 1.3) pose = 'jog';
    else if (this.speed > 0.3) pose = 'walk';
    return {
      id: this.id,
      x: this.feet.x,
      y: this.feet.y,
      z: this.feet.z,
      yaw: this.bodyYaw,
      level: this.level,
      pose,
      detail: pose === 'sit' || pose === 'lie' ? this.surface : this.detail,
      t: performance.now(),
    };
  }

  dispose(): void {
    this.glide = null;
    this.cab = null;
  }
}
