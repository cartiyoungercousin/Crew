// Wires the audio engine to the app

import type { AgentStateLite } from '@shared/agent';
import type { AgentEvent } from '@shared/events';
import type { Handoff, HandoffStatus } from '@shared/handoff';
import { SETTING_DEFAULTS, type SettingsValues } from '@shared/settings';
import { assetLoader } from '../../shared/assets/AssetLoader';
import { agentStore } from '../../shared/agentStore';
import { handoffStore } from '../../shared/handoffStore';
import { beansStore } from '../../shared/beans/beansStore';
import { comboRate, type GainPlan } from '../../shared/beans/gains';
import { settingsStore } from '../../shared/settingsStore';
import { AudioEngine } from './AudioEngine';
import { parseAudioConfig, type AudioConfig } from './audioConfig';
import {
  diff,
  emptySnapshot,
  loopSources,
  nextLoopDelayMs,
  snapAgent,
  type AgentSnap,
  type AudioSnapshot,
  type Cue,
} from './audioTriggers';
import { Limiter } from './limiter';
import { MoodMachine, musicAllowed, sfxAllowed, type MoodFrame, type OfficeSummary } from './mood';
import { MusicDirector } from './MusicDirector';
import { musicLibraryStore } from './musicLibraryStore';
import { publishMusicView, registerMusicCommands, type MusicBlock } from './musicControl';
import { DEFAULT_MUSIC_OPTIONS, parseTrackLabels, type TrackLabel } from './musicPlan';
import { AmbienceController } from './ambience/AmbienceController';
import { ambienceAllowed, type AmbienceLevels } from './ambience/mixer';
import { SfxPlayer, type PlayOptions, type SfxContext } from './sfx';
import { applyWarmKit, audioBufferMaker, WarmSynth } from './warm/kit';

export type UiSound =
  | 'hover'
  | 'press'
  | 'toggle'
  | 'toggleOn'
  | 'toggleOff'
  | 'panelOpen'
  | 'panelClose'
  | 'alarmRing'
  | 'ring'
  | 'coin'
  | 'rankUp'
  | 'previewDone'
  | 'previewApproval'
  | 'previewError'
  | 'previewCoins'
  | 'previewAmbience';

/** A UI sound the active style has no event for plays this one instead */
const SOUND_ALIAS: Partial<Record<UiSound, string>> = { toggleOn: 'toggle', toggleOff: 'toggle' };
/** What each preview plays: the events a real done / approval / error plays together */
const PREVIEW_EVENTS: Partial<Record<UiSound, readonly string[]>> = {
  previewDone: ['doneChime', 'stingerDone'],
  previewApproval: ['approvalKnock', 'stingerApproval'],
  previewError: ['errorThud', 'stingerError'],
};
// The rank-up chime: four clinks of the Warm kit's reward scale, rising and resolving on the
// ringing top note.
const RANK_CHIME_STEPS = [0, 2, 3, 5] as const;
const RANK_CHIME_GAP_MS = 150;
const PREVIEW_COIN_STEPS = 6;
const PREVIEW_COIN_GAP_MS = 170;

// Run a callback when the page is idle (a made sound's render goes through this, so it never costs
// a frame)
function whenIdle(callback: () => void): void {
  if (typeof window.requestIdleCallback === 'function') {
    window.requestIdleCallback(() => callback(), { timeout: 400 });
  } else {
    window.setTimeout(callback, 0);
  }
}

export interface StartAudioOptions {
  getScreenX: (agentId: string) => number | null;
  // True while desk mode is on (overlay up, office hidden): effects only unless
  // audio.musicInDeskMode.
  isDeskMode: () => boolean;
  // Optional: is this character walking right now? Enables footsteps and the chair creak on
  // sitting.
  isWalking?: (agentId: string) => boolean;
  isWindowHidden?: () => boolean;
}

export interface AudioHandle {
  stop(): void;
  playUi(name: UiSound): void;
  playScene(event: string, gain: number): void;
}

/** one line of the dev trace (only recorded when `trace` is passed) */
export interface TraceEntry {
  t: number;
  kind: 'cue' | 'mood' | 'music' | 'policy' | 'sfx';
  detail: string;
}

