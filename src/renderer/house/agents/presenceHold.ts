// Debouncing what the house shows (Crew House C7).

import type { CoarsePresence } from '@shared/house/presence';

/** An idle agent stays where it is this long before it leaves for a leisure station */
export const HOLD_IDLE_MS = 6000;
export const DONE_STRETCH_MS = 2800;

export class PresenceHold {
  private shown: CoarsePresence = 'idle';
  private since = 0;
  private candidate: CoarsePresence | null = null;
  private candidateSince = 0;
  private started = false;

  constructor(private readonly holdIdleMs = HOLD_IDLE_MS) {}

  get current(): CoarsePresence {
    return this.shown;
  }

  ageMs(now: number): number {
    return now - this.since;
  }

  step(raw: CoarsePresence, now: number): CoarsePresence {
    if (!this.started) {
      this.started = true;
      this.shown = raw;
      this.since = now;
      return raw;
    }
    if (raw === this.shown) {
      this.candidate = null;
      return this.shown;
    }
    const urgent = raw === 'working' || raw === 'waiting' || raw === 'offline';
    // Waiting is also left at once (the user answered): there is nothing to hold for
    const fromWork = this.shown === 'working' || this.shown === 'waiting';
    if (urgent || !fromWork) {
      this.apply(raw, now);
      return raw;
    }
    // Leaving work for idle or sleep: the new place must hold.
    if (this.candidate !== raw) {
      this.candidate = raw;
      this.candidateSince = now;
      return this.shown;
    }
    if (now - this.candidateSince >= this.holdIdleMs) this.apply(raw, now);
    return this.shown;
  }

  private apply(raw: CoarsePresence, now: number): void {
    this.shown = raw;
    this.since = now;
    this.candidate = null;
  }
}
