import type { Vec2 } from '@shared/home/geometry';
import type { Trip, TripLeg } from '@shared/nav/multiFloor';
import { FLOOR_HEIGHT } from '@shared/house/moduleTable';

export const WALK_SPEED = 1.35;
export const RUN_SPEED = 2.7;
export const STAIR_SPEED = 1.0;
export const TURN_RATE = 11;

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface LiftTripHandle {
  boarded: boolean;
  exited: boolean;
  phase: string;
}

/** What the walker needs of an elevator */
export interface LiftPort {
  request(from: number, to: number): LiftTripHandle;
  cancel(trip: LiftTripHandle): void;
  doorAt: Vec2;
  standAt: Vec2;
  cabY(): number;
  /** the cab is stopped at this level with its door open */
  cabReady(level: number): boolean;
}

export interface TripEnv {
  levelY(level: number): number;
  stairPath(connectorId: string): Vec3[] | null;
  lift(connectorId: string): LiftPort | null;
}

export type WalkKind = 'walk' | 'run' | 'stairs' | 'wait' | 'ride';

export interface WalkerPose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  level: number;
  kind: WalkKind;
  moved: number;
  gait: boolean;
}

export function angleDiff(a: number, b: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export function turnToward(current: number, target: number, maxStep: number): number {
  const d = angleDiff(current, target);
  return Math.abs(d) <= maxStep ? target : current + Math.sign(d) * maxStep;
}

/** A polyline with its cumulative lengths, sampled by distance */
class Track {
  readonly cumulative: number[] = [0];
  constructor(readonly points: readonly Vec3[]) {
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1] as Vec3;
      const b = points[i] as Vec3;
      this.cumulative.push(
        (this.cumulative[i - 1] as number) + Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z),
      );
    }
  }

  get length(): number {
    return this.cumulative[this.cumulative.length - 1] ?? 0;
  }

  at(distance: number): Vec3 & { dx: number; dz: number } {
    const d = Math.max(0, Math.min(this.length, distance));
    let i = 1;
    while (i < this.points.length - 1 && (this.cumulative[i] as number) < d) i++;
    const a = this.points[Math.max(0, i - 1)] as Vec3;
    const b = this.points[Math.min(this.points.length - 1, i)] as Vec3;
    const seg = (this.cumulative[i] as number) - (this.cumulative[i - 1] as number);
    const k = seg > 1e-9 ? (d - (this.cumulative[i - 1] as number)) / seg : 0;
    return {
      x: a.x + (b.x - a.x) * k,
      y: a.y + (b.y - a.y) * k,
      z: a.z + (b.z - a.z) * k,
      dx: b.x - a.x,
      dz: b.z - a.z,
    };
  }
}

type MoveLeg = Exclude<TripLeg, { kind: 'walk' }>;

type Stage =
  | {
      kind: 'track';
      track: Track;
      level: number;
      toLevel: number;
      speed: number;
      mode: WalkKind;
      flip: boolean;
    }
  | { kind: 'liftWait'; leg: MoveLeg; port: LiftPort; handle: LiftTripHandle }
  | { kind: 'liftIn'; leg: MoveLeg; port: LiftPort; handle: LiftTripHandle; track: Track }
  | { kind: 'ride'; leg: MoveLeg; port: LiftPort; handle: LiftTripHandle }
  | {
      kind: 'liftOut';
      leg: MoveLeg;
      port: LiftPort;
      handle: LiftTripHandle;
      track: Track;
      level: number;
    };

export class Walker {
  private readonly legs: TripLeg[];
  private index = 0;
  private stage: Stage | null = null;
  private travelled = 0;
  private pos: Vec3;
  private yaw: number;
  private level: number;
  private finished = false;

  constructor(
    trip: Trip,
    private readonly env: TripEnv,
    start: { x: number; z: number; y: number; level: number; yaw: number },
    private readonly urgent = false,
  ) {
    this.legs = trip.legs;
    this.pos = { x: start.x, y: start.y, z: start.z };
    this.yaw = start.yaw;
    this.level = start.level;
    this.beginLeg();
  }