export interface AudioSystemDeps {
  trace?: (entry: TraceEntry) => void;
  /** Test seams */
  rng?: () => number;
  hour?: () => number;
  now?: () => number;
}

const AUDIO_CONFIG_URL = 'crew-asset://audio/audio.json';
const LOOP_TICK_MS = 100;
const MOOD_TICK_EVERY = 5; // loop ticks per mood tick (about every 500 ms)
const AMBIENCE_TICK_EVERY = 2; // and per ambience tick (about every 200 ms)
// Cues in the first moments after start belong to the load of existing agents, not to new events.
const PRIME_MS = 1500;

/** the settings the ambience rules read */
function ambienceLevelsOf(s: SettingsValues): AmbienceLevels {
  return {
    master: s['audio.master'],
    ambience: s['audio.ambience'],
    ambienceOn: s['audio.ambienceOn'],
    muted: s['audio.muted'],
    musicInDeskMode: s['audio.musicInDeskMode'],
  };
}

function levelsOf(s: SettingsValues) {
  return {
    master: s['audio.master'],
    music: s['audio.music'],
    sfx: s['audio.sfx'],
    voice: s['audio.voice'],
    muted: s['audio.muted'],
    musicInDeskMode: s['audio.musicInDeskMode'],
  };
}

export class AudioSystem {
  readonly engine: AudioEngine;
  readonly machine: MoodMachine;
  readonly limiter = new Limiter();
  director: MusicDirector | null = null;
  ambience: AmbienceController | null = null;
  sfx: SfxPlayer | null = null;
  synth: WarmSynth | null = null;
  config: AudioConfig | null = null;
  private trackLabels: Record<string, TrackLabel> = {};
  private appliedStyle: SettingsValues['audio.soundStyle'] = SETTING_DEFAULTS['audio.soundStyle'];

  private settings: SettingsValues = { ...SETTING_DEFAULTS };
  private snapshot: AudioSnapshot = emptySnapshot();
  private hidden = typeof document !== 'undefined' && document.visibilityState === 'hidden';
  private locked = false;
  private desk = false;
  private faded = false;
  private lastFrame: MoodFrame | null = null;
  private stopped = false;
  private readonly startedAt: number;
  private readonly cleanups: (() => void)[] = [];
  private readonly loopDue = new Map<string, number>();
  private readonly coinTimers = new Set<number>();
  private loopTicks = 0;
  private readonly rng: () => number;
  private readonly now: () => number;
  private readonly hour: () => number;

  constructor(
    private readonly options: StartAudioOptions,
    private readonly deps: AudioSystemDeps = {},
  ) {
    this.rng = deps.rng ?? Math.random;
    this.now = deps.now ?? (() => performance.now());
    this.hour = deps.hour ?? (() => new Date().getHours());
    this.startedAt = this.now();
    this.engine = new AudioEngine();
    this.machine = new MoodMachine();
  }

  private trace(kind: TraceEntry['kind'], detail: string): void {
    this.deps.trace?.({ t: Math.round(this.now()), kind, detail });
  }

