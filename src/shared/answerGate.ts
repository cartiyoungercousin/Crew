// one click answers one request

export const ANSWER_SETTLE_MS = 500;

export const ANSWERED_MS = 4000;

export interface GateClock {
  now(): number;
  setTimer(run: () => void, ms: number): unknown;
  clearTimer(handle: unknown): void;
}

const realClock: GateClock = {
  now: () => Date.now(),
  setTimer: (run, ms) => setTimeout(run, ms),
  clearTimer: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

export class AnswerGate {
  private readonly answered = new Map<string, number>();
  private readonly listeners = new Set<() => void>();
  private settleUntil = 0;
  private shownId: string | null = null;
  private timer: unknown = null;

  constructor(private readonly clock: GateClock = realClock) {}

  // Are answers on hold right now (an answer or a change of request was less than ANSWER_SETTLE_MS
  // ago)?
  get settling(): boolean {
    return this.clock.now() < this.settleUntil;
  }

  get waitMs(): number {
    return Math.max(0, this.settleUntil - this.clock.now());
  }

  show(requestId: string | null): void {
    if (requestId === this.shownId) return;
    const swapped = this.shownId !== null && requestId !== null;
    this.shownId = requestId;
    if (swapped) this.hold();
  }

  /** put answers on hold for a moment (the request in a place went away without an answer from here) */
  hold(): void {
    this.settleUntil = Math.max(this.settleUntil, this.clock.now() + ANSWER_SETTLE_MS);
    this.arm();
  }

  answer(requestId: string): boolean {
    if (this.hasAnswered(requestId) || this.settling) return false;
    const now = this.clock.now();
    for (const [id, at] of this.answered) if (now - at >= ANSWERED_MS) this.answered.delete(id);
    this.answered.set(requestId, now);
    this.hold();
    return true;
  }

  release(requestId: string): void {
    this.answered.delete(requestId);
  }

  hasAnswered(requestId: string): boolean {
    const at = this.answered.get(requestId);
    return at !== undefined && this.clock.now() - at < ANSWERED_MS;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  getSnapshot = (): boolean => this.settling;

  private arm(): void {
    if (this.timer !== null) this.clock.clearTimer(this.timer);
    this.timer = this.clock.setTimer(() => {
      this.timer = null;
      if (this.settling)
        this.arm();
      else this.emit();
    }, this.waitMs);
    this.emit();
  }

  private emit(): void {
    for (const listener of [...this.listeners]) listener();
  }

  dispose(): void {
    if (this.timer !== null) this.clock.clearTimer(this.timer);
    this.timer = null;
    this.listeners.clear();
  }
}
