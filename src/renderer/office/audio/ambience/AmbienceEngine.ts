// The ambience layer's graph: the mixer says what each bed should be, this keeps the real beds in
// step

import type { AmbientSource } from './ambientSources';
import { createBed, type Bed } from './beds';
import { ControlHub, NoiseBank, type Kit } from './graph';
import { BED_KINDS, AmbientMixer, type BedKind, type MixFrame, type MixerInput } from './mixer';
import { mulberry32, range, type Rng } from './rng';

export const LOOKAHEAD_S = 1.4;
const RELEASE_AFTER_S = 1.2;

export interface AmbienceEngineOptions {
  ctx: BaseAudioContext;
  destination: AudioNode;
  rng?: Rng;
  seed?: number;
  live?: boolean;
}

export interface AmbienceStats {
  beds: BedKind[];
  nodes: number;
  sources: number;
  bufferBytes: number;
}

export class AmbienceEngine {
  private readonly mixer = new AmbientMixer();
  private readonly kit: Kit;
  private readonly beds = new Map<BedKind, Bed>();
  private closing: { bed: Bed; releaseAt: number }[] = [];
  private input: MixerInput = { sources: [], hour: 12, allowed: true, fallback: true };
  private disposed = false;
  private nextRetune = 0;
  // The sum of every bed (a unity gain; the layer's loudness is set outside, on the engine's
  // ambience bus)
  readonly bus: GainNode;

  constructor(options: AmbienceEngineOptions) {
    const { ctx, destination, seed = 1 } = options;
    this.bus = ctx.createGain();
    this.bus.connect(destination);
    const offline =
      typeof OfflineAudioContext !== 'undefined' && ctx instanceof OfflineAudioContext;
    const rng = options.rng ?? mulberry32(seed);
    const bank = new NoiseBank(ctx, seed);
    this.kit = {
      ctx,
      bank,
      controls: new ControlHub(ctx, bank, rng),
      rng,
      live: options.live ?? !offline,
    };
  }

  set(input: Partial<MixerInput>): void {
    this.input = { ...this.input, ...input };
  }

  get inputs(): MixerInput {
    return this.input;
  }

  setSources(sources: readonly AmbientSource[]): void {
    this.input = { ...this.input, sources };
  }

  warmSteps(): (() => void)[] {
    const bank = this.kit.bank;
    return [
      () => bank.noise('pink', 'a'),
      () => bank.noise('pink', 'b'),
      () => bank.noise('white', 'a'),
      () => bank.noise('white', 'b'),
      () => bank.control('mid'),
      () => bank.control('slow'),
      () => bank.control('fast'),
      () => bank.control('gust'),
      () => bank.control('flutter'),
      () => bank.control('crackle'),
    ].map((step) => () => void step());
  }

  /** Move the mix `dtSec` forward, start and stop beds to match */
  update(now: number, dtSec: number): MixFrame {
    const frame = this.mixer.step(this.input, dtSec);
    if (this.disposed) return frame;
    for (const kind of BED_KINDS) {
      const f = frame[kind];
      let bed = this.beds.get(kind);
      if (f.active && !bed) {
        bed = createBed(kind, this.kit, this.bus);
        bed.open(now + 0.02);
        this.beds.set(kind, bed);
      }
      if (!bed) continue;
      if (!f.active) {
        bed.close(now);
        this.beds.delete(kind);
        this.closing.push({ bed, releaseAt: now + RELEASE_AFTER_S });
        continue;
      }
      bed.setLevel(f.gain, now);
      bed.setPan(f.pan, now);
      bed.schedule({ from: now, to: now + LOOKAHEAD_S, presence: f.want, hour: this.input.hour });
    }
    // the shared slow signals pick new speeds every so often, and stop when the last bed has gone
    if (now >= this.nextRetune) {
      this.kit.controls.retune(now);
      this.nextRetune = now + range(this.kit.rng, 18, 30);
    }
    if (this.closing.length > 0) {
      const keep: typeof this.closing = [];
      for (const c of this.closing) {
        if (c.releaseAt <= now) c.bed.release();
        else keep.push(c);
      }
      this.closing = keep;
    }
    if (
      this.kit.live &&
      this.beds.size === 0 &&
      this.closing.length === 0 &&
      this.kit.controls.count > 0
    ) {
      this.kit.controls.stop(now); // the last bed has gone: the shared control sources go with it
    }
    return frame;
  }

  stats(): AmbienceStats {
    let nodes = 0;
    let sources = 0;
    for (const bed of [...this.beds.values(), ...this.closing.map((c) => c.bed)]) {
      nodes += bed.nodeCount;
      sources += bed.sourceCount;
    }
    return {
      beds: [...this.beds.keys()],
      nodes,
      sources: sources + this.kit.controls.count,
      bufferBytes: this.kit.bank.bytes,
    };
  }

  get running(): boolean {
    return this.beds.size > 0;
  }

  // Anything still running, fading or waiting to be let go: the caller must keep updating until
  // this is false.
  get busy(): boolean {
    return this.beds.size > 0 || this.closing.length > 0 || this.mixer.anyActive;
  }

  dispose(now: number): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const bed of this.beds.values()) {
      bed.close(now);
      this.closing.push({ bed, releaseAt: now });
    }
    this.beds.clear();
    for (const c of this.closing) c.bed.release();
    this.closing = [];
    if (this.kit.live) this.kit.controls.stop(now);
    try {
      this.bus.disconnect();
    } catch {
      // already gone
    }
  }
}