  async start(): Promise<void> {
    const engine = this.engine;
    engine.installGestureResume();

    settingsStore.start();
    agentStore.start();
    handoffStore.start();

    this.settings = settingsStore.getAll();
    this.cleanups.push(
      settingsStore.subscribeChanges((s) => {
        this.settings = s;
        this.applySettings();
      }),
    );

    // Baseline: what is in the stores now makes no sound.
    this.snapshot = this.snapshotNow();
    this.cleanups.push(
      agentStore.subscribeEvents((agent, event) => this.onAgent(agent, event)),
      agentStore.subscribeRemovals((id) => this.onRemoved(id)),
      handoffStore.subscribeChanges((list) => this.onHandoffs(list)),
    );

    // Beans: one coin clink per bean landing in the jar, the pitch climbing inside a combo
    beansStore.startArrivals();
    this.cleanups.push(beansStore.subscribeArrivals((plan) => this.onBeansArrived(plan)));

    const onVisibility = () => this.pollHidden();
    document.addEventListener('visibilitychange', onVisibility);
    this.cleanups.push(() => document.removeEventListener('visibilitychange', onVisibility));
    if (typeof window.crew?.onSystemLockChanged === 'function') {
      this.cleanups.push(
        window.crew.onSystemLockChanged((locked) => {
          this.locked = locked;
          this.applyPolicy();
        }),
      );
    }

    this.ambience = new AmbienceController({
      host: {
        ctx: engine.ctx,
        input: engine.ambienceInput,
        get isRunning() {
          return engine.isRunning;
        },
        onRunning: (listener) => engine.onRunning(listener),
      },
      hour: () => this.ambienceHour(),
      rng: this.rng,
      idle: whenIdle,
      trace: (message) => this.trace('policy', message),
    });

    const timer = window.setInterval(() => this.loopTick(), LOOP_TICK_MS);
    this.cleanups.push(() => window.clearInterval(timer));
    this.applySettings();

    const config = await this.loadConfig();
    if (this.stopped) return;
    this.config = config;
    if (!config) {
      console.warn('[crew] audio.json unavailable: sound is off');
      return;
    }
    const ctx = engine.ctx as unknown as SfxContext;
    this.synth = new WarmSynth(audioBufferMaker(engine.ctx));
    this.appliedStyle = this.settings['audio.soundStyle'];
    this.sfx = new SfxPlayer({
      ctx,
      destination: engine.sfxInput,
      config: this.sfxConfig(config),
      synth: this.synth,
      idle: whenIdle,
      limiter: this.limiter,
      fetchBytes: async (id) => {
        const url = await assetLoader.audioUrl(id);
        if (!url) return null;
        const response = await fetch(url);
        return response.ok ? response.arrayBuffer() : null;
      },
      getScreenX: this.options.getScreenX,
      rng: this.rng,
      now: this.now,
    });
    this.director = new MusicDirector({
      engine,
      getConfig: () => this.config ?? config,
      resolveUrl: (id) => assetLoader.audioUrl(id),
      rng: this.rng,
      onTrace: (m) => this.trace('music', m),
      onChange: () => this.publishMusic(),
    });
    this.cleanups.push(engine.onRunning(() => this.director?.kick()));
    this.startMusicOptions();
    void this.sfx.preload();
    this.applyPolicy();
  }

  private async loadConfig(): Promise<AudioConfig | null> {
    try {
      const response = await fetch(AUDIO_CONFIG_URL);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const json: unknown = await response.json();
      this.trackLabels = parseTrackLabels(json);
      return parseAudioConfig(json);
    } catch (error) {
      console.warn('[crew] could not load audio.json', error);
      return null;
    }
  }

  stop(): void {
    if (this.stopped) return;
    this.stopped = true;
    for (const cleanup of this.cleanups.splice(0)) cleanup();
    for (const timer of this.coinTimers) window.clearTimeout(timer);
    this.coinTimers.clear();
    this.director?.stop();
    this.ambience?.stop();
    this.engine.dispose();
  }

  private sfxConfig(config: AudioConfig): AudioConfig {
    return this.settings['audio.soundStyle'] === 'warm' ? applyWarmKit(config) : config;
  }

  playUi(name: UiSound): void {
    // a purchase in the house: one coin clink (the sound the jar makes), not a UI tick
    if (name === 'coin') this.playCoin(0);
    else if (name === 'previewAmbience') this.previewAmbience();
    else if (name === 'previewCoins') this.previewCoins();
    else if (name === 'rankUp') this.rankChime();
    else if (PREVIEW_EVENTS[name]) this.preview(PREVIEW_EVENTS[name]!);
    else this.play(!this.sfx || this.sfx.hasEvent(name) ? name : (SOUND_ALIAS[name] ?? name));
  }

  private preview(events: readonly string[]): void {
    void this.engine.resume().then(() => {
      for (const event of events) this.play(event);
    });
  }

  previewAmbience(): void {
    void this.engine.resume().then(() => {
      if (this.stopped) return;
      this.ambience?.setPreviewAllowed(this.ambiencePreviewAllowed());
      this.ambience?.preview();
    });
  }

