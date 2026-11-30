// Stops a renderer that logs the same error 60 times a second from filling the disk

export class LineLimiter {
  private windowStart = 0;
  private count = 0;
  private dropped = 0;

  constructor(
    private readonly max = 30,
    private readonly windowMs = 10_000,
  ) {}

  allow(now: number): number | null {
    if (now - this.windowStart >= this.windowMs) {
      this.windowStart = now;
      this.count = 0;
    }
    if (this.count >= this.max) {
      this.dropped++;
      return null;
    }
    this.count++;
    const dropped = this.dropped;
    this.dropped = 0;
    return dropped;
  }
}
