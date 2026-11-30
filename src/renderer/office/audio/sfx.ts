import { dbToGain, clamp, type AudioConfig, type SfxEventDef } from './audioConfig';
import type { BedGroup, Limiter } from './limiter';
import { VariationPicker, type Rng } from './playlist';

export const DEFAULT_PITCH_VARIANCE = 0.04;
export const MAX_PAN = 0.85;
// Gain at the very edge of the screen (1 in the middle).
export const EDGE_GAIN = 0.7;
const PRIORITY_EVENTS = new Set([
  'approvalKnock',
  'doneChime',
  'errorThud',
  'stingerApproval',
  'stingerDone',
  'stingerError',
  'handoffPaper',
  'handoffWhoosh',
]);
const BED_GROUP_BY_EVENT: Record<string, BedGroup> = {
  footstepWood: 'footstep',
  keyboard: 'typing',
};

export interface PlannedPlay {
  event: string;
  delayMs: number;
}

export function expandEvent(
  name: string,
  events: Readonly<Record<string, SfxEventDef>>,
  depth = 0,
): PlannedPlay[] {
  const def = events[name];
  if (!def || depth > 3) return [];
  const out: PlannedPlay[] = [];
  if (def.files.length > 0) {
    const count = def.repeat?.count ?? 1;
    const gap = def.repeat?.gapMs ?? 0;
    for (let i = 0; i < count; i++) out.push({ event: name, delayMs: i * gap });
  }
  for (const layer of def.layers ?? []) out.push(...expandEvent(layer, events, depth + 1));
  return out;
}

export function panFor(screenX: number | null): number {
  if (screenX === null || !Number.isFinite(screenX)) return 0;
  return clamp(screenX, -1, 1) * MAX_PAN;
}

export function distanceGain(screenX: number | null): number {
  if (screenX === null || !Number.isFinite(screenX)) return 1;
  const d = Math.abs(screenX);
  return d <= 1 ? 1 - (1 - EDGE_GAIN) * d : Math.max(0.4, EDGE_GAIN - 0.15 * (d - 1));
}

export interface ParamLike {
  value: number;
}
export interface NodeLike {
  connect(destination: unknown): unknown;
  disconnect(): void;
}
export interface BufferLike {
  duration: number;
}
export interface SourceLike extends NodeLike {
  buffer: unknown;
  playbackRate: ParamLike;
  onended: (() => void) | null;
  start(when?: number): void;
}
export interface GainLike extends NodeLike {
  gain: ParamLike;
}
export interface PannerLike extends NodeLike {
  pan: ParamLike;
}
export interface FilterLike extends NodeLike {
  type: string;
  frequency: ParamLike;
  Q: ParamLike;
}
export interface SfxContext {
  readonly currentTime: number;
  readonly state: string;
  createBufferSource(): SourceLike;
  createGain(): GainLike;
  createStereoPanner(): PannerLike;
  // Only used by events with `lowpassHz`.
  createBiquadFilter?(): FilterLike;
  decodeAudioData(data: ArrayBuffer): Promise<BufferLike>;
}

export interface SynthSource {
  // Is this id made by the source?
  owns(id: string): boolean;
  render(id: string): BufferLike | null;
}

export const SYNTH_SLICE_MS = 6;

export interface SfxOptions {
  ctx: SfxContext;
  /** Where sounds go (the engine's sfx bus) */
  destination: unknown;
  config: AudioConfig;
  limiter: Limiter;
  fetchBytes: (id: string) => Promise<ArrayBuffer | null>;
  synth?: SynthSource;
  idle?: (callback: () => void) => void;
  getScreenX?: (agentId: string) => number | null;
  rng?: Rng;
  /** Milliseconds, any monotonic clock */
  now?: () => number;
}

export interface PlayOptions {
  agentId?: string;
  /** Extra gain on top of the event's own (default 1) */
  gainScale?: number;
  rateScale?: number;
  step?: number;
}

export class SfxPlayer {
  private readonly cache = new Map<string, BufferLike | null>();
  private readonly loading = new Map<string, Promise<void>>();
  private readonly picker: VariationPicker;
  private readonly rng: Rng;
  private readonly now: () => number;
  private config: AudioConfig;
  // Made sounds waiting to be rendered in the idle slices.
  private readonly synthQueue: { id: string; done: () => void }[] = [];
  private pumping = false;
  /** Last file chosen per event (exposed for tests and the dev trace) */
  readonly lastFile = new Map<string, string>();

  constructor(private readonly o: SfxOptions) {
    this.rng = o.rng ?? Math.random;
    this.picker = new VariationPicker(this.rng);
    this.now = o.now ?? (() => performance.now());
    this.config = o.config;
  }

  setConfig(config: AudioConfig): void {
    this.config = config;
  }

  hasEvent(name: string): boolean {
    return name in this.config.events;
  }

  /** Start fetching and decoding every file of the given events (all events if omitted) */
  preload(events?: readonly string[]): Promise<void> {
    const names = events ?? Object.keys(this.config.events);
    const ids = new Set<string>();
    for (const name of names) for (const id of this.config.events[name]?.files ?? []) ids.add(id);
    return Promise.all([...ids].map((id) => this.load(id))).then(() => undefined);
  }

