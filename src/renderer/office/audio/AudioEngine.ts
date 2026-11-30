import { clamp, dbToGain, sliderGain } from './audioConfig';
import {
  AMBIENCE_ATTENTIVE_DIP_DB,
  AMBIENCE_BUS_DB,
  AMBIENCE_STINGER_DUCK_DB,
  AMBIENCE_VOICE_DUCK,
  STINGER_DUCK_ATTACK_TC,
  STINGER_DUCK_HOLD_S,
  STINGER_DUCK_RELEASE_TC,
} from './ambience/levels';

export interface EngineLevels {
  master: number;
  music: number;
  sfx: number;
  voice: number;
  ambience: number;
  muted: boolean;
}

export const ATTENTIVE_DIP_DB = -4;
export const VOICE_DUCK_MUSIC = 0.3;
export const VOICE_DUCK_SFX = 0.5;
const TC_LEVEL = 0.06;
const TC_DUCK_ATTACK = 0.08;
const TC_DUCK_RELEASE = 0.45;
const TC_ATTENTIVE = 0.5;
const TC_FADE = 0.35;
/** The energy dial nudges the music level between these (idle muffled and quiet, busy fuller) */
export const ENERGY_LEVEL_DB = { min: -2, max: 1.5 } as const;
export const SFX_TONE_HZ = 4200;

export class AudioEngine {
  readonly ctx: AudioContext;
  readonly master: GainNode;
  readonly fade: GainNode;
  readonly musicFilter: BiquadFilterNode;
  readonly musicLevel: GainNode;
  readonly musicDuck: GainNode;
  readonly sfxTone: BiquadFilterNode;
  readonly sfxLevel: GainNode;
  readonly sfxDuck: GainNode;
  readonly voiceLevel: GainNode;
  readonly ambienceLevel: GainNode;
  readonly ambienceDuck: GainNode;

  private levels: EngineLevels = {
    master: 1,
    music: 1,
    sfx: 1,
    voice: 1,
    ambience: 1,
    muted: false,
  };
  private energy = 0;
  private attentive = false;
  private voiceDucked = false;
  private faded = false;
  private stingerDucked = false;
  private stingerTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly runningListeners = new Set<() => void>();
  private removeGestureListeners: (() => void) | null = null;

  constructor(ctx?: AudioContext) {
    this.ctx = ctx ?? new AudioContext({ latencyHint: 'playback' });
    const c = this.ctx;
    this.master = c.createGain();
    this.fade = c.createGain();
    this.musicFilter = c.createBiquadFilter();
    this.musicFilter.type = 'lowpass';
    this.musicFilter.frequency.value = 1800;
    this.musicFilter.Q.value = 0.5;
    this.musicLevel = c.createGain();
    this.musicDuck = c.createGain();
    this.sfxTone = c.createBiquadFilter();
    this.sfxTone.type = 'lowpass';
    this.sfxTone.frequency.value = SFX_TONE_HZ;
    this.sfxTone.Q.value = 0.5;
    this.sfxLevel = c.createGain();
    this.sfxDuck = c.createGain();
    this.voiceLevel = c.createGain();
    this.ambienceLevel = c.createGain();
    this.ambienceDuck = c.createGain();

    this.musicFilter.connect(this.musicLevel);
    this.musicLevel.connect(this.musicDuck);
    this.musicDuck.connect(this.master);
    this.sfxTone.connect(this.sfxLevel);
    this.sfxLevel.connect(this.sfxDuck);
    this.sfxDuck.connect(this.master);
    this.voiceLevel.connect(this.master);
    this.ambienceLevel.connect(this.ambienceDuck);
    this.ambienceDuck.connect(this.master);
    this.master.connect(this.fade);
    this.fade.connect(c.destination);

    this.apply(true);
    c.addEventListener('statechange', () => {
      if (c.state === 'running') for (const cb of this.runningListeners) cb();
    });
  }

  // Where music decks connect (the energy filter).
  get musicInput(): AudioNode {
    return this.musicFilter;
  }

  get sfxInput(): AudioNode {
    return this.sfxTone;
  }

  get ambienceInput(): AudioNode {
    return this.ambienceLevel;
  }

  get voiceInput(): AudioNode {
    return this.voiceLevel;
  }

  get isRunning(): boolean {
    return this.ctx.state === 'running';
  }

  /** True while nothing can be heard (faded out for hidden / locked, or muted) */
  get isSilenced(): boolean {
    return this.faded || this.levels.muted;
  }

  private ramp(param: AudioParam, value: number, timeConstant: number, immediate = false): void {
    const t = this.ctx.currentTime;
    param.cancelScheduledValues(t);
    if (immediate) param.setValueAtTime(value, t);
    else param.setTargetAtTime(value, t, timeConstant);
  }

