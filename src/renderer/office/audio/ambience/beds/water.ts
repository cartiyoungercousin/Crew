import { BUTTERWORTH_Q_DB, Bed, EventClock, type FilterSpec, type Window } from './Bed';
import { BubblePool, BurstPool } from './voices';
import {
  bubbleRate,
  makeBubble,
  makeRainDrop,
  makeWave,
  rainRate,
  type WaveEvent,
} from '../events';
import { range } from '../rng';

// A flat (Butterworth) low-pass at `hz`: 12 dB an octave above it, no ringing.
const lowpass = (hz: number): FilterSpec => ['lowpass', hz, BUTTERWORTH_Q_DB];

export class WaterfallBed extends Bed {
  readonly kind = 'waterfall' as const;

  protected build(): void {
    this.band(this.out, {
      color: 'pink',
      variant: 'a',
      filters: [['bandpass', 400, 0.45], lowpass(1800)],
      base: 1.0,
      mods: [
        ['slow', 0.3],
        ['mid', 0.2],
      ],
    });
    this.band(this.out, {
      color: 'pink',
      variant: 'b',
      filters: [['bandpass', 1000, 0.5], lowpass(2600)],
      base: 0.5,
      mods: [['mid', 0.3]],
    });
  }
}

// A stream: a mid-range body, two soft babbling bands that burble, and bubbles.
export class StreamBed extends Bed {
  readonly kind = 'stream' as const;
  private pool!: BubblePool;
  private readonly clock = new EventClock();
  private phase = 0;

  protected build(): void {
    this.phase = range(this.kit.rng, 0, 6);
    // one low-pass for all three bands (a node of its own for each would cost more than the
    // roll-off is worth)
    const soft = this.bag.biquad('lowpass', 2400, BUTTERWORTH_Q_DB);
    soft.connect(this.out);
    this.band(soft, {
      color: 'pink',
      variant: 'a',
      filters: [['bandpass', 800, 0.7]],
      base: 0.8,
      mods: [['mid', 0.34]],
    });
    // the babble: pink (not white), so it burbles without hissing
    this.band(soft, {
      color: 'pink',
      variant: 'b',
      filters: [['bandpass', 1700, 1.0]],
      base: 0.32,
      mods: [
        ['flutter', 0.08],
        ['fast', 0.1],
      ],
    });
    this.band(soft, {
      color: 'pink',
      variant: 'a',
      filters: [['bandpass', 1200, 1.6]],
      base: 0.3,
      mods: [['fast', 0.2]],
    });
    this.pool = new BubblePool(this.bag, this.out, 5);
  }

  protected override events(w: Window): void {
    this.clock.run(
      w,
      this.kit.rng,
      (t) => bubbleRate('stream', t, this.phase),
      (t) => this.pool.trigger(t, makeBubble(this.kit.rng, 'stream'), 0.065),
    );
  }
}

export class FountainBed extends Bed {
  readonly kind = 'fountain' as const;
  private pool!: BubblePool;
  private readonly clock = new EventClock();
  private phase = 0;

  protected build(): void {
    this.phase = range(this.kit.rng, 0, 6);
    this.band(this.out, {
      color: 'white',
      variant: 'a',
      filters: [['bandpass', 2400, 0.6], lowpass(3600)],
      base: 0.45,
      mods: [
        ['flutter', 0.1],
        ['fast', 0.1],
      ],
    });
    this.band(this.out, {
      color: 'pink',
      variant: 'a',
      filters: [['bandpass', 380, 1.4]],
      base: 0.5,
      mods: [['slow', 0.25]],
    });
    this.pool = new BubblePool(this.bag, this.out, 6);
  }

  protected override events(w: Window): void {
    this.clock.run(
      w,
      this.kit.rng,
      (t) => bubbleRate('fountain', t, this.phase),
      (t) => this.pool.trigger(t, makeBubble(this.kit.rng, 'fountain'), 0.04),
    );
  }
}

export class RainBed extends Bed {
  readonly kind = 'rain' as const;
  private pool!: BurstPool;
  private readonly clock = new EventClock();
  private phase = 0;

  protected build(): void {
    this.phase = range(this.kit.rng, 0, 6);
    this.band(this.out, {
      color: 'white',
      variant: 'a',
      filters: [['bandpass', 2000, 0.5], lowpass(4200)],
      base: 0.5,
      mods: [['slow', 0.2]],
    });
    this.band(this.out, {
      color: 'pink',
      variant: 'b',
      filters: [['bandpass', 1100, 0.5]],
      base: 0.55,
      mods: [['mid', 0.2]],
    });
    this.pool = new BurstPool(this.bag, this.out, 4);
  }

