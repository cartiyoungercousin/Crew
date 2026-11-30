import {
  CONTROL_RATE,
  CONTROL_SECONDS,
  NOISE_SECONDS,
  controlSignal,
  pinkNoise,
  primeLength,
  whiteNoise,
  type ControlKind,
} from './noise';
import { range, type Rng } from './rng';

export type NoiseColor = 'white' | 'pink';
export type NoiseVariant = 'a' | 'b';

export const DRIFT_DEPTH = 0.07;
/** Seconds between new random speeds for the noise sources of a bed */
export const DRIFT_EVERY_S: readonly [number, number] = [2.5, 5];
export const DRIFT_TC_S = 2.5;

export class NoiseBank {
  private readonly cache = new Map<string, AudioBuffer>();
  private totalBytes = 0;

  constructor(
    private readonly ctx: BaseAudioContext,
    private readonly seed = 1,
  ) {}

  private build(
    key: string,
    channels: 1 | 2,
    sampleRate: number,
    data: () => Float32Array,
  ): AudioBuffer {
    const hit = this.cache.get(key);
    if (hit) return hit;
    const samples = data();
    const buffer = this.ctx.createBuffer(channels, samples.length, sampleRate);
    buffer.getChannelData(0).set(samples);
    if (channels === 2) {
      // the right channel is the same noise started 41 % of the way round
      const right = new Float32Array(samples.length);
      const k = Math.floor(samples.length * 0.41);
      right.set(samples.subarray(k), 0);
      right.set(samples.subarray(0, k), samples.length - k);
      buffer.getChannelData(1).set(right);
    }
    this.totalBytes += samples.length * channels * 4;
    this.cache.set(key, buffer);
    return buffer;
  }

  private noiseData(
    color: NoiseColor,
    variant: NoiseVariant,
  ): { which: keyof typeof NOISE_SECONDS; sr: number; make: () => Float32Array } {
    // pink noise is only ever used under a few kHz
    const sr = color === 'pink' ? Math.round(this.ctx.sampleRate / 2) : this.ctx.sampleRate;
    const which = `${color}${variant.toUpperCase()}` as keyof typeof NOISE_SECONDS;
    const length = primeLength(NOISE_SECONDS[which], sr);
    const seed = this.seed * 7919 + (color === 'white' ? 11 : 23) + (variant === 'a' ? 0 : 101);
    return {
      which,
      sr,
      make: () => (color === 'white' ? whiteNoise(length, seed) : pinkNoise(length, seed)),
    };
  }

  noise(color: NoiseColor, variant: NoiseVariant): AudioBuffer {
    const { which, sr, make } = this.noiseData(color, variant);
    return this.build(which, 2, sr, make);
  }

  noiseMono(color: NoiseColor, variant: NoiseVariant): AudioBuffer {
    const { which, sr, make } = this.noiseData(color, variant);
    return this.build(`${which}-mono`, 1, sr, make);
  }

  control(kind: ControlKind): AudioBuffer {
    const seed = this.seed * 104729 + kind.length * 31 + kind.charCodeAt(0);
    return this.build(`control-${kind}`, 1, CONTROL_RATE, () =>
      controlSignal(kind, CONTROL_SECONDS[kind], seed),
    );
  }

  get bytes(): number {
    return this.totalBytes;
  }
}

export class ControlHub {
  private readonly pools = new Map<
    ControlKind,
    { sources: AudioBufferSourceNode[]; next: number }
  >();

  constructor(
    private readonly ctx: BaseAudioContext,
    private readonly bank: NoiseBank,
    private readonly rng: Rng,
  ) {}

  tap(kind: ControlKind, at: number): AudioBufferSourceNode {
    let pool = this.pools.get(kind);
    if (!pool) {
      pool = { sources: [], next: 0 };
      this.pools.set(kind, pool);
    }
    if (pool.sources.length < 2) {
      const buffer = this.bank.control(kind);
      const src = this.ctx.createBufferSource();
      src.buffer = buffer;
      src.loop = true;
      src.playbackRate.value = range(this.rng, 0.85, 1.15);
      src.start(at, this.rng() * buffer.duration);
      pool.sources.push(src);
      return src;
    }
    return pool.sources[pool.next++ % 2]!;
  }

  // Give every source a new speed (0.8 to 1.25 of as made) so the slow movements never settle into
  // a pattern
  retune(at: number): void {
    for (const pool of this.pools.values()) {
      for (const src of pool.sources)
        src.playbackRate.setTargetAtTime(range(this.rng, 0.8, 1.25), at, 6);
    }
  }

  get count(): number {
    let n = 0;
    for (const pool of this.pools.values()) n += pool.sources.length;
    return n;
  }

