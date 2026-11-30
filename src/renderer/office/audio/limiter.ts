export type BedGroup = 'footstep' | 'typing';

export const MAX_VOICES = 6;
export const STREAM_POP_MIN_MS = 120;
/** Sources that have not asked for this long stop counting towards the fold */
export const BED_ACTIVE_MS = 800;
export const BED_FOLD_AT = 3;
export const BED_GAIN_SCALE = 0.5;
export const BED_INTERVAL_MS: Record<BedGroup, number> = { footstep: 340, typing: 170 };
export const PRIORITY_EXTRA_VOICES = 2;

export interface LimiterOptions {
  maxVoices?: number;
  bedFoldAt?: number;
}

export interface PlayRequest {
  /** Rate-limit key, usually "event:agentId" */
  key: string;
  event?: string;
  agentId?: string;
  group?: BedGroup;
  minIntervalMs: number;
  priority?: boolean;
}

export interface Decision {
  play: boolean;
  /** Multiply the sound's gain by this (below 1 for a folded bed) */
  gainScale: number;
  folded: boolean;
  reason?: 'interval' | 'voices';
}

export class Limiter {
  private readonly maxVoices: number;
  private readonly bedFoldAt: number;
  private voices = 0;
  private readonly lastPlayed = new Map<string, number>();
  private readonly sources: Record<BedGroup, Map<string, number>> = {
    footstep: new Map(),
    typing: new Map(),
  };

  constructor(options: LimiterOptions = {}) {
    this.maxVoices = options.maxVoices ?? MAX_VOICES;
    this.bedFoldAt = options.bedFoldAt ?? BED_FOLD_AT;
  }

  /** Voices currently counted as playing */
  get active(): number {
    return this.voices;
  }

  activeSources(group: BedGroup, nowMs: number): number {
    const map = this.sources[group];
    for (const [id, last] of map) if (nowMs - last > BED_ACTIVE_MS) map.delete(id);
    return map.size;
  }

  // May this sound play? If yes the voice is counted until `release()` is called.
  request(req: PlayRequest, nowMs: number): Decision {
    let folded = false;
    let key = req.key;
    let minInterval = req.minIntervalMs;
    if (req.event === 'streamPop') minInterval = Math.max(minInterval, STREAM_POP_MIN_MS);

    if (req.group && req.agentId !== undefined) {
      this.sources[req.group].set(req.agentId, nowMs);
      if (this.activeSources(req.group, nowMs) >= this.bedFoldAt) {
        folded = true;
        key = `${req.group}:bed`;
        minInterval = Math.max(minInterval, BED_INTERVAL_MS[req.group]);
      }
    }

    const last = this.lastPlayed.get(key);
    if (last !== undefined && nowMs - last < minInterval) {
      return { play: false, gainScale: 1, folded, reason: 'interval' };
    }
    const cap = this.maxVoices + (req.priority ? PRIORITY_EXTRA_VOICES : 0);
    if (this.voices >= cap) return { play: false, gainScale: 1, folded, reason: 'voices' };

    this.lastPlayed.set(key, nowMs);
    this.voices += 1;
    return { play: true, gainScale: folded ? BED_GAIN_SCALE : 1, folded };
  }

  release(): void {
    this.voices = Math.max(0, this.voices - 1);
  }

  // Forget every rate-limit memory and voice (used when the engine restarts).
  reset(): void {
    this.voices = 0;
    this.lastPlayed.clear();
    this.sources.footstep.clear();
    this.sources.typing.clear();
  }
}