  private ambiencePreviewAllowed(): boolean {
    const s = this.settings;
    return !s['audio.muted'] && s['audio.master'] > 0 && s['audio.ambience'] > 0;
  }

  private ambienceHour(): number {
    if (this.deps.hour) return this.deps.hour();
    const now = new Date();
    return now.getHours() + now.getMinutes() / 60;
  }

  private rankChime(): void {
    RANK_CHIME_STEPS.forEach((step, i) => {
      const timer = window.setTimeout(() => {
        this.coinTimers.delete(timer);
        this.playCoin(step);
      }, i * RANK_CHIME_GAP_MS);
      this.coinTimers.add(timer);
    });
  }

  /** The Beans combo as a run of clinks up the scale */
  private previewCoins(): void {
    void this.engine.resume().then(() => {
      for (let step = 0; step < PREVIEW_COIN_STEPS; step++) {
        const timer = window.setTimeout(() => {
          this.coinTimers.delete(timer);
          this.playCoin(step);
        }, step * PREVIEW_COIN_GAP_MS);
        this.coinTimers.add(timer);
      }
    });
  }

  private onBeansArrived(plan: GainPlan): void {
    for (const sprite of plan.sprites) {
      if (!sprite.sound) continue;
      const timer = window.setTimeout(() => {
        this.coinTimers.delete(timer);
        this.playCoin(sprite.step);
      }, sprite.landMs);
      this.coinTimers.add(timer);
    }
  }

  // One coin clink at a combo step (0 = natural pitch, then up a pentatonic scale).
  playCoin(step: number): void {
    if (this.stopped || !this.sfx || this.engine.isSilenced) return;
    if (!sfxAllowed(levelsOf(this.settings))) return;
    this.trace('cue', `coin step ${step}`);
    // Classic raises the pitch of the clink (rateScale)
    this.sfx.play('coin', { rateScale: comboRate(step), step });
  }

  play(event: string, agentId?: string, gainScale?: number): void {
    if (this.stopped || !this.sfx || this.engine.isSilenced) return;
    if (!sfxAllowed(levelsOf(this.settings))) return;
    // a stinger (done, approval, error) steps the ambience back for a moment so the cue is clear
    if (event.startsWith('stinger') || this.config?.events[event]?.kind === 'stinger') {
      this.engine.duckForStinger();
    }
    const options: PlayOptions = {};
    if (agentId !== undefined) options.agentId = agentId;
    if (gainScale !== undefined) options.gainScale = gainScale;
    this.sfx.play(event, options);
  }

  // A lifecycle moment's sound (office/moments): an existing effect, softer; nothing plays while
  // muted
  playScene(event: string, gain: number): void {
    if (!this.sfx?.hasEvent(event)) return;
    this.play(event, undefined, Math.max(0, Math.min(1, gain)));
  }

  private applySettings(): void {
    const s = this.settings;
    this.engine.setLevels({
      master: s['audio.master'],
      music: s['audio.music'],
      sfx: s['audio.sfx'],
      voice: s['audio.voice'],
      ambience: s['audio.ambience'],
      muted: s['audio.muted'],
    });
    // a new sound style: swap the event set (made and decoded buffers stay cached) and warm up what
    // it needs
    if (this.sfx && this.config && s['audio.soundStyle'] !== this.appliedStyle) {
      this.appliedStyle = s['audio.soundStyle'];
      this.sfx.setConfig(this.sfxConfig(this.config));
      void this.sfx.preload();
      this.trace('policy', `sound style: ${this.appliedStyle}`);
    }
    this.applyPolicy();
    this.applyMusicOptions();
  }

  private startMusicOptions(): void {
    const director = this.director;
    if (!director) return;
    director.setTrackLabels(this.trackLabels);
    this.applyMusicOptions();
    const pushSongs = (): void => {
      director.setMySongs(musicLibraryStore.getSnapshot().tracks);
    };
    musicLibraryStore.start();
    pushSongs();
    this.cleanups.push(musicLibraryStore.subscribe(pushSongs));
    this.cleanups.push(
      registerMusicCommands({
        toggle: () => this.toggleMusic(),
        next: () => void director.skip(1),
        previous: () => void director.skip(-1),
      }),
    );
    this.publishMusic();
  }