  protected override events(w: Window): void {
    this.clock.run(
      w,
      this.kit.rng,
      (t) => rainRate(t, this.phase),
      // a drop starts over 1.2 ms rather than 0.6: still a tick, without the edge of a click
      (t) => this.pool.trigger(t, makeRainDrop(this.kit.rng), 1.7, 0.0012),
    );
  }
}

interface SwellVoice {
  filter: BiquadFilterNode;
  gain: GainNode;
  pan: StereoPannerNode;
  busyUntil: number;
}

export class WavesBed extends Bed {
  readonly kind = 'waves' as const;
  private readonly swells: SwellVoice[] = [];
  private foam!: SwellVoice;
  private nextWave = -1;
  private cursor = 0;

  protected build(): void {
    // the sea under the waves: a low murmur that never stops
    this.band(this.out, {
      color: 'pink',
      variant: 'a',
      filters: [['bandpass', 380, 0.35]],
      base: 0.3,
      mods: [
        ['slow', 0.2],
        ['mid', 0.25],
      ],
    });
    const voice = (
      color: 'pink' | 'white',
      variant: 'a' | 'b',
      type: BiquadFilterType,
      hz: number,
    ): SwellVoice => {
      const src = this.bag.noise(color, variant);
      const filter = this.bag.biquad(type, hz, 0.7);
      const gain = this.bag.gain(0);
      const pan = this.bag.panner(0);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(pan);
      pan.connect(this.out);
      return { filter, gain, pan, busyUntil: 0 };
    };
    this.swells.push(voice('pink', 'a', 'lowpass', 300), voice('pink', 'b', 'lowpass', 300));
    this.foam = voice('white', 'b', 'highpass', 3200);
  }

  private wave(t: number, e: WaveEvent): void {
    const v = this.swells[this.cursor++ % this.swells.length]!;
    if (v.busyUntil > t) return; // still running out: skip rather than collide
    const crestAt = t + e.rise;
    const endAt = crestAt + e.crest + e.fall;
    // the water: swells up on a sine-squared curve, holds at the crest, then runs out with a long
    // exponential tail
    const n = 24;
    const rise = new Float32Array(n);
    const open = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const u = i / (n - 1);
      rise[i] = 0.04 + (e.peak - 0.04) * Math.pow(Math.sin((Math.PI / 2) * u), 2);
      open[i] = e.lpStart + (e.lpCrest - e.lpStart) * Math.pow(Math.sin((Math.PI / 2) * u), 2);
    }
    v.gain.gain.setValueAtTime(0.0001, t);
    v.gain.gain.setValueCurveAtTime(rise, t, e.rise);
    v.gain.gain.setTargetAtTime(0.0001, crestAt + e.crest, e.fall / 3.2);
    v.gain.gain.setTargetAtTime(0.0001, endAt, 0.1);
    v.filter.frequency.setValueAtTime(e.lpStart, t);
    v.filter.frequency.setValueCurveAtTime(open, t, e.rise);
    v.filter.frequency.setTargetAtTime(e.lpEnd, crestAt + e.crest, e.fall / 2.6);
    v.pan.pan.setValueAtTime(range(this.kit.rng, -0.45, 0.45), t);
    v.busyUntil = endAt + 0.5;
    // the foam: a fizz that starts at the crest and fades slower than the water
    const f = this.foam;
    if (f.busyUntil <= crestAt - 0.3) {
      f.gain.gain.setValueAtTime(0.0001, crestAt - 0.3);
      f.gain.gain.linearRampToValueAtTime(0.1 * e.foam * e.peak, crestAt + 0.15);
      f.gain.gain.setTargetAtTime(0.0001, crestAt + 0.15, e.fall / 2.2);
      f.gain.gain.setTargetAtTime(0.0001, crestAt + 0.15 + e.fall * 1.2, 0.1);
      f.pan.pan.setValueAtTime(range(this.kit.rng, -0.5, 0.5), crestAt - 0.3);
      f.busyUntil = crestAt + 0.15 + e.fall * 1.3;
    }
  }

  protected override events(w: Window): void {
    if (this.nextWave < 0) this.nextWave = w.from + range(this.kit.rng, 0.3, 2.5);
    if (this.nextWave < w.from) this.nextWave = w.from;
    let guard = 0;
    while (this.nextWave < w.to && guard++ < 8) {
      const e = makeWave(this.kit.rng);
      this.wave(this.nextWave, e);
      this.nextWave += e.gap;
    }
  }
}
