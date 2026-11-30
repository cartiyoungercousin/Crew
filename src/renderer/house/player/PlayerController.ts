// The multiplayer seam of Crew House (C6): every person walking in the house is a PlayerController.

export type PlayerPose = 'stand' | 'walk' | 'jog' | 'sit' | 'lie' | 'emote';

export interface PlayerSnapshot {
  id: string;
  // Where (world metres; y is the feet), which way (radians, 0 faces +z) and the level.
  x: number;
  y: number;
  z: number;
  yaw: number;
  level: number;
  pose: PlayerPose;
  // For `emote`: which one (an EmoteId); for `sit` and `lie`: the height of the seat or bed
  // surface.
  detail?: string | number;
  t: number;
}

export interface PlayerController {
  readonly id: string;
  readonly isLocal: boolean;
  /** Where the player is now */
  snapshot(): PlayerSnapshot;
  // Advance by dt seconds.
  update(dt: number, nowMs: number): void;
  dispose(): void;
}

export interface RemotePlayer extends PlayerController {
  applySnapshot(s: PlayerSnapshot): void;
}

export interface PlayerObstacle {
  id: string;
  x: number;
  z: number;
  level: number;
  radius: number;
}

export const PLAYER_RADIUS = 0.25;

export function obstacleOf(s: PlayerSnapshot): PlayerObstacle {
  return { id: s.id, x: s.x, z: s.z, level: s.level, radius: PLAYER_RADIUS };
}

function lerpAngle(a: number, b: number, k: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * k;
}

// A point between two snapshots (k = 0 is `a`); the pose and the level are the newer one's.
export function interpolate(a: PlayerSnapshot, b: PlayerSnapshot, k: number): PlayerSnapshot {
  const t = Math.min(1, Math.max(0, k));
  return {
    ...b,
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    z: a.z + (b.z - a.z) * t,
    yaw: lerpAngle(a.yaw, b.yaw, t),
    t: a.t + (b.t - a.t) * t,
  };
}

// How far behind the newest snapshot a remote player is drawn, so there are always two to blend
// between.
export const REMOTE_DELAY_MS = 120;

// A remote player replayed from snapshots, interpolated `REMOTE_DELAY_MS` behind the clock.
export class FakeRemotePlayer implements RemotePlayer {
  readonly isLocal = false;
  private readonly buffer: PlayerSnapshot[] = [];
  private current: PlayerSnapshot;
  private disposed = false;

  constructor(
    readonly id: string,
    start: Omit<PlayerSnapshot, 'id'>,
  ) {
    this.current = { ...start, id };
  }

  applySnapshot(s: PlayerSnapshot): void {
    if (this.disposed || s.id !== this.id) return;
    const last = this.buffer[this.buffer.length - 1];
    if (last && s.t <= last.t) return; // late or repeated: the newest wins
    this.buffer.push(s);
    if (this.buffer.length > 32) this.buffer.shift();
  }

  snapshot(): PlayerSnapshot {
    return this.current;
  }

  update(_dt: number, nowMs: number): void {
    if (this.disposed || this.buffer.length === 0) return;
    const at = nowMs - REMOTE_DELAY_MS;
    // the two snapshots around `at`
    let i = this.buffer.length - 1;
    while (i > 0 && (this.buffer[i - 1] as PlayerSnapshot).t >= at) i--;
    const b = this.buffer[i] as PlayerSnapshot;
    const a = (this.buffer[i - 1] ?? b) as PlayerSnapshot;
    this.current =
      b.t <= at || a === b ? { ...b, id: this.id } : interpolate(a, b, (at - a.t) / (b.t - a.t));
    // forget what is older than the pair in use
    while (this.buffer.length > 2 && (this.buffer[1] as PlayerSnapshot).t < at) this.buffer.shift();
  }

  dispose(): void {
    this.disposed = true;
    this.buffer.length = 0;
  }
}