  private renderSynth(id: string): BufferLike | null {
    if (this.cache.has(id)) return this.cache.get(id) ?? null;
    let buffer: BufferLike | null;
    try {
      buffer = this.o.synth?.render(id) ?? null;
    } catch {
      buffer = null;
    }
    this.cache.set(id, buffer);
    return buffer;
  }

  private pump = (): void => {
    const start = this.now();
    while (this.synthQueue.length > 0 && this.now() - start < SYNTH_SLICE_MS) {
      const next = this.synthQueue.shift()!;
      this.renderSynth(next.id);
      next.done();
    }
    if (this.synthQueue.length > 0) (this.o.idle ?? ((cb) => void setTimeout(cb, 0)))(this.pump);
    else this.pumping = false;
  };

  private load(id: string): Promise<void> {
    let promise = this.loading.get(id);
    if (!promise && this.o.synth?.owns(id)) {
      promise = new Promise<void>((resolve) => this.synthQueue.push({ id, done: resolve }));
      this.loading.set(id, promise);
      if (!this.pumping) {
        this.pumping = true;
        (this.o.idle ?? ((cb) => void setTimeout(cb, 0)))(this.pump);
      }
      return promise;
    }
    if (!promise) {
      promise = this.o
        .fetchBytes(id)
        .then((bytes) => (bytes ? this.o.ctx.decodeAudioData(bytes) : null))
        .then((buffer) => void this.cache.set(id, buffer))
        .catch(() => void this.cache.set(id, null));
      this.loading.set(id, promise);
    }
    return promise;
  }

  isReady(id: string): boolean {
    return !!this.cache.get(id);
  }

  play(name: string, options: PlayOptions = {}): number {
    if (this.o.ctx.state !== 'running') return 0; // never queue sounds that would burst out later
    let started = 0;
    for (const planned of expandEvent(name, this.config.events)) {
      if (this.startVoice(planned, options)) started++;
    }
    return started;
  }

  private startVoice(planned: PlannedPlay, options: PlayOptions): boolean {
    const { ctx, limiter } = this.o;
    const def = this.config.events[planned.event];
    if (!def || def.files.length === 0) return false;
    const agentId = options.agentId;
    const group = BED_GROUP_BY_EVENT[planned.event];
    const minIntervalMs = def.maxPerSecond ? 1000 / def.maxPerSecond : 25;

    const decision = limiter.request(
      {
        key: `${planned.event}:${agentId ?? ''}`,
        event: planned.event,
        ...(agentId !== undefined ? { agentId } : {}),
        ...(group ? { group } : {}),
        minIntervalMs,
        priority: def.kind === 'stinger' || PRIORITY_EVENTS.has(planned.event),
      },
      this.now() + planned.delayMs,
    );
    if (!decision.play) return false;

    // a stepped event (the Warm coin) plays the note of the combo step; the others pick at random
    const index =
      def.stepped === true
        ? clamp(Math.floor(options.step ?? 0), 0, def.files.length - 1)
        : this.picker.next(planned.event, def.files.length);
    const fileId = def.files[index]!;
    let buffer = this.cache.get(fileId);
    // a made sound that has not had its idle slice yet is rendered now (a few ms), never skipped
    if (buffer === undefined && this.o.synth?.owns(fileId)) buffer = this.renderSynth(fileId);
    if (!buffer) {
      if (!this.loading.has(fileId)) void this.load(fileId); // not decoded yet: skip this one
      limiter.release();
      return false;
    }
    this.lastFile.set(planned.event, fileId);

    const x =
      decision.folded || agentId === undefined ? null : (this.o.getScreenX?.(agentId) ?? null);
    const variance = def.pitchVariance ?? DEFAULT_PITCH_VARIANCE;
    const rateScale = def.stepped === true ? 1 : (options.rateScale ?? 1);
    const rate = (def.rate ?? 1) * (1 + (this.rng() * 2 - 1) * variance) * rateScale;

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = rate;
    const gain = ctx.createGain();
    gain.gain.value =
      dbToGain(def.gainDb) * distanceGain(x) * decision.gainScale * (options.gainScale ?? 1);
    const panner = ctx.createStereoPanner();
    panner.pan.value = panFor(x);
    // recordings that are mostly hiss get a soft low-pass (the Warm style's paper and page flips)
    const tone = def.lowpassHz && ctx.createBiquadFilter ? ctx.createBiquadFilter() : null;
    if (tone) {
      tone.type = 'lowpass';
      tone.frequency.value = def.lowpassHz!;
      tone.Q.value = 0.5;
      source.connect(tone);
      tone.connect(gain);
    } else {
      source.connect(gain);
    }
    gain.connect(panner);
    panner.connect(this.o.destination);

    let released = false;
    const finish = () => {
      if (released) return;
      released = true;
      limiter.release();
      source.disconnect();
      tone?.disconnect();
      gain.disconnect();
      panner.disconnect();
    };
    source.onended = finish;
    // onended never fires if the context is suspended or closed: free the voice anyway
    setTimeout(finish, planned.delayMs + (buffer.duration / rate) * 1000 + 600);
    source.start(ctx.currentTime + planned.delayMs / 1000);
    return true;
  }
}
