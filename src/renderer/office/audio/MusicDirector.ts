// Streams the music and moves between tracks

import { musicTrackUrl } from '@shared/music/types';
import {
  clamp,
  crossfadeSeconds,
  cutoffFor,
  dbToGain,
  type AudioConfig,
  type MoodTrack,
} from './audioConfig';
import { BUSY_WORKING, type PlaylistMood } from './mood';
import {
  allKeys,
  DEFAULT_MUSIC_OPTIONS,
  effectiveSource,
  entryAnywhere,
  isMyKey,
  myEntry,
  myIdOf,
  nextInOrder,
  poolEntries,
  builtInEntries,
  skipCandidates,
  type MusicOptions,
  type MySong,
  type TrackLabel,
} from './musicPlan';
import { ShuffleQueue, type Rng } from './playlist';

export interface DirectorTarget {
  playlist: PlaylistMood;
  /** The committed busy tier from the mood machine (2+ working) */
  busy: boolean;
  working: number;
  night: boolean;
}

export interface MusicEngine {
  readonly ctx: AudioContext;
  readonly musicInput: AudioNode;
  setMusicCutoff(hz: number, timeConstant?: number): void;
}

export interface DirectorOptions {
  engine: MusicEngine;
  getConfig: () => AudioConfig;
  resolveUrl: (id: string) => Promise<string | null>;
  rng?: Rng;
  createAudio?: () => HTMLAudioElement;
  onTrace?: (message: string) => void;
  onChange?: () => void;
}

export interface NowPlaying {
  key: string | null;
  title: string | null;
  artist: string | null;
  origin: 'crew' | 'mine' | null;
  playing: boolean;
  paused: boolean;
  canPrevious: boolean;
  canNext: boolean;
  /** What actually plays: a source of "mine" with no songs reads "mix" */
  source: MusicOptions['source'];
}

interface Deck {
  audio: HTMLAudioElement;
  trim: GainNode;
  fade: GainNode;
  entry: MoodTrack | null;
  trackKey: string | null;
}

const CURVE_POINTS = 96;
const FADE_IN_FIRST_SEC = 2.5;
const MAX_HISTORY = 30;

// Equal-power curve: sin(x) in, cos(x) out, scaled to start where the gain currently is.
export function equalPowerCurve(direction: 'in' | 'out', scale = 1): Float32Array {
  const curve = new Float32Array(CURVE_POINTS);
  for (let i = 0; i < CURVE_POINTS; i++) {
    const x = (i / (CURVE_POINTS - 1)) * (Math.PI / 2);
    curve[i] = (direction === 'in' ? Math.sin(x) : Math.cos(x)) * scale;
  }
  return curve;
}

export class MusicDirector {
  private decks: Deck[] = [];
  private current: Deck | null = null;
  private target: DirectorTarget | null = null;
  /** Music allowed by the settings and the window (muted, volume 0, desk mode, hidden) */
  private policyEnabled = true;
  /** The user pressed pause on the transport */
  private userPaused = false;
  private wasActive = true;
  private options: MusicOptions = DEFAULT_MUSIC_OPTIONS;
  private songs: MySong[] = [];
  private labels: Record<string, TrackLabel> = {};
  // A skip chose a track the mood would not (the other built-in track): it stays until the mood
  // changes
  private pin: { key: string; moodKey: string } | null = null;
  private history: string[] = [];
  private readonly bad = new Set<string>();
  private pendingSkip: 1 | -1 | null = null;
  private crossfading = false;
  private lastTrackKey: string | null = null;
  private readonly queues = new Map<string, ShuffleQueue<string>>();
  private readonly rng: Rng;
  private pauseTimer: ReturnType<typeof setTimeout> | null = null;
  private blockedUntil = 0;

  constructor(private readonly o: DirectorOptions) {
    this.rng = o.rng ?? Math.random;
  }

  private trace(message: string): void {
    this.o.onTrace?.(message);
  }