  get done(): boolean {
    return this.finished;
  }

  get position(): Vec3 {
    return this.pos;
  }

  /** Stop where the walker is (work interrupted the trip with a new one) */
  cancel(): void {
    const s = this.stage;
    if (
      s &&
      (s.kind === 'liftWait' || s.kind === 'liftIn' || s.kind === 'ride' || s.kind === 'liftOut')
    ) {
      s.port.cancel(s.handle);
    }
    this.stage = null;
    this.finished = true;
  }

  private speed(): number {
    return this.urgent ? RUN_SPEED : WALK_SPEED;
  }

  private beginLeg(): void {
    const leg = this.legs[this.index];
    if (!leg) {
      this.finished = true;
      this.stage = null;
      return;
    }
    const y = this.env.levelY(this.level);
    if (leg.kind === 'walk') {
      const pts: Vec3[] = [{ x: this.pos.x, y: this.pos.y, z: this.pos.z }];
      for (const p of leg.path) pts.push({ x: p.x, y, z: p.z });
      this.stage = {
        kind: 'track',
        track: new Track(pts),
        level: leg.level,
        toLevel: leg.level,
        speed: this.speed(),
        mode: this.urgent ? 'run' : 'walk',
        flip: false,
      };
      this.level = leg.level;
    } else if (leg.kind === 'stairs') {
      const path = this.env.stairPath(leg.connectorId);
      if (!path || path.length < 2) {
        // no path data: step across (the floor changes under the walker)
        this.level = leg.toLevel;
        this.index++;
        this.pos = { ...this.pos, y: this.env.levelY(this.level) };
        this.beginLeg();
        return;
      }
      const down = leg.toLevel < leg.fromLevel;
      const pts = down ? [...path].reverse() : path;
      this.stage = {
        kind: 'track',
        track: new Track([{ x: this.pos.x, y: this.pos.y, z: this.pos.z }, ...pts]),
        level: leg.fromLevel,
        toLevel: leg.toLevel,
        speed: STAIR_SPEED * (this.urgent ? 1.5 : 1),
        mode: 'stairs',
        flip: true,
      };
    } else {
      const port = this.env.lift(leg.connectorId);
      if (!port) {
        this.level = leg.toLevel;
        this.index++;
        this.pos = { ...this.pos, y: this.env.levelY(this.level) };
        this.beginLeg();
        return;
      }
      const handle = port.request(leg.fromLevel, leg.toLevel);
      this.stage = { kind: 'liftWait', leg, port, handle };
    }
    this.travelled = 0;
  }

  private nextLeg(): void {
    this.index++;
    this.beginLeg();
  }

