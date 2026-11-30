// The cursor feed for desk mode

import {
  CURSOR_FEED_HZ,
  cursorInWindow,
  nearWindow,
  wantsCursorFeed,
  type OverlayCursor,
  type Point,
  type Rect,
} from '@shared/overlay';

/** One overlay window the feed serves */
export interface FeedTarget {
  key: number;
  bounds: Rect;
}

export interface CursorFeedDeps {
  getCursor: () => Point;
  /** The overlay windows and their current bounds */
  getTargets: () => readonly FeedTarget[];
  getIdle?: () => number | null;
  deliver: (key: number, cursor: OverlayCursor | null) => void;
  setInterval?: (fn: () => void, ms: number) => unknown;
  clearInterval?: (handle: unknown) => void;
}

export class CursorFeed {
  private visible = false;
  private locked = false;
  private timer: unknown = null;
  private readonly last = new Map<number, string>();

  constructor(private readonly deps: CursorFeedDeps) {}

  get running(): boolean {
    return this.timer !== null;
  }

  // Desk mode was shown or hidden.
  setVisible(visible: boolean): void {
    this.visible = visible;
    this.refresh();
  }

  setLocked(locked: boolean): void {
    this.locked = locked;
    this.refresh();
  }

  dispose(): void {
    this.stop();
  }

  private refresh(): void {
    if (wantsCursorFeed(this.visible, this.locked)) this.start();
    else this.stop();
  }

  private start(): void {
    if (this.timer !== null) return;
    const set = this.deps.setInterval ?? ((fn, ms) => setInterval(fn, ms));
    this.last.clear();
    this.tick(); // the first position goes out at once
    this.timer = set(() => this.tick(), Math.round(1000 / CURSOR_FEED_HZ));
  }

  private stop(): void {
    if (this.timer === null) return;
    const clear = this.deps.clearInterval ?? ((h) => clearInterval(h as NodeJS.Timeout));
    clear(this.timer);
    this.timer = null;
    this.last.clear();
  }

  private tick(): void {
    const targets = this.deps.getTargets();
    if (targets.length === 0) return;
    const cursor = this.deps.getCursor();
    const idle = this.deps.getIdle?.() ?? null;
    // Whole seconds are enough for "has the user typed lately", so a ticking idle time does not
    // resend.
    const idleSeconds = idle === null ? null : Math.floor(idle);
    for (const t of targets) {
      if (!nearWindow(cursor, t.bounds)) {
        // On another display: tell this overlay once that the pointer is not here.
        if (this.last.get(t.key) !== 'away') {
          this.last.set(t.key, 'away');
          this.deps.deliver(t.key, null);
        }
        continue;
      }
      const p = cursorInWindow(cursor, t.bounds);
      const key = `${p.x},${p.y},${idleSeconds}`;
      // Only send when something changed: the overlay keeps the last point until the feed stops
      if (this.last.get(t.key) === key) continue;
      this.last.set(t.key, key);
      this.deps.deliver(t.key, { x: p.x, y: p.y, idle: idleSeconds });
    }
  }
}
