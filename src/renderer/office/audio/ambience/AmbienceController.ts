import { AmbienceEngine } from './AmbienceEngine';
import { subscribeAmbient, type AmbientSource } from './ambientSources';
import type { BedKind, MixFrame } from './mixer';

export interface AmbienceHost {
  readonly ctx: BaseAudioContext;
  /** Where the layer's sum connects (the engine's ambience bus) */
  readonly input: AudioNode;
  readonly isRunning: boolean;
  onRunning(listener: () => void): () => void;
}

export const PREVIEW_SOURCES: readonly AmbientSource[] = [
  { kind: 'waterfall', level: 0.9, pan: -0.3 },
  { kind: 'wind', level: 0.22, pan: 0.35 },
  { kind: 'leaves', level: 0.25, pan: 0.45 },
  { kind: 'birds', level: 0.95, pan: 0.2 },
];
export const PREVIEW_HOUR = 9.5;
export const PREVIEW_SECONDS = 11;
// The mixer's glide runs this much faster during a preview
const PREVIEW_SPEED = 2.6;
const MAX_DT_S = 3;

export interface AmbienceControllerOptions {
  host: AmbienceHost;
  hour: () => number;
  now?: () => number;
  rng?: () => number;
  idle?: (callback: () => void) => void;
  subscribe?: typeof subscribeAmbient;
  trace?: (message: string) => void;
}

function defaultIdle(callback: () => void): void {
  if (typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function') {
    window.requestIdleCallback(() => callback(), { timeout: 600 });
  } else {
    setTimeout(callback, 0);
  }
}

export class AmbienceController {
  private engine: AmbienceEngine | null = null;
  private allowed = false;
  private previewAllowed = false;
  private previewUntil = 0;
  private published: readonly AmbientSource[] = [];
  private lastTickMs: number | null = null;
  private lastBeds = '';
  private stopped = false;
  private readonly cleanups: (() => void)[] = [];
  private readonly now: () => number;

  constructor(private readonly options: AmbienceControllerOptions) {
    this.now = options.now ?? (() => performance.now());
    this.cleanups.push(
      (options.subscribe ?? subscribeAmbient)((sources) => (this.published = sources)),
    );
    // a context that starts running (or runs again after a suspend) has not been ticked for a while
    this.cleanups.push(
      options.host.onRunning(() => {
        this.lastTickMs = this.now();
      }),
    );
  }

  setAllowed(allowed: boolean): void {
    this.allowed = allowed;
  }

  setPreviewAllowed(allowed: boolean): void {
    this.previewAllowed = allowed;
  }

  // Play the preview scene for `PREVIEW_SECONDS`.
  preview(): boolean {
    if (this.stopped || !this.previewAllowed) return false;
    this.previewUntil = this.now() + PREVIEW_SECONDS * 1000;
    this.options.trace?.('ambience preview');
    return true;
  }

  get previewing(): boolean {
    return this.now() < this.previewUntil;
  }

  private ensureEngine(): AmbienceEngine {
    if (this.engine) return this.engine;
    const { host, rng } = this.options;
    const engine = new AmbienceEngine({
      ctx: host.ctx,
      destination: host.input,
      ...(rng ? { rng } : {}),
    });
    this.engine = engine;
    // make the noise and control buffers one at a time in idle moments
    const steps = engine.warmSteps();
    const idle = this.options.idle ?? defaultIdle;
    const next = (i: number): void => {
      if (this.stopped || i >= steps.length) return;
      idle(() => {
        if (this.stopped) return;
        steps[i]!();
        next(i + 1);
      });
    };
    next(0);
    return engine;
  }

  tick(): void {
    if (this.stopped) return;
    const nowMs = this.now();
    const dt =
      this.lastTickMs === null
        ? 0.2
        : Math.min(MAX_DT_S, Math.max(0, (nowMs - this.lastTickMs) / 1000));
    this.lastTickMs = nowMs;
    const { host } = this.options;
    if (!host.isRunning) return;
    const previewing = nowMs < this.previewUntil;
    const wanted = this.allowed || previewing;
    if (!this.engine) {
      if (!wanted) return;
      this.ensureEngine();
    }
    const engine = this.engine!;
    if (!wanted && !engine.busy) return; // off and quiet: no work at all
    engine.set({
      sources: previewing ? PREVIEW_SOURCES : this.published,
      hour: previewing ? PREVIEW_HOUR : this.options.hour(),
      allowed: wanted,
      fallback: !previewing,
    });
    const frame = engine.update(host.ctx.currentTime, dt * (previewing ? PREVIEW_SPEED : 1));
    this.traceBeds(frame);
  }

  private traceBeds(frame: MixFrame): void {
    if (!this.options.trace) return;
    const beds = (Object.keys(frame) as BedKind[]).filter((k) => frame[k].active).join(',');
    if (beds === this.lastBeds) return;
    this.lastBeds = beds;
    this.options.trace(`ambience beds: ${beds || 'none'}`);
  }

  stats(): { beds: BedKind[]; nodes: number; sources: number; bufferBytes: number } | null {
    return this.engine ? this.engine.stats() : null;
  }

  stop(): void {
    if (this.stopped) return;
    this.stopped = true;
    for (const cleanup of this.cleanups.splice(0)) cleanup();
    this.engine?.dispose(this.options.host.ctx.currentTime);
    this.engine = null;
  }
}