  /** Debug snapshot */
  get state(): {
    track: string | null;
    playing: boolean;
    crossfading: boolean;
    enabled: boolean;
    time: number;
  } {
    const c = this.current;
    return {
      track: c?.trackKey ?? null,
      playing: !!c && !c.audio.paused,
      crossfading: this.crossfading,
      enabled: this.active,
      time: c?.audio.currentTime ?? 0,
    };
  }

  private ensureDecks(): Deck[] {
    if (this.decks.length > 0) return this.decks;
    const { ctx, musicInput } = this.o.engine;
    for (let i = 0; i < 2; i++) {
      const audio = this.o.createAudio?.() ?? new Audio();
      audio.crossOrigin = 'anonymous'; // the asset protocol sends CORS headers; Web Audio needs them
      audio.preload = 'auto';
      const source = ctx.createMediaElementSource(audio);
      const trim = ctx.createGain();
      const fade = ctx.createGain();
      fade.gain.value = 0;
      source.connect(trim);
      trim.connect(fade);
      fade.connect(musicInput);
      const deck: Deck = { audio, trim, fade, entry: null, trackKey: null };
      audio.addEventListener('ended', () => this.onEnded(deck));
      audio.addEventListener('error', () => this.onUnreadable(deck));
      this.decks.push(deck);
    }
    return this.decks;
  }

  /** The playlist or mood or working count changed. Cheap; call as often as you like. */
  setTarget(target: DirectorTarget): void {
    this.target = target;
    this.reconcile();
  }

  setEnabled(enabled: boolean): void {
    this.policyEnabled = enabled;
    this.applyActive();
  }

  private get active(): boolean {
    return this.policyEnabled && !this.userPaused && this.options.source !== 'off';
  }

  private changed(): void {
    this.o.onChange?.();
  }

  private applyActive(): void {
    const active = this.active;
    if (active === this.wasActive) return;
    this.wasActive = active;
    this.changed();
    if (this.pauseTimer) clearTimeout(this.pauseTimer);
    this.pauseTimer = null;
    if (!active) {
      for (const deck of this.decks) this.fadeTo(deck, 'out', 0.8);
      // Stop streaming once it is silent; nothing is decoded in the background
      this.pauseTimer = setTimeout(() => {
        for (const deck of this.decks) deck.audio.pause();
        this.pauseTimer = null;
      }, 1000);
      this.trace('music paused');
    } else {
      this.trace('music resumed');
      this.kick();
    }
  }

  kick(): void {
    if (!this.active) return;
    const deck = this.current;
    if (deck) {
      if (deck.audio.paused && !deck.audio.ended) this.playDeck(deck);
      this.fadeTo(deck, 'in', FADE_IN_FIRST_SEC);
    }
    this.reconcile();
  }

  tick(): void {
    const deck = this.current;
    if (!deck || !this.active || this.crossfading || !this.target) return;
    const { duration, currentTime } = deck.audio;
    if (!Number.isFinite(duration) || duration <= 0) return;
    if (duration - currentTime <= crossfadeSeconds(this.o.getConfig()) + 0.3) {
      this.advance('track ending');
    }
  }

  stop(): void {
    if (this.pauseTimer) clearTimeout(this.pauseTimer);
    for (const deck of this.decks) {
      deck.audio.pause();
      deck.audio.removeAttribute('src');
      deck.audio.load();
    }
    this.decks = [];
    this.current = null;
  }

  setMusicOptions(options: MusicOptions): void {
    const before = this.options;
    if (JSON.stringify(before) === JSON.stringify(options)) return;
    this.options = options;
    if (before.source !== options.source || before.includeMine !== options.includeMine) {
      this.history = [];
    }
    this.pin = null;
    this.applyActive();
    this.changed();
    this.reconcile();
  }

  // The songs of the user's folder (the library). Songs that went away stop being played.
  setMySongs(songs: readonly MySong[]): void {
    this.songs = [...songs];
    this.bad.clear();
    this.history = this.history.filter((k) => !isMyKey(k) || songs.some((s) => s.id === myIdOf(k)));
    this.changed();
    this.reconcile();
  }

