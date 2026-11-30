// What the buddies know about the user's pointer

import { clamp } from '../world/math';

export const CURSOR_EXCLUDE_PX = 96;
export const CURSOR_EXCLUDE_FAST_PX = 160;
export const CURSOR_FAST_SPEED = 600;
export const TYPING_IDLE_SECONDS = 5;
export const CURSOR_PARKED_SECONDS = 20;

export class CursorModel {
  x: number | null = null;
  y: number | null = null;
  speed = 0;
  // Seconds since the pointer last moved by more than 3 px.
  stillFor = 0;
  idleSeconds: number | null = null;
  private lastT = 0;

  /** A new sample from main (null: the cursor is not over this overlay or the feed stopped) */
  sample(
    point: { x: number; y: number } | null,
    now: number,
    idleSeconds: number | null = null,
  ): void {
    this.idleSeconds = idleSeconds;
    if (!point) {
      this.x = this.y = null;
      this.speed = 0;
      this.stillFor = 0;
      return;
    }
    if (this.x !== null && this.y !== null && now > this.lastT) {
      const dt = Math.max(0.016, now - this.lastT);
      const moved = Math.hypot(point.x - this.x, point.y - this.y);
      const inst = moved / dt;
      this.speed += (inst - this.speed) * clamp(dt * 8, 0, 1);
      if (moved > 3) this.stillFor = 0;
    }
    this.x = point.x;
    this.y = point.y;
    this.lastT = now;
  }

  tick(dt: number): void {
    if (this.x === null) return;
    this.stillFor += dt;
    // No new sample is a still pointer: let the speed decay
    this.speed *= Math.exp(-dt * 3);
  }

  get known(): boolean {
    return this.x !== null && this.y !== null;
  }

  get radius(): number {
    return this.speed > CURSOR_FAST_SPEED ? CURSOR_EXCLUDE_FAST_PX : CURSOR_EXCLUDE_PX;
  }

  distanceTo(x: number, y: number): number {
    return this.x === null || this.y === null ? Infinity : Math.hypot(x - this.x, y - this.y);
  }

  get typingRecently(): boolean {
    return (
      this.idleSeconds !== null && this.idleSeconds < TYPING_IDLE_SECONDS && this.stillFor > 0.8
    );
  }

  get parked(): boolean {
    return this.known && this.stillFor >= CURSOR_PARKED_SECONDS;
  }
}
