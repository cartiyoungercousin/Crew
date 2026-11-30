export const ROLL_MS = 700;

const easeOutCubic = (t: number): number => 1 - (1 - t) ** 3;

export class Roller {
  private from: number;
  private to: number;
  private startedAt = 0;
  private duration = ROLL_MS;

  constructor(value: number) {
    this.from = value;
    this.to = value;
  }

  get target(): number {
    return this.to;
  }

  setTarget(target: number, now: number, instant = false): void {
    if (target === this.to) return;
    this.from = instant ? target : this.value(now);
    this.to = target;
    this.startedAt = now;
    // Big jumps take a little longer, but never long: the number is a reward, not a progress bar
    this.duration = instant ? 0 : Math.min(1100, ROLL_MS + Math.sqrt(Math.abs(target - this.from)));
  }

  value(now: number): number {
    if (this.duration <= 0 || now >= this.startedAt + this.duration) return this.to;
    const t = Math.max(0, (now - this.startedAt) / this.duration);
    return Math.round(this.from + (this.to - this.from) * easeOutCubic(t));
  }

  isRolling(now: number): boolean {
    return this.duration > 0 && now < this.startedAt + this.duration && this.from !== this.to;
  }
}
