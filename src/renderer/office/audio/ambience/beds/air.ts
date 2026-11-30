import { Bed, type Window } from './Bed';
import { makePass, type PassEvent } from '../events';
import { range } from '../rng';

export class WindBed extends Bed {
  readonly kind = 'wind' as const;

  protected build(): void {
    const layer = (
      variant: 'a' | 'b',
      hz: number,
      q: number,
      base: number,
      depth: number,
      gust: AudioBufferSourceNode,
    ): void => {
      const src = this.bag.noise('pink', variant);
      const f = this.bag.biquad('bandpass', hz, q);
      const g = this.bag.gain(base);
      src.connect(f);
      f.connect(g);
      this.bag.feed(gust, g.gain, depth);
      g.connect(this.out);
    };
    layer('a', 420, 0.6, 0.3, 0.55, this.bag.tap('gust')); // the breath and the body
    layer('b', 1500, 0.8, 0.06, 0.6, this.bag.tap('gust'));
  }
}

export class LeavesBed extends Bed {
  readonly kind = 'leaves' as const;

  protected build(): void {
    const gust = this.bag.tap('gust');
    const layer = (variant: 'a' | 'b', hz: number, q: number, crackle: number): void => {
      const src = this.bag.noise('white', variant);
      const f = this.bag.biquad('bandpass', hz, q);
      const spiky = this.bag.gain(0.03);
      const swell = this.bag.gain(0.5);
      src.connect(f);
      f.connect(spiky);
      this.bag.modulate(spiky.gain, 'crackle', crackle);
      spiky.connect(swell);
      this.bag.feed(gust, swell.gain, 0.5);
      swell.connect(this.out);
    };
    layer('a', 2000, 0.6, 0.55);
    layer('b', 4200, 0.8, 0.3);
  }
}

export class CityBed extends Bed {
  readonly kind = 'city' as const;
  private pass!: {
    filter: BiquadFilterNode;
    gain: GainNode;
    pan: StereoPannerNode;
    busyUntil: number;
  };
  private nextPass = -1;

  protected build(): void {
    this.band(this.out, {
      color: 'pink',
      variant: 'a',
      filters: [['bandpass', 260, 0.35]],
      base: 0.9,
      mods: [
        ['slow', 0.12],
        ['mid', 0.15],
      ],
    });
    const src = this.bag.noise('pink', 'b');
    const filter = this.bag.biquad('bandpass', 220, 0.8);
    const gain = this.bag.gain(0);
    const pan = this.bag.panner(0);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(pan);
    pan.connect(this.out);
    this.pass = { filter, gain, pan, busyUntil: 0 };
  }

  private car(t: number, e: PassEvent): void {
    const p = this.pass;
    if (p.busyUntil > t) return;
    const mid = t + e.dur * 0.5;
    const end = t + e.dur;
    const dir = this.kit.rng() < 0.5 ? -1 : 1;
    p.gain.gain.setValueAtTime(0.0001, t);
    p.gain.gain.linearRampToValueAtTime(e.peak, mid);
    p.gain.gain.linearRampToValueAtTime(0.0001, end);
    p.filter.frequency.setValueAtTime(e.f0, t);
    p.filter.frequency.linearRampToValueAtTime(e.f1, mid);
    p.filter.frequency.linearRampToValueAtTime(e.f2, end);
    p.pan.pan.setValueAtTime(dir * 0.7, t);
    p.pan.pan.linearRampToValueAtTime(-dir * 0.7, end);
    p.busyUntil = end + 0.2;
  }

  protected override events(w: Window): void {
    if (this.nextPass < 0) this.nextPass = w.from + range(this.kit.rng, 4, 14);
    if (this.nextPass < w.from) this.nextPass = w.from;
    if (this.nextPass < w.to) {
      const e = makePass(this.kit.rng);
      this.car(this.nextPass, e);
      this.nextPass += e.dur + e.gap;
    }
  }
}

export class RoomBed extends Bed {
  readonly kind = 'room' as const;

  protected build(): void {
    this.band(this.out, {
      color: 'pink',
      variant: 'a',
      filters: [['bandpass', 200, 0.4]],
      base: 0.4,
      mods: [['slow', 0.1]],
    });
    this.band(this.out, {
      color: 'pink',
      variant: 'b',
      filters: [['bandpass', 800, 0.4]],
      base: 0.3,
      mods: [['mid', 0.2]],
    });
  }
}