  /** Stop and let go of every source (a new tap makes new ones) */
  stop(at: number): void {
    for (const pool of this.pools.values()) {
      for (const src of pool.sources) {
        try {
          src.stop(at);
          src.disconnect();
        } catch {
          // already stopped
        }
      }
    }
    this.pools.clear();
  }
}

export interface Kit {
  ctx: BaseAudioContext;
  bank: NoiseBank;
  controls: ControlHub;
  rng: Rng;
  live: boolean;
}

export class Bag {
  private readonly sources: AudioScheduledSourceNode[] = [];
  private readonly nodes: AudioNode[] = [];
  private readonly offsets = new Map<AudioScheduledSourceNode, number>();
  private readonly noiseSources: AudioBufferSourceNode[] = [];
  private readonly taps: { source: AudioNode; gain: GainNode }[] = [];
  private started = false;
  private stopped = false;
  at = 0;

  constructor(readonly kit: Kit) {}

  get ctx(): BaseAudioContext {
    return this.kit.ctx;
  }

  private track<T extends AudioNode>(node: T): T {
    this.nodes.push(node);
    return node;
  }

  gain(value = 1): GainNode {
    const g = this.track(this.ctx.createGain());
    g.gain.value = value;
    return g;
  }

  biquad(type: BiquadFilterType, frequency: number, q = 0.707, gain = 0): BiquadFilterNode {
    const f = this.track(this.ctx.createBiquadFilter());
    f.type = type;
    f.frequency.value = frequency;
    f.Q.value = q;
    f.gain.value = gain;
    return f;
  }

  panner(pan = 0): StereoPannerNode {
    const p = this.track(this.ctx.createStereoPanner());
    p.pan.value = pan;
    return p;
  }

  merger(channels = 2): ChannelMergerNode {
    return this.track(this.ctx.createChannelMerger(channels));
  }

  delay(seconds: number, max = 1): DelayNode {
    const d = this.track(this.ctx.createDelay(max));
    d.delayTime.value = seconds;
    return d;
  }

  noise(
    color: NoiseColor,
    variant: NoiseVariant,
    opts: { wander?: boolean; offsetFrac?: number; mono?: boolean } = {},
  ): AudioBufferSourceNode {
    const { wander = true, offsetFrac, mono = false } = opts;
    const buffer = mono
      ? this.kit.bank.noiseMono(color, variant)
      : this.kit.bank.noise(color, variant);
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    this.sources.push(src);
    this.nodes.push(src);
    this.offsets.set(src, (offsetFrac ?? this.kit.rng()) * buffer.duration);
    if (wander) this.noiseSources.push(src);
    return src;
  }

  wander(at: number, immediate = false): void {
    for (const src of this.noiseSources) {
      const rate = 1 + range(this.kit.rng, -DRIFT_DEPTH, DRIFT_DEPTH);
      if (immediate) src.playbackRate.setValueAtTime(rate, at);
      else src.playbackRate.setTargetAtTime(rate, at, DRIFT_TC_S);
    }
  }

  tap(kind: ControlKind): AudioBufferSourceNode {
    return this.kit.controls.tap(kind, this.at);
  }

  modulate(param: AudioParam, kind: ControlKind, depth: number): GainNode {
    return this.feed(this.tap(kind), param, depth);
  }

  feed(source: AudioNode, param: AudioParam, depth: number): GainNode {
    const g = this.gain(depth);
    source.connect(g);
    g.connect(param);
    this.taps.push({ source, gain: g });
    return g;
  }

  osc(type: OscillatorType = 'sine', frequency = 440): OscillatorNode {
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.value = frequency;
    this.sources.push(o);
    this.nodes.push(o);
    return o;
  }

  start(at: number): void {
    if (this.started) return;
    this.started = true;
    for (const src of this.sources) {
      const offset = this.offsets.get(src);
      if (offset === undefined) src.start(at);
      else (src as AudioBufferSourceNode).start(at, offset);
    }
    this.wander(at, true);
  }

  stop(at: number): void {
    if (this.stopped) return;
    this.stopped = true;
    for (const src of this.sources) {
      try {
        src.stop(at);
      } catch {
        // never started, or already stopped
      }
    }
  }

  // Let everything go (call after `stop`): cut from the shared control sources first, then
  // disconnect every node
  release(): void {
    for (const { source, gain } of this.taps) {
      try {
        source.disconnect(gain);
      } catch {
        // already disconnected
      }
    }
    this.taps.length = 0;
    for (const node of this.nodes) {
      try {
        node.disconnect();
      } catch {
        // already disconnected
      }
    }
    this.nodes.length = 0;
    this.sources.length = 0;
    this.noiseSources.length = 0;
  }

  get nodeCount(): number {
    return this.nodes.length;
  }
  get sourceCount(): number {
    return this.sources.length;
  }
}