  // Titles and artists of the built-in tracks (audio.json).
  setTrackLabels(labels: Record<string, TrackLabel>): void {
    this.labels = labels;
    this.changed();
  }

  // Pause or resume from the transport (separate from mute and from the source being off).
  setUserPaused(paused: boolean): void {
    if (paused === this.userPaused) return;
    this.userPaused = paused;
    this.applyActive();
    this.changed();
  }

  nowPlaying(): NowPlaying {
    const key = this.current?.trackKey ?? null;
    const label = key === null ? null : this.labelFor(key);
    const source = effectiveSource(this.options, this.songs.length);
    return {
      key,
      title: label?.title ?? null,
      artist: label?.artist ?? null,
      origin: key === null ? null : isMyKey(key) ? 'mine' : 'crew',
      playing: this.policyEnabled && !this.userPaused && source !== 'off',
      paused: this.userPaused,
      canPrevious: key !== null,
      canNext: key !== null && this.countSkipTargets(key) > 0,
      source,
    };
  }

  private labelFor(key: string): TrackLabel {
    if (isMyKey(key)) {
      const song = this.songs.find((s) => s.id === myIdOf(key));
      return { title: song?.title ?? 'A song of yours', artist: song?.artist ?? null };
    }
    return this.labels[key] ?? { title: key, artist: null };
  }

  private moodKey(): string {
    const t = this.target;
    return t ? `${t.playlist}:${t.busy ? 'busy' : 'solo'}:${t.night ? 'night' : 'day'}` : '';
  }

  // How many other tracks a skip could go to from `key`.
  private countSkipTargets(key: string): number {
    const pool = this.entries().map((e) => e.track);
    return skipCandidates(pool, this.everyKey(), key).keys.length;
  }

  private everyKey(): string[] {
    return allKeys(this.o.getConfig(), this.options, this.songs).filter((k) => !this.bad.has(k));
  }

  private entryForKey(key: string): MoodTrack | null {
    const pooled = this.entries().find((e) => e.track === key);
    if (pooled) return pooled;
    if (isMyKey(key)) {
      const song = this.songs.find((s) => s.id === myIdOf(key));
      return song ? myEntry(song, this.options, this.moodBuiltIn()) : null;
    }
    return entryAnywhere(this.o.getConfig(), key);
  }

  private moodBuiltIn(): MoodTrack[] {
    const t = this.target;
    if (!t) return [];
    const tierWorking = t.busy ? Math.max(t.working, BUSY_WORKING) : 1;
    return builtInEntries(
      this.o.getConfig(),
      t.playlist,
      { working: tierWorking, night: t.night },
      this.options.moodTracks,
    );
  }

  skip(direction: 1 | -1, queued = false): boolean {
    const from = this.current;
    if (!this.target || !from?.trackKey) return false;
    if (this.crossfading) {
      this.pendingSkip = direction;
      return true;
    }
    if (this.userPaused) this.setUserPaused(false); // skipping while paused plays the other track
    if (direction === -1) {
      const key = this.history[this.history.length - 1];
      const entry = key !== undefined ? this.entryForKey(key) : null;
      // (a Previous pressed during a crossfade means "go back", not "restart the track that was
      // only just reached")
      if ((!queued && from.audio.currentTime > 4) || !entry) {
        from.audio.currentTime = 0;
        this.trace('music restart (previous)');
        return true;
      }
      this.history.pop();
      void this.crossfade(from, entry, 'previous', false);
      return true;
    }

    const entries = this.entries();
    const pool = entries.map((e) => e.track);
    const { keys, outsideMood } = skipCandidates(pool, this.everyKey(), from.trackKey);
    if (keys.length === 0) return false;
    const key =
      effectiveSource(this.options, this.songs.length) === 'mine' && !this.options.shuffle
        ? nextInOrder(pool, from.trackKey)
        : this.queueForKeys(keys).next(from.trackKey);
    const entry =
      key === undefined ? null : (entries.find((e) => e.track === key) ?? this.entryForKey(key));
    if (!key || !entry) return false;
    this.pin = outsideMood ? { key, moodKey: this.moodKey() } : null;
    void this.crossfade(from, entry, 'skip');
    return true;
  }

