export class BlinkController {
  private nextIn: number;
  private phase = -1; // seconds into the current blink, -1 = not blinking
  private duration = 0.14;
  private again = false;

  constructor(private readonly random: () => number = Math.random) {
    this.nextIn = this.interval();
  }

  private interval(): number {
    return 2 + this.random() * 4;
  }

  update(dt: number): number {
    if (this.phase < 0) {
      this.nextIn -= dt;
      if (this.nextIn > 0) return 0;
      this.phase = 0;
      this.duration = 0.13 + this.random() * 0.06;
    } else {
      this.phase += dt;
    }
    if (this.phase >= this.duration) {
      this.phase = -1;
      if (this.again) {
        this.again = false;
        this.nextIn = 0.1;
      } else {
        // about one blink in five is a double blink.
        this.again = this.random() > 0.8;
        this.nextIn = this.again ? 0.12 : this.interval();
      }
      return 0;
    }
    // Triangle: closes in the first 40% (a little quicker), opens in the rest
    const x = this.phase / this.duration;
    return x < 0.4 ? x / 0.4 : (1 - x) / 0.6;
  }
}
