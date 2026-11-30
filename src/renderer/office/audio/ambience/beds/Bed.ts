import type { BedKind } from '../mixer';
import { calibrationGain } from './calibration';
import { Bag, DRIFT_EVERY_S, type Kit, type NoiseColor, type NoiseVariant } from '../graph';
import type { ControlKind } from '../noise';
import { poissonGap, range } from '../rng';

export interface Window {
  from: number;
  to: number;
  presence: number;
  // Hour of the day, 0..24.
  hour: number;
}

export const BUTTERWORTH_Q_DB = -3.01;

export type FilterSpec = readonly [BiquadFilterType, number, number?];
export type ModSpec = readonly [ControlKind, number];

export interface BandSpec {
  color: NoiseColor;
  variant: NoiseVariant;
  filters: readonly FilterSpec[];
  base: number;
  mods?: readonly ModSpec[];
}

export abstract class Bed {
  abstract readonly kind: BedKind;
  protected readonly bag: Bag;
  readonly out: GainNode;
  private readonly panner: StereoPannerNode;
  private nextWander = 0;
  private lastGain = -1;
  private lastPan = Number.NaN;
  private opened = false;
  private closedAt: number | null = null;

  constructor(
    protected readonly kit: Kit,
    destination: AudioNode,
  ) {
    this.bag = new Bag(kit);
    this.out = this.bag.gain(0);
    this.panner = this.bag.panner(0);
    this.out.connect(this.panner);
    this.panner.connect(destination);
  }

  protected abstract build(): void;
  // Schedule the bed's small happenings into the window (default: it has none).
  protected events(w: Window): void {
    void w;
  }
  // Let go of nodes made for single events (default: none).
  protected sweep(now: number): void {
    void now;
  }
  protected releaseExtras(): void {}

  get isOpen(): boolean {
    return this.opened && this.closedAt === null;
  }
  get closeTime(): number | null {
    return this.closedAt;
  }

  /** Build and start the sources at `at`. The level starts at zero; the engine raises it. */
  open(at: number): void {
    if (this.opened) return;
    this.opened = true;
    this.bag.at = at;
    this.build();
    this.bag.start(at);
    this.nextWander = at + range(this.kit.rng, DRIFT_EVERY_S[0], DRIFT_EVERY_S[1]);
  }

  setLevel(weight: number, at: number): void {
    const gain = weight * calibrationGain(this.kind);
    if (Math.abs(gain - this.lastGain) < 1e-5 + 1e-3 * gain) return;
    this.lastGain = gain;
    const g = this.out.gain;
    g.cancelScheduledValues(at);
    g.setTargetAtTime(gain, at, 0.12);
  }

  setPan(pan: number, at: number): void {
    if (Math.abs(pan - this.lastPan) < 0.01) return;
    this.lastPan = pan;
    const p = this.panner.pan;
    p.cancelScheduledValues(at);
    p.setTargetAtTime(pan, at, 0.4);
  }

  get nodeCount(): number {
    return this.bag.nodeCount;
  }
  get sourceCount(): number {
    return this.bag.sourceCount;
  }

  schedule(w: Window): void {
    if (!this.isOpen) return;
    if (w.from >= this.nextWander) {
      // the noise sources pick new playback speeds, so no buffer is ever played back the same way
      // twice
      this.bag.wander(w.from);
      this.nextWander = w.from + range(this.kit.rng, DRIFT_EVERY_S[0], DRIFT_EVERY_S[1]);
    }
    if (this.kit.live) this.sweep(w.from);
    this.events(w);
  }

  close(at: number): void {
    if (this.closedAt !== null) return;
    this.closedAt = at;
    this.out.gain.cancelScheduledValues(at);
    this.out.gain.setTargetAtTime(0, at, 0.08);
    this.bag.stop(at + 0.5);
  }

  // Disconnect everything (after `close` and a moment for the tail).
  release(): void {
    if (!this.kit.live) return;
    this.releaseExtras();
    this.bag.release();
  }

  protected band(dest: AudioNode, spec: BandSpec): void {
    let node: AudioNode = this.bag.noise(spec.color, spec.variant);
    for (const [type, hz, q] of spec.filters) {
      const f = this.bag.biquad(type, hz, q ?? 0.707);
      node.connect(f);
      node = f;
    }
    const g = this.bag.gain(spec.base);
    node.connect(g);
    for (const [kind, depth] of spec.mods ?? []) this.bag.modulate(g.gain, kind, depth);
    g.connect(dest);
  }
}

// Keeps a cursor through time for a Poisson-like stream of events: how many fall inside each
// scheduling window.
export class EventClock {
  private next = -1;

  run(
    w: Window,
    rng: () => number,
    rate: (t: number) => number,
    fire: (t: number) => void,
    floor = 0.003,
  ): void {
    if (this.next < w.from) this.next = w.from + poissonGap(rng, rate(w.from), floor) * rng();
    let guard = 0;
    while (this.next < w.to && guard++ < 400) {
      fire(this.next);
      this.next += poissonGap(rng, rate(this.next), floor);
    }
  }
}