  private applyMusicOptions(): void {
    const s = this.settings;
    this.director?.setMusicOptions({
      ...DEFAULT_MUSIC_OPTIONS,
      source: s['music.source'],
      includeMine: s['music.mixIncludesMine'],
      shuffle: s['music.myShuffle'],
      asIs: s['music.myAsIs'],
      moodTracks: s['music.moodTracks'],
    });
    this.publishMusic();
  }

  /** The transport's play / pause. With the source off it turns the Crew mix on instead. */
  private toggleMusic(): void {
    const director = this.director;
    if (!director) return;
    if (this.settings['music.source'] === 'off') {
      director.setUserPaused(false);
      void settingsStore.set('music.source', 'mix');
      return;
    }
    director.setUserPaused(!director.nowPlaying().paused);
  }

  // Tell the toolbar controls and the card what is playing and why it might not be heard.
  private publishMusic(): void {
    const director = this.director;
    if (!director || this.stopped) return;
    const s = this.settings;
    let blocked: MusicBlock = null;
    if (s['audio.muted']) blocked = 'muted';
    else if (s['audio.master'] <= 0 || s['audio.music'] <= 0) blocked = 'volume';
    else if (!musicAllowed(levelsOf(s), this.desk)) blocked = 'desk';
    const builtIn = Object.keys(this.config?.tracks ?? {}).map((key) => ({
      key,
      title: this.trackLabels[key]?.title ?? key,
    }));
    publishMusicView({ ready: true, blocked, builtIn, now: director.nowPlaying() });
  }

  // Music on or off, fade on or off: from settings, desk mode, hidden window and screen lock.
  private applyPolicy(): void {
    const s = this.settings;
    const desk = this.options.isDeskMode();
    const deskChanged = desk !== this.desk;
    this.desk = desk;
    // Hidden only counts when the user is not working from the desk-mode strip.
    const faded = s['audio.pauseWhenHidden'] && ((this.hidden && !desk) || this.locked);
    if (faded !== this.faded) {
      this.faded = faded;
      this.trace('policy', faded ? 'fade out (hidden or locked)' : 'fade in');
    }
    this.engine.setFaded(faded);
    const wantMusic = musicAllowed(levelsOf(s), desk) && !faded;
    if (deskChanged)
      this.trace('policy', desk ? 'desk mode: effects only' : 'office: music allowed');
    this.director?.setEnabled(wantMusic);
    // the ambience follows the scenery
    this.ambience?.setAllowed(ambienceAllowed(ambienceLevelsOf(s), desk) && !faded);
    this.ambience?.setPreviewAllowed(this.ambiencePreviewAllowed());
  }

  private snapshotNow(): AudioSnapshot {
    const agents = new Map<string, AgentSnap>();
    for (const a of agentStore.getAll()) agents.set(a.config.id, this.snap(a));
    const handoffs = new Map<string, HandoffStatus>();
    for (const h of handoffStore.getAll()) handoffs.set(h.id, h.status);
    return { agents, handoffs };
  }

  private snap(agent: AgentStateLite): AgentSnap {
    const walking = this.options.isWalking ? this.options.isWalking(agent.config.id) : null;
    return snapAgent(agent, walking);
  }

  private onAgent(agent: AgentStateLite, event: AgentEvent | null): void {
    const agents = new Map(this.snapshot.agents);
    agents.set(agent.config.id, this.snap(agent));
    this.advance({ agents, handoffs: this.snapshot.handoffs }, event);
  }

  private onRemoved(agentId: string): void {
    const agents = new Map(this.snapshot.agents);
    agents.delete(agentId);
    this.advance({ agents, handoffs: this.snapshot.handoffs }, null);
  }

  private onHandoffs(list: readonly Handoff[]): void {
    const handoffs = new Map<string, HandoffStatus>();
    for (const h of list) handoffs.set(h.id, h.status);
    this.advance({ agents: this.snapshot.agents, handoffs }, null);
  }

