export interface ToastItem {
  id: string;
  title: string;
  description: string;
  reward: number;
  icon: string;
  // the small label above the title. Default 'Achievement'.
  kicker?: string;
  rank?: number;
}

export const TOAST_MS = 5000;
export const TOAST_IN_MS = 280;
export const TOAST_OUT_MS = 220;
export const TOAST_GAP_MS = 350;
export const MAX_WAITING = 2;

export type ToastPhase = 'in' | 'hold' | 'out';

export interface ToastView {
  item: ToastItem | null;
  phase: ToastPhase | null;
  waiting: number;
}

export class ToastQueue {
  private current: { item: ToastItem; shownAt: number } | null = null;
  private waiting: ToastItem[] = [];
  private overflow: ToastItem[] = [];
  private freeAt = 0;
  private readonly seen = new Set<string>();

  push(item: ToastItem, now: number): void {
    if (this.seen.has(item.id)) return;
    this.seen.add(item.id);
    if (this.current === null && this.waiting.length === 0 && now >= this.freeAt) {
      this.current = { item, shownAt: now };
      return;
    }
    if (this.waiting.length < MAX_WAITING) this.waiting.push(item);
    else this.overflow.push(item);
  }

  dismiss(now: number): void {
    if (!this.current) return;
    this.current = {
      item: this.current.item,
      shownAt: Math.min(this.current.shownAt, now - (TOAST_MS - TOAST_OUT_MS)),
    };
  }

  private fold(): ToastItem | null {
    if (this.overflow.length === 0) return null;
    const rest = this.overflow.splice(0);
    if (rest.length === 1) return rest[0]!;
    return {
      id: `more:${rest.map((r) => r.id).join(',')}`,
      title: `${rest.length} more achievements`,
      description: 'They are all in your wallet.',
      reward: rest.reduce((s, r) => s + r.reward, 0),
      icon: 'trophy',
    };
  }

  // advance to `now` and say what to show.
  update(now: number): ToastView {
    if (this.current && now >= this.current.shownAt + TOAST_MS) {
      this.freeAt = this.current.shownAt + TOAST_MS + TOAST_GAP_MS;
      this.current = null;
    }
    if (this.current === null && now >= this.freeAt) {
      let next = this.waiting.shift() ?? null;
      if (!next) next = this.fold();
      if (next) this.current = { item: next, shownAt: now };
    }
    if (!this.current) {
      return {
        item: null,
        phase: null,
        waiting: this.waiting.length + (this.overflow.length > 0 ? 1 : 0),
      };
    }
    const age = now - this.current.shownAt;
    const phase: ToastPhase =
      age < TOAST_IN_MS ? 'in' : age >= TOAST_MS - TOAST_OUT_MS ? 'out' : 'hold';
    return {
      item: this.current.item,
      phase,
      waiting: this.waiting.length + (this.overflow.length > 0 ? 1 : 0),
    };
  }

  // Milliseconds until the view changes (a phase, the end, the next card), or null when idle.
  nextChangeIn(now: number): number | null {
    if (this.current) {
      const age = now - this.current.shownAt;
      const marks = [TOAST_IN_MS, TOAST_MS - TOAST_OUT_MS, TOAST_MS].filter((m) => m > age);
      return marks.length > 0 ? Math.max(0, marks[0]! - age) : 0;
    }
    if (this.waiting.length > 0 || this.overflow.length > 0) return Math.max(0, this.freeAt - now);
    return null;
  }
}