  update(dt: number): WalkerPose {
    let moved = 0;
    let kind: WalkKind;
    let gait = false;
    const s = this.stage;
    if (!s) {
      return this.snapshot(0, 'wait', false);
    }
    if (s.kind === 'track') {
      this.travelled += s.speed * dt;
      const t = s.track;
      const p = t.at(this.travelled);
      moved = Math.hypot(p.x - this.pos.x, p.z - this.pos.z);
      if (moved > 1e-4 || Math.abs(p.dx) + Math.abs(p.dz) > 1e-6)
        this.faceToward(p.dx, p.dz, dt, moved);
      this.pos = { x: p.x, y: p.y, z: p.z };
      if (s.flip && this.travelled >= t.length / 2) this.level = s.toLevel;
      kind = s.mode;
      gait = true;
      if (this.travelled >= t.length) {
        this.level = s.toLevel;
        this.nextLeg();
      }
    } else if (s.kind === 'liftWait') {
      // Stand at the door (a short walk to the apron first), until the cab opens here.
      const target = s.port.doorAt;
      const d = Math.hypot(target.x - this.pos.x, target.z - this.pos.z);
      if (d > 0.08) {
        const step = Math.min(d, this.speed() * dt);
        this.faceToward(target.x - this.pos.x, target.z - this.pos.z, dt, step);
        this.pos = {
          ...this.pos,
          x: this.pos.x + ((target.x - this.pos.x) / d) * step,
          z: this.pos.z + ((target.z - this.pos.z) / d) * step,
        };
        moved = step;
        kind = 'walk';
        gait = true;
      } else {
        kind = 'wait';
        if (s.port.cabReady(s.leg.fromLevel)) {
          const y = this.env.levelY(s.leg.fromLevel);
          this.stage = {
            kind: 'liftIn',
            leg: s.leg,
            port: s.port,
            handle: s.handle,
            track: new Track([
              { x: this.pos.x, y, z: this.pos.z },
              { x: s.port.standAt.x, y, z: s.port.standAt.z },
            ]),
          };
          this.travelled = 0;
        }
      }
    } else if (s.kind === 'liftIn') {
      this.travelled += WALK_SPEED * dt;
      const p = s.track.at(this.travelled);
      moved = Math.hypot(p.x - this.pos.x, p.z - this.pos.z);
      this.faceToward(p.dx, p.dz, dt, moved);
      this.pos = { x: p.x, y: p.y, z: p.z };
      kind = 'walk';
      gait = true;
      if (this.travelled >= s.track.length) {
        s.handle.boarded = true;
        // turn to face the door while the cab rides.
        this.stage = { kind: 'ride', leg: s.leg, port: s.port, handle: s.handle };
      }
    } else if (s.kind === 'ride') {
      kind = 'ride';
      this.yaw = turnToward(
        this.yaw,
        Math.atan2(s.port.doorAt.x - s.port.standAt.x, s.port.doorAt.z - s.port.standAt.z),
        TURN_RATE * dt,
      );
      this.pos = { x: s.port.standAt.x, y: s.port.cabY(), z: s.port.standAt.z };
      this.level =
        Math.abs(s.port.cabY() - this.env.levelY(s.leg.toLevel)) < FLOOR_HEIGHT / 2
          ? s.leg.toLevel
          : s.leg.fromLevel;
      if (s.handle.phase === 'exiting' && s.port.cabReady(s.leg.toLevel)) {
        const y = this.env.levelY(s.leg.toLevel);
        this.level = s.leg.toLevel;
        this.stage = {
          kind: 'liftOut',
          leg: s.leg,
          port: s.port,
          handle: s.handle,
          level: s.leg.toLevel,
          track: new Track([
            { x: s.port.standAt.x, y, z: s.port.standAt.z },
            { x: s.port.doorAt.x, y, z: s.port.doorAt.z },
          ]),
        };
        this.travelled = 0;
      }
    } else {
      this.travelled += WALK_SPEED * dt;
      const p = s.track.at(this.travelled);
      moved = Math.hypot(p.x - this.pos.x, p.z - this.pos.z);
      this.faceToward(p.dx, p.dz, dt, moved);
      this.pos = { x: p.x, y: p.y, z: p.z };
      kind = 'walk';
      gait = true;
      if (this.travelled >= s.track.length) {
        s.handle.exited = true;
        this.nextLeg();
      }
    }
    return this.snapshot(moved, kind, gait);
  }

  private faceToward(dx: number, dz: number, dt: number, moved: number): void {
    if (moved < 1e-4 && Math.abs(dx) + Math.abs(dz) < 1e-6) return;
    this.yaw = turnToward(this.yaw, Math.atan2(dx, dz), TURN_RATE * dt);
  }

  private snapshot(moved: number, kind: WalkKind, gait: boolean): WalkerPose {
    return {
      x: this.pos.x,
      y: this.pos.y,
      z: this.pos.z,
      yaw: this.yaw,
      level: this.level,
      kind,
      moved,
      gait,
    };
  }
}

export function estimateSeconds(trip: Trip, urgent = false): number {
  const speed = urgent ? RUN_SPEED : WALK_SPEED;
  return trip.cost / speed;
}