  private apply(immediate = false): void {
    const { master, music, sfx, voice, ambience, muted } = this.levels;
    const lift = dbToGain(
      ENERGY_LEVEL_DB.min + (ENERGY_LEVEL_DB.max - ENERGY_LEVEL_DB.min) * this.energy,
    );
    this.ramp(this.master.gain, muted ? 0 : sliderGain(master), TC_LEVEL, immediate);
    this.ramp(this.musicLevel.gain, sliderGain(music) * lift, TC_LEVEL, immediate);
    this.ramp(this.sfxLevel.gain, sliderGain(sfx), TC_LEVEL, immediate);
    this.ramp(this.voiceLevel.gain, sliderGain(voice), TC_LEVEL, immediate);
    this.ramp(
      this.ambienceLevel.gain,
      sliderGain(ambience) * dbToGain(AMBIENCE_BUS_DB),
      TC_LEVEL,
      immediate,
    );
    this.applyDucks(immediate);
    this.ramp(this.fade.gain, this.faded ? 0 : 1, TC_FADE, immediate);
  }

  private applyDucks(immediate = false): void {
    const musicTarget =
      (this.attentive ? dbToGain(ATTENTIVE_DIP_DB) : 1) * (this.voiceDucked ? VOICE_DUCK_MUSIC : 1);
    const sfxTarget = this.voiceDucked ? VOICE_DUCK_SFX : 1;
    const tcMusic = this.voiceDucked
      ? TC_DUCK_ATTACK
      : this.attentive
        ? TC_ATTENTIVE
        : TC_DUCK_RELEASE;
    this.ramp(this.musicDuck.gain, musicTarget, tcMusic, immediate);
    this.ramp(
      this.sfxDuck.gain,
      sfxTarget,
      this.voiceDucked ? TC_DUCK_ATTACK : TC_DUCK_RELEASE,
      immediate,
    );
    // the ambience dips with the music (an approval waits), under a stinger for a moment, and under
    // a voice
    const ambienceTarget =
      (this.attentive ? dbToGain(AMBIENCE_ATTENTIVE_DIP_DB) : 1) *
      (this.stingerDucked ? dbToGain(AMBIENCE_STINGER_DUCK_DB) : 1) *
      (this.voiceDucked ? AMBIENCE_VOICE_DUCK : 1);
    const tcAmbience =
      this.stingerDucked || this.voiceDucked
        ? Math.min(STINGER_DUCK_ATTACK_TC, TC_DUCK_ATTACK)
        : this.attentive
          ? TC_ATTENTIVE
          : STINGER_DUCK_RELEASE_TC;
    this.ramp(this.ambienceDuck.gain, ambienceTarget, tcAmbience, immediate);
  }

  /** apply the user's sliders and the mute switch */
  setLevels(levels: EngineLevels): void {
    this.levels = { ...levels };
    this.apply();
  }

  getLevels(): EngineLevels {
    return { ...this.levels };
  }

  // The "energy" low-pass cutoff in Hz; glides there over about 3 time constants.
  setMusicCutoff(hz: number, timeConstant = 1.2): void {
    this.ramp(this.musicFilter.frequency, clamp(hz, 200, 20000), timeConstant);
  }

  setMusicEnergy(energy: number): void {
    const next = clamp(energy, 0, 1);
    if (next === this.energy) return;
    this.energy = next;
    this.apply();
  }

  // Dip the music while an approval is waiting. Quiet, never an alarm.
  setAttentive(on: boolean): void {
    if (on === this.attentive) return;
    this.attentive = on;
    this.applyDucks();
  }

  duckForStinger(): void {
    if (this.stingerTimer !== null) clearTimeout(this.stingerTimer);
    if (!this.stingerDucked) {
      this.stingerDucked = true;
      this.applyDucks();
    }
    this.stingerTimer = setTimeout(() => {
      this.stingerTimer = null;
      this.stingerDucked = false;
      this.applyDucks();
    }, STINGER_DUCK_HOLD_S * 1000);
  }

  duckForVoice(on: boolean): void {
    if (on === this.voiceDucked) return;
    this.voiceDucked = on;
    this.applyDucks();
  }

  setFaded(faded: boolean): void {
    if (faded === this.faded) return;
    this.faded = faded;
    this.ramp(this.fade.gain, faded ? 0 : 1, TC_FADE);
  }

  onRunning(listener: () => void): () => void {
    this.runningListeners.add(listener);
    return () => this.runningListeners.delete(listener);
  }

  resume(): Promise<void> {
    return this.ctx.state === 'running'
      ? Promise.resolve()
      : this.ctx.resume().catch(() => undefined);
  }

  installGestureResume(target: Window = window): void {
    if (this.removeGestureListeners || this.ctx.state === 'running') return;
    const events = ['pointerdown', 'keydown', 'touchstart'] as const;
    const handler = () => {
      void this.resume().then(() => {
        if (this.ctx.state === 'running') this.removeGestureListeners?.();
      });
    };
    for (const name of events) target.addEventListener(name, handler, { capture: true });
    this.removeGestureListeners = () => {
      for (const name of events) target.removeEventListener(name, handler, { capture: true });
      this.removeGestureListeners = null;
    };
  }

  dispose(): void {
    if (this.stingerTimer !== null) clearTimeout(this.stingerTimer);
    this.removeGestureListeners?.();
    this.runningListeners.clear();
    void this.ctx.close().catch(() => undefined);
  }
}
