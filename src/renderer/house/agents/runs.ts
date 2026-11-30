import { degToYaw } from '@shared/home/geometry';
import type { ActivityKind } from '@shared/home/activities';
import { base, type Clip } from '../../office/character/clips';
import type { Pose } from '../../office/character/pose';
import { HOUSE_SCALE } from './HouseActor';
import { BALL_RADIUS } from './poolSim';
import { ConsoleRun, ReadingRun } from './runsSeated';
import { ArcadeRun, BasketballRun, GardenRun, PingPongRun } from './runsStanding';
import { PoolRun } from './runsPool';
import { ItemFrame, PI, setPos, slotPlace, type Run, type RunEnv, type RunKind } from './runBase';

export { ItemFrame, slotPlace, BALL_RADIUS, HOUSE_SCALE, degToYaw };
export type { Run, RunEnv, RunKind };

class SwimRun implements Run {
  readonly kind = 'swim';
  private t = 0;
  private readonly center: { x: number; z: number };
  private angle: number;
  /** Out beyond the ring of the float (0.6 m), so the swimmer and the float both show */
  private readonly radius = 1.25;
  private entry: { x: number; z: number } | null;
  private enter = 0;
  private paddling = false;

  constructor(private readonly env: RunEnv) {
    const start = env.actor.pos;
    this.entry = { x: start.x, z: start.z };
    this.center = { x: env.slot.x, z: env.slot.z };
    this.angle = env.rand() * PI * 2;
    env.actor.setStance('stand');
    env.actor.playCustom((pose, t, p) => this.pose(pose, t, p), 0.3, 'clip:Walk');
    // floating on the back at the surface: the face and chest above the water, the back just under
    // it
    env.actor.setBodyPitch(env.actor.isAnimal ? 0 : -PI / 2);
    env.actor.player.params.seated = false;
  }

  private pose(pose: Pose, t: number, p: Parameters<Clip>[2]): void {
    base(pose, p);
    // A relaxed back float: head resting, arms sculling out to the sides, legs a gentle flutter;
    // paddling is wider.
    const stroke = this.paddling ? 1.6 : 0.8;
    const sc = Math.sin(t * 2.0 * stroke);
    pose.rot('head', 0.15, Math.sin(t * 0.5) * 0.15);
    pose.arm('left', { down: 0.75 + sc * 0.25, fwd: 0.15, yaw: 0.35 + sc * 0.2, elbow: 0.25 });
    pose.arm('right', { down: 0.75 - sc * 0.25, fwd: 0.15, yaw: -0.35 - sc * 0.2, elbow: 0.25 });
    pose.leg('left', { flex: 0.05 + Math.sin(t * 4 * stroke) * 0.18, knee: 0.1 });
    pose.leg('right', { flex: 0.05 - Math.sin(t * 4 * stroke) * 0.18, knee: 0.1 });
  }

  update(dt: number): void {
    this.t += dt;
    this.angle += dt * (this.paddling ? 0.55 : 0.3);
    if (this.t % 20 < dt) this.paddling = !this.paddling;
    this.enter = Math.min(1, this.enter + dt / 1.3);
    const k = this.enter * this.enter * (3 - 2 * this.enter);
    let tx = this.center.x + Math.cos(this.angle) * this.radius;
    let tz = this.center.z + Math.sin(this.angle) * this.radius;
    const basin = this.env.basin;
    if (basin) {
      tx = Math.min(basin.maxX - 0.7, Math.max(basin.minX + 0.7, tx));
      tz = Math.min(basin.maxZ - 0.7, Math.max(basin.minZ + 0.7, tz));
    }
    const e = this.entry ?? { x: tx, z: tz };
    const x = e.x + (tx - e.x) * k;
    const z = e.z + (tz - e.z) * k;
    // Swim head first: the supine body's head points to -z of the actor, so it faces back along the
    // path
    const y = this.env.waterY ?? 0;
    const up = (1 - k) * 0.6;
    const bob = Math.sin(this.t * 1.4) * 0.015;
    if (this.env.actor.isAnimal) {
      // Faces where it swims; the legs paddle as it moves.
      const heading = Math.atan2(-Math.sin(this.angle), Math.cos(this.angle));
      const was = this.env.actor.pos;
      const moved = Math.hypot(x - was.x, z - was.z);
      this.env.actor.walked(Math.min(moved, 0.2), false);
      this.env.actor.place(x, y, z, k < 1 ? Math.atan2(tx - e.x, tz - e.z) : heading);
      this.env.actor.setBodyOffset(-0.3 + bob + up, 0);
    } else {
      const heading = Math.atan2(-Math.sin(this.angle), Math.cos(this.angle)) + PI;
      this.env.actor.place(x, y, z, k < 1 ? Math.atan2(tx - e.x, tz - e.z) + PI : heading);
      this.env.actor.setBodyOffset(-0.04 + bob + up, 0);
    }
    this.env.ripple?.(x, z, 0.35 + k * 0.4);
  }

