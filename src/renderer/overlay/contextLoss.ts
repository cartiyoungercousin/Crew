export const RETRY_AFTER_MS = 1500;
export const CLOSE_TOGETHER_MS = 60_000;
export const MAX_CLOSE_LOSSES = 3;

export class ContextLossPolicy {
  private readonly times: number[] = [];

  lost(now: number): number | null {
    this.times.push(now);
    while (this.times.length > 0 && now - this.times[0]! > CLOSE_TOGETHER_MS) this.times.shift();
    return this.times.length >= MAX_CLOSE_LOSSES ? null : RETRY_AFTER_MS;
  }
}