  private advance(next: AudioSnapshot, event: AgentEvent | null): void {
    const cues = diff(this.snapshot, next, event);
    this.snapshot = next;
    if (this.now() - this.startedAt < PRIME_MS) return;
    for (const cue of cues) this.handleCue(cue);
    if (cues.some((c) => c.type === 'attention')) this.moodTick(); // the dip should be immediate
  }

  private handleCue(cue: Cue): void {
    if (cue.type === 'play') {
      if (cue.event !== 'streamPop')
        this.trace('cue', `${cue.event}${cue.agentId ? ` (${cue.agentId.slice(0, 6)})` : ''}`);
      this.play(cue.event, cue.agentId);
    } else {
      this.trace('cue', `attention ${cue.on ? 'on (music dips 4 dB)' : 'off'}`);
    }
  }

  private summary(): OfficeSummary {
    let working = 0;
    let pending = 0;
    for (const a of this.snapshot.agents.values()) {
      pending += a.approvals.length;
      // Mid-turn counts as working even while waiting for an approval
      if (a.busy) working++;
    }
    return { agents: this.snapshot.agents.size, working, pendingApprovals: pending };
  }

  private moodTick(): void {
    const frame = this.machine.update(this.summary(), this.hour(), this.now());
    const last = this.lastFrame;
    this.lastFrame = frame;
    if (!last || last.playlist !== frame.playlist || last.busy !== frame.busy) {
      this.trace(
        'mood',
        `${frame.playlist}${frame.busy ? ' (busy)' : ''} working=${frame.working} night=${frame.night}`,
      );
    }
    if (!last || last.attentive !== frame.attentive) {
      this.trace('mood', frame.attentive ? 'attentive dip on' : 'attentive dip off');
    }
    this.engine.setAttentive(frame.attentive);
    this.engine.setMusicEnergy(frame.energy);
    this.director?.setTarget({
      playlist: frame.playlist,
      busy: frame.busy,
      working: frame.working,
      night: frame.night,
    });
  }

  private pollHidden(): void {
    const hidden =
      document.visibilityState === 'hidden' || (this.options.isWindowHidden?.() ?? false);
    if (hidden === this.hidden) return;
    this.hidden = hidden;
    this.applyPolicy();
  }

  private loopTick(): void {
    if (this.stopped) return;
    this.loopTicks++;
    // Walking is not carried by the stores: refresh it from the office when a provider exists
    if (this.options.isWalking) this.refreshWalking();
    if (this.loopTicks % AMBIENCE_TICK_EVERY === 0) this.ambience?.tick();
    if (this.loopTicks % MOOD_TICK_EVERY === 0) {
      this.pollHidden();
      this.applyPolicy(); // picks up desk mode flipping, which has no event of its own
      this.moodTick();
      this.director?.tick();
      this.publishMusic(); // desk mode flipping changes whether the music can be heard
    }
    const nowMs = this.now();
    const active = new Set<string>();
    for (const source of loopSources(this.snapshot)) {
      const key = `${source.agentId}:${source.kind}`;
      active.add(key);
      const due = this.loopDue.get(key);
      if (due === undefined) {
        this.loopDue.set(key, nowMs + this.rng() * 150); // a short, random head start per source
      } else if (nowMs >= due) {
        this.play(source.kind, source.agentId);
        this.loopDue.set(key, nowMs + nextLoopDelayMs(source.kind, this.rng));
      }
    }
    for (const key of this.loopDue.keys()) if (!active.has(key)) this.loopDue.delete(key);
  }

  private refreshWalking(): void {
    const provider = this.options.isWalking;
    if (!provider) return;
    let agents: Map<string, AgentSnap> | null = null;
    for (const [id, snap] of this.snapshot.agents) {
      const walking = provider(id);
      if (walking !== snap.walking) {
        agents ??= new Map(this.snapshot.agents);
        agents.set(id, { ...snap, walking });
      }
    }
    if (agents) this.advance({ agents, handoffs: this.snapshot.handoffs }, null);
  }
}