  private entries(): MoodTrack[] {
    const t = this.target;
    if (!t) return [];
    const tierWorking = t.busy ? Math.max(t.working, BUSY_WORKING) : 1;
    const pool = poolEntries(
      this.o.getConfig(),
      t.playlist,
      { working: tierWorking, night: t.night },
      this.options,
      this.songs,
    );
    const ok = pool.filter((e) => !this.bad.has(e.track));
    return ok.length > 0 ? ok : pool;
  }

  // Make what is playing match the target.
  private reconcile(): void {
    const t = this.target;
    if (!t || !this.active || this.o.engine.ctx.state !== 'running') return;
    if (performance.now() < this.blockedUntil) return;
    const entries = this.entries();
    if (entries.length === 0) return;

    const deck = this.current;
    if (!deck || !deck.trackKey) {
      void this.startFirst(entries);
      return;
    }
    if (this.pin && this.pin.moodKey !== this.moodKey()) this.pin = null;
    const pinned =
      this.pin && this.pin.key === deck.trackKey ? this.entryForKey(this.pin.key) : null;
    const keep = entries.find((e) => e.track === deck.trackKey) ?? pinned;
    if (keep) {
      this.retune(deck, keep, t.working);
    } else if (!this.crossfading) {
      this.advance('mood change');
    }
  }

  private retune(deck: Deck, entry: MoodTrack, working: number): void {
    const now = this.o.engine.ctx.currentTime;
    deck.entry = entry;
    deck.trim.gain.cancelScheduledValues(now);
    deck.trim.gain.setTargetAtTime(dbToGain(entry.gainDb), now, 1.2);
    if (deck.audio.playbackRate !== entry.rate) deck.audio.playbackRate = entry.rate;
    this.o.engine.setMusicCutoff(cutoffFor(entry.lowpassHz, working));
  }

  private queueForKeys(keys: string[]): ShuffleQueue<string> {
    const id = [...keys].sort().join('|');
    let queue = this.queues.get(id);
    if (!queue) {
      queue = new ShuffleQueue(keys, this.rng);
      this.queues.set(id, queue);
    }
    return queue;
  }

  private pickNext(entries: MoodTrack[]): MoodTrack | undefined {
    const keys = entries.map((e) => e.track);
    // The user's songs in file order (shuffle off) go one after the other; everything else is a
    // shuffled round.
    const inOrder =
      effectiveSource(this.options, this.songs.length) === 'mine' && !this.options.shuffle;
    const key = inOrder
      ? nextInOrder(keys, this.lastTrackKey)
      : this.queueForKeys(keys).next(this.lastTrackKey ?? undefined);
    return entries.find((e) => e.track === key);
  }

  private async startFirst(entries: MoodTrack[]): Promise<void> {
    if (this.crossfading) return;
    this.crossfading = true;
    const entry = this.pickNext(entries);
    try {
      if (!entry) return;
      const deck = this.ensureDecks()[0]!;
      if (!(await this.load(deck, entry))) return;
      this.applyEntry(deck, entry);
      this.playDeck(deck);
      this.fadeTo(deck, 'in', FADE_IN_FIRST_SEC);
      this.current = deck;
      this.lastTrackKey = entry.track;
      this.trace(`music start ${entry.track}`);
      this.changed();
    } finally {
      this.crossfading = false;
    }
  }

  private advance(reason: string): void {
    const entries = this.entries();
    const from = this.current;
    if (!from || entries.length === 0 || this.crossfading) return;
    this.pin = null;
    const entry = this.pickNext(entries);
    if (entry) void this.crossfade(from, entry, reason);
  }

