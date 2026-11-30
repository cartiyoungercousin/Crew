import { Bed, EventClock, type Window } from './Bed';
import { BurstPool } from './voices';
import { crackleRate, makeCrackle } from '../events';
import { range } from '../rng';

export class FireBed extends Bed {
  readonly kind = 'fire' as const;
  private pool!: BurstPool;
  private thump!: { gain: GainNode; busyUntil: number };
  private readonly clock = new EventClock();
  private phase = 0;

  protected build(): void {
    this.phase = range(this.kit.rng, 0, 6);
    this.band(this.out, {
      color: 'pink',
      variant: 'a',
      filters: [['bandpass', 500, 0.4]],
      base: 0.5,
      mods: [
        ['mid', 0.25],
        ['slow', 0.15],
      ],
    });
    this.band(this.out, {
      color: 'white',
      variant: 'b',
      filters: [['bandpass', 5500, 0.7]],
      base: 0.08,
      mods: [['crackle', 0.12]],
    });
    const ticks = this.bag.gain(1);
    ticks.connect(this.out);
    this.pool = new BurstPool(this.bag, ticks, 4);
    // the thump under a big pop
    const src = this.bag.noise('pink', 'a', { wander: false, mono: true });
    const bp = this.bag.biquad('bandpass', 110, 1);
    const gain = this.bag.gain(0);
    src.connect(bp);
    bp.connect(gain);
    gain.connect(this.out);
    this.thump = { gain, busyUntil: 0 };
  }

  protected override events(w: Window): void {
    this.clock.run(
      w,
      this.kit.rng,
      (t) => crackleRate(t, this.phase),
      (t) => {
        const e = makeCrackle(this.kit.rng);
        this.pool.trigger(t, e, 3.4, 0.0003);
        if (e.snap && this.thump.busyUntil <= t) {
          const g = this.thump.gain.gain;
          g.setValueAtTime(0, t);
          g.linearRampToValueAtTime(0.5 * Math.min(1, e.amp), t + 0.004);
          g.setTargetAtTime(0, t + 0.004, 0.03);
          this.thump.busyUntil = t + 0.25;
        }
        for (const f of e.followups) {
          this.pool.trigger(
            t + f.delay,
            { ...e, amp: e.amp * f.amp, freq: e.freq * range(this.kit.rng, 0.8, 1.25) },
            3.4,
            0.0003,
          );
        }
      },
    );
  }
}
