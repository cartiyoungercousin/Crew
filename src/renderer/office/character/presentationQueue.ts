import { URGENT_STATES, type ActiveTool, type VisualState } from '@shared/agent';

export interface Presentation {
  state: VisualState;
  label: string;
  activeTool?: ActiveTool | null;
}

export interface PresentationQueueOptions {
  minDwellMs?: number;
  maxLagMs?: number;
  urgent?: readonly VisualState[];
}

export class PresentationQueue {
  private readonly minDwellMs: number;
  private readonly maxLagMs: number;
  private readonly urgent: readonly VisualState[];
  private current: Presentation | null = null;
  private shownAt = 0;
  private pending: Presentation[] = [];

  constructor(options: PresentationQueueOptions = {}) {
    this.minDwellMs = options.minDwellMs ?? 600;
    this.maxLagMs = options.maxLagMs ?? 1500;
    this.urgent = options.urgent ?? URGENT_STATES;
  }

  get shown(): Presentation | null {
    return this.current;
  }

  get backlog(): number {
    return this.pending.length;
  }

  push(next: Presentation, now: number): Presentation | null {
    if (this.current === null) {
      this.current = { ...next };
      this.shownAt = now;
      return this.current;
    }

    if (this.urgent.includes(next.state)) {
      // jump the queue: anything waiting is stale by the time the user has dealt with this.
      this.pending = [];
      if (this.current.state === next.state) {
        this.current = { ...next };
        return this.current; // same state, just refresh the label (dwell keeps running)
      }
      this.current = { ...next };
      this.shownAt = now;
      return this.current;
    }

    const last = this.pending.length > 0 ? this.pending[this.pending.length - 1] : this.current;
    if (last.state === next.state) {
      // Same pose, new label ("Editing a.ts" -> "Editing b.ts"): update in place, no new dwell.
      last.label = next.label;
      last.activeTool = next.activeTool;
      return last === this.current ? this.current : null;
    }

    this.pending.push({ ...next });
    this.collapse(now);
    return null;
  }

  tick(now: number): Presentation | null {
    if (this.pending.length === 0 || this.current === null) return null;
    if (now - this.shownAt < this.minDwellMs) return null;
    this.current = this.pending.shift()!;
    this.shownAt = now;
    return this.current;
  }

  reset(): void {
    this.current = null;
    this.pending = [];
    this.shownAt = 0;
  }

  private collapse(now: number): void {
    for (;;) {
      if (this.pending.length <= 1) return;
      const remaining = Math.max(0, this.minDwellMs - (now - this.shownAt));
      const lag = remaining + this.pending.length * this.minDwellMs;
      if (lag <= this.maxLagMs) return;
      this.pending.shift();
    }
  }
}