  // `record`: remember the track left behind for Previous (not when going back to it).
  private async crossfade(
    from: Deck,
    entry: MoodTrack,
    reason: string,
    record = true,
  ): Promise<void> {
    this.crossfading = true;
    try {
      const to = this.ensureDecks().find((d) => d !== from)!;
      if (!(await this.load(to, entry))) return;
      const seconds = crossfadeSeconds(this.o.getConfig());
      this.applyEntry(to, entry);
      this.playDeck(to);
      this.fadeTo(to, 'in', seconds);
      this.fadeTo(from, 'out', seconds);
      this.current = to;
      this.lastTrackKey = entry.track;
      if (record && from.trackKey && from.trackKey !== entry.track) {
        this.history.push(from.trackKey);
        if (this.history.length > MAX_HISTORY) this.history.shift();
      }
      this.trace(`crossfade ${from.trackKey} -> ${entry.track} over ${seconds}s (${reason})`);
      this.changed();
      await new Promise((resolve) => setTimeout(resolve, seconds * 1000 + 150));
      if (from !== this.current) from.audio.pause();
    } finally {
      this.crossfading = false;
    }
    const again = this.pendingSkip;
    this.pendingSkip = null;
    if (again !== null && this.skip(again, true)) return; // a skip asked for while fading
    this.reconcile(); // the target may have moved on while we were fading
  }

  private onEnded(deck: Deck): void {
    if (deck !== this.current || this.crossfading || !this.active) return;
    this.advance('track ended');
  }

  private onUnreadable(deck: Deck): void {
    const key = deck.trackKey;
    if (!key || !deck.audio.getAttribute('src')) return;
    this.trace(`music ${key} could not be read`);
    this.bad.add(key);
    const pool = this.entries();
    if (pool.every((e) => this.bad.has(e.track))) this.blockedUntil = performance.now() + 15_000;
    this.changed();
    if (!this.crossfading) this.reconcile();
  }

  private async load(deck: Deck, entry: MoodTrack): Promise<boolean> {
    let url: string | null;
    if (isMyKey(entry.track)) {
      const id = myIdOf(entry.track);
      url = this.songs.some((s) => s.id === id) ? musicTrackUrl(id) : null;
    } else {
      const id = this.o.getConfig().tracks[entry.track];
      url = id ? await this.o.resolveUrl(id) : null;
    }
    if (!url) {
      this.trace(`music ${entry.track} unavailable`);
      this.blockedUntil = performance.now() + 15_000;
      return false;
    }
    deck.audio.src = url;
    deck.trackKey = entry.track;
    return true;
  }

  private applyEntry(deck: Deck, entry: MoodTrack): void {
    deck.entry = entry;
    const now = this.o.engine.ctx.currentTime;
    deck.trim.gain.cancelScheduledValues(now);
    deck.trim.gain.setValueAtTime(dbToGain(entry.gainDb), now);
    deck.audio.playbackRate = entry.rate;
    this.o.engine.setMusicCutoff(cutoffFor(entry.lowpassHz, this.target?.working ?? 0));
  }

  private playDeck(deck: Deck): void {
    deck.audio.play().catch((error: unknown) => {
      // Autoplay refused: the engine's running listener calls kick() after the first gesture
      this.trace(`play() blocked: ${error instanceof Error ? error.name : String(error)}`);
    });
  }

  private fadeTo(deck: Deck, direction: 'in' | 'out', seconds: number): void {
    const param = deck.fade.gain;
    const now = this.o.engine.ctx.currentTime;
    const start = clamp(param.value, 0, 1);
    param.cancelScheduledValues(now);
    if (direction === 'in') {
      param.setValueAtTime(start, now);
      // Curve from the current value up to 1: sin curve rescaled between start and 1
      const curve = equalPowerCurve('in');
      const scaled = Float32Array.from(curve, (v) => start + (1 - start) * v);
      param.setValueCurveAtTime(scaled, now, Math.max(0.05, seconds));
    } else {
      if (start <= 0.0001) {
        param.setValueAtTime(0, now);
        return;
      }
      param.setValueAtTime(start, now);
      param.setValueCurveAtTime(equalPowerCurve('out', start), now, Math.max(0.05, seconds));
    }
  }
}
