export const OPEN_DELAY_MS = 250;
export const CLOSE_GRACE_MS = 220;

export class HoverIntent {
  private candidate: string | null = null;
  private since = 0;
  private openId: string | null = null;
  private overCard = false;
  private focused = false;
  private lastInside = 0;
  private suppressed = false;

  pointerOver(id: string | null, now: number): void {
    if (this.suppressed) return;
    // Whatever the pointer was on, it was there until now
    if (this.openId !== null && this.candidate === this.openId) this.lastInside = now;
    if (id !== this.candidate) {
      this.candidate = id;
      this.since = now;
    }
    if (id !== null && id === this.openId) this.lastInside = now;
  }

  cardPointer(inside: boolean, now: number): void {
    if (this.overCard || inside) this.lastInside = now;
    this.overCard = inside;
  }

  cardFocus(focused: boolean, now: number): void {
    this.focused = focused;
    if (focused) this.lastInside = now;
  }

  // something else needs the overlay (chat bubble, drawer, menu, drag): no card, and an open one
  // goes away.
  suppress(on: boolean): void {
    this.suppressed = on;
    if (on) {
      this.openId = null;
      this.candidate = null;
      this.overCard = false;
      this.focused = false;
    }
  }

  dismiss(): void {
    this.openId = null;
    this.overCard = false;
    this.focused = false;
  }

  // Advance the clock. Returns the buddy whose card is open, or null.
  tick(now: number): string | null {
    if (this.suppressed) return null;
    if (this.openId !== null) {
      const held = this.candidate === this.openId || this.overCard || this.focused;
      if (held) this.lastInside = now;
      else if (now - this.lastInside >= CLOSE_GRACE_MS) this.openId = null;
    }
    if (
      this.candidate !== null &&
      this.candidate !== this.openId &&
      now - this.since >= OPEN_DELAY_MS
    ) {
      this.openId = this.candidate;
      this.lastInside = now;
    }
    return this.openId;
  }

  /** Is anything pending (a candidate to open, or a card to close)? */
  get active(): boolean {
    return !this.suppressed && (this.candidate !== null || this.openId !== null);
  }
}
