// When to look at GitHub again.

export const POLL_INTERVAL_MS = 5 * 60_000;
export const MAX_BACKOFF_MS = 60 * 60_000;

export function backoffDelay(failures: number, interval = POLL_INTERVAL_MS): number {
  if (failures <= 0) return interval;
  return Math.min(interval * 2 ** Math.min(failures, 10), MAX_BACKOFF_MS);
}

interface RepoClock {
  failures: number;
  nextAt: number;
}

export class PollSchedule {
  private readonly repos = new Map<string, RepoClock>();

  constructor(private readonly interval = POLL_INTERVAL_MS) {}

  // Is this repo due at `now`? A repo never asked before is due.
  due(repo: string, now: number): boolean {
    const clock = this.repos.get(repo);
    return !clock || now >= clock.nextAt;
  }

  succeeded(repo: string, now: number): void {
    this.repos.set(repo, { failures: 0, nextAt: now + this.interval });
  }

  failed(repo: string, now: number): void {
    const failures = (this.repos.get(repo)?.failures ?? 0) + 1;
    this.repos.set(repo, { failures, nextAt: now + backoffDelay(failures, this.interval) });
  }

  failures(repo: string): number {
    return this.repos.get(repo)?.failures ?? 0;
  }

  forget(repo: string): void {
    this.repos.delete(repo);
  }
}