  stop(): void {
    this.env.actor.setBodyPitch(0);
    this.env.actor.setBodyOffset(0, 0);
  }
}

class LieRun implements Run {
  constructor(
    private readonly env: RunEnv,
    readonly kind: 'sunbathe' | 'sleep',
    surface: number,
    headToBack = true,
  ) {
    // A person lies with the head toward the backrest (the -z end of the lounger)
    const yaw = env.slot.yaw + (headToBack !== env.actor.isAnimal ? 0 : PI);
    env.actor.place(env.slot.x, env.frame.plan.y, env.slot.z, yaw);
    env.actor.setStance(env.actor.isAnimal ? 'sit' : 'lie', surface);
    env.actor.setEyesClosed(kind === 'sleep');
    env.actor.playCustom(
      (pose, t, p) => this.pose(pose, t, p),
      0.3,
      env.actor.lieRef(kind === 'sleep'),
    );
  }

  private pose(pose: Pose, t: number, p: Parameters<Clip>[2]): void {
    base(pose, p);
    const breathe = Math.sin(t * 1.6);
    pose.rot('chest', breathe * 0.02);
    pose.rot('head', 0, 0.2, 0);
    if (this.kind === 'sunbathe') {
      // One arm behind the head, the other on the belly, a foot swaying
      pose.arm('left', { down: -0.9, fwd: 0.2, yaw: 0.6, elbow: 1.9, pronate: 0.2 });
      pose.arm('right', { down: 0.9, fwd: 0.6, yaw: 0.3, elbow: 1.3 });
      pose.leg('left', { flex: Math.sin(t * 0.9) * 0.08, knee: 0.05, out: 0.1 });
      pose.leg('right', { flex: 0.02, knee: 0.0, out: 0.1 });
    } else {
      pose.arm('left', { down: 1.25, fwd: 0.35, yaw: -0.1, elbow: 0.45 });
      pose.arm('right', { down: 1.0, fwd: 0.6, yaw: 0.3, elbow: 1.1 });
    }
  }

  update(): void {
    this.env.actor.setEyesClosed(this.kind === 'sleep');
  }

  stop(): void {
    this.env.actor.setEyesClosed(false);
    this.env.actor.setBodyPitch(0);
  }
}

class WatchRun implements Run {
  readonly kind: RunKind;
  constructor(env: RunEnv, kind: RunKind) {
    this.kind = kind;
    setPos(env, env.slot.x, env.slot.z, env.slot.yaw);
    env.actor.setStance('stand');
    env.actor.playRef('idle');
  }
  update(): void {}
  stop(): void {}
}

// Start the run an agent does at a station.
export function startActivity(kind: ActivityKind, env: RunEnv): Run {
  switch (kind) {
    case 'pool':
      return new PoolRun(env);
    case 'pingpong':
      return new PingPongRun(env);
    case 'arcade':
      return new ArcadeRun(env);
    case 'console':
      return new ConsoleRun(env);
    case 'reading':
      return new ReadingRun(env);
    case 'garden':
      return new GardenRun(env);
    case 'basketball':
      return new BasketballRun(env);
    case 'swim':
      return new SwimRun(env);
    case 'sunbathe':
      return new LieRun(env, 'sunbathe', 0.5);
    default:
      return new WatchRun(env, kind);
  }
}

// Lie on a bed (or a sofa): sleep.
export function startSleep(env: RunEnv, surfaceHeight: number): Run {
  return new LieRun(env, 'sleep', surfaceHeight);
}

export function startWatch(kind: RunKind, env: RunEnv): Run {
  return new WatchRun(env, kind);
}
