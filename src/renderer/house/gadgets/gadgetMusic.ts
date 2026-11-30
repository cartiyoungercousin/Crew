import { settingsStore } from '../../shared/settingsStore';
import { windowSilent } from '../../shared/windowSight';
import { sliderGain } from '../../office/audio/audioConfig';

export const JUKEBOX_STYLES = ['lofi', 'jazz', 'chip'] as const;
export type JukeboxStyle = (typeof JUKEBOX_STYLES)[number];

export const STYLE_NAMES: Record<JukeboxStyle, string> = {
  lofi: 'Lo-fi afternoon',
  jazz: 'Brushed jazz trio',
  chip: 'Pixel arcade',
};

const hz = (midi: number): number => 440 * 2 ** ((midi - 69) / 12);

const SONGS: Record<JukeboxStyle, { bpm: number; chords: number[][]; bass: number[][] }> = {
  lofi: {
    bpm: 76,
    chords: [
      [53, 57, 60, 64],
      [52, 55, 59, 62],
      [50, 53, 57, 60],
      [48, 52, 55, 59],
    ],
    bass: [[41], [40], [38], [36]],
  },
  jazz: {
    bpm: 118,
    chords: [
      [50, 53, 57, 60],
      [55, 59, 62, 65],
      [48, 52, 55, 59],
      [57, 61, 64, 67],
    ],
    // a walking line: four quarter notes a bar
    bass: [
      [38, 41, 45, 47],
      [43, 47, 50, 49],
      [36, 40, 43, 45],
      [45, 44, 43, 40],
    ],
  },
  chip: {
    bpm: 132,
    chords: [
      [60, 64, 67, 72],
      [57, 60, 64, 69],
      [53, 57, 60, 65],
      [55, 59, 62, 67],
    ],
    bass: [
      [36, 48, 36, 48],
      [33, 45, 33, 45],
      [29, 41, 29, 41],
      [31, 43, 31, 43],
    ],
  },
};

export class GadgetMusic {
  private ctx: AudioContext | null = null;
  private out: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private timer: number | null = null;
  private nextBar = 0;
  private bar = 0;
  private distance = 1;
  private quiet = false;
  style: JukeboxStyle | null = null;

  private level(): number {
    if (settingsStore.get('audio.muted')) return 0;
    return (
      sliderGain(settingsStore.get('audio.master')) * sliderGain(settingsStore.get('audio.music'))
    );
  }

  play(style: JukeboxStyle | null): void {
    if (style === null) {
      this.stop();
      return;
    }
    if (typeof AudioContext === 'undefined') return;
    try {
      this.ctx ??= new AudioContext({ latencyHint: 'playback' });
    } catch {
      return;
    }
    const ctx = this.ctx;
    if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
    if (!this.out) {
      this.out = ctx.createGain();
      this.out.gain.value = 0;
      const tone = ctx.createBiquadFilter();
      tone.type = 'lowpass';
      tone.frequency.value = 3200;
      this.out.connect(tone);
      tone.connect(ctx.destination);
    }
    if (!this.noise) {
      const n = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const d = n.getChannelData(0);
      let seed = 777;
      for (let i = 0; i < d.length; i++) {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        d[i] = (seed / 4294967296) * 2 - 1;
      }
      this.noise = n;
    }
    this.style = style;
    this.bar = 0;
    this.nextBar = ctx.currentTime + 0.1;
    this.applyGain();
    if (this.timer === null) this.timer = window.setInterval(() => this.schedule(), 200);
    this.schedule();
  }

  stop(): void {
    this.style = null;
    if (this.timer !== null) window.clearInterval(this.timer);
    this.timer = null;
    if (this.out && this.ctx) this.out.gain.setTargetAtTime(0, this.ctx.currentTime, 0.2);
  }

  setDistanceGain(k: number): void {
    this.distance = Math.max(0, Math.min(1, k));
    this.applyGain();
  }

  setQuiet(quiet: boolean): void {
    this.quiet = quiet;
    this.applyGain();
  }

  private applyGain(): void {
    if (!this.out || !this.ctx) return;
    const hidden = this.quiet || windowSilent();
    const g = this.style && !hidden ? this.level() * this.distance * 0.32 : 0;
    this.out.gain.setTargetAtTime(g, this.ctx.currentTime, 0.25);
  }

  private schedule(): void {
    const ctx = this.ctx;
    const out = this.out;
    const style = this.style;
    if (!ctx || !out || !style) return;
    this.applyGain();
    if (this.quiet) {
      this.nextBar = ctx.currentTime + 0.1;
      return;
    }
    const song = SONGS[style];
    const beat = 60 / song.bpm;
    while (this.nextBar < ctx.currentTime + 0.6) {
      const t = this.nextBar;
      const i = this.bar % 4;
      const chord = song.chords[i] as number[];
      const bass = song.bass[i] as number[];
      if (style === 'lofi') {
        for (const n of chord) this.pad(t, hz(n), beat * 3.6, 0.07);
        this.pluck(t, hz(bass[0] as number), beat * 2, 0.3, 'triangle');
        this.pluck(t + beat * 2.5, hz((bass[0] as number) + 7), beat, 0.18, 'triangle');
        for (let b = 0; b < 4; b++) {
          this.hat(t + b * beat + beat * 0.5, 0.05);
          if (b % 2 === 0) this.kick(t + b * beat, 0.35);
        }
      } else if (style === 'jazz') {
        // comping on 2 and the and of 3, a walking bass, swung ride
        for (const at of [beat, beat * 2.66])
          for (const n of chord) this.pluck(t + at, hz(n), beat * 0.6, 0.06, 'triangle');
        bass.forEach((n, k) => this.pluck(t + k * beat, hz(n), beat * 0.9, 0.3, 'sine'));
        for (let b = 0; b < 4; b++) {
          this.hat(t + b * beat, 0.05);
          if (b % 2 === 1) this.hat(t + b * beat + beat * 0.66, 0.04);
        }
      } else {
        // an arpeggio in sixteenths and a pulsing octave bass
        for (let s = 0; s < 16; s++)
          this.pluck(
            t + s * beat * 0.25,
            hz((chord[s % 4] as number) + 12),
            beat * 0.2,
            0.05,
            'square',
          );
        bass.forEach((n, k) => this.pluck(t + k * beat, hz(n + 12), beat * 0.45, 0.1, 'square'));
        for (let b = 0; b < 4; b++) this.hat(t + b * beat + beat * 0.5, 0.04);
      }
      this.nextBar += beat * 4;
      this.bar++;
    }
  }

  private pad(t: number, f: number, dur: number, amp: number): void {
    const ctx = this.ctx as AudioContext;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'triangle';
    o.frequency.value = f;
    o.detune.value = (Math.random() - 0.5) * 8;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(amp, t + 0.4);
    g.gain.linearRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    g.connect(this.out as GainNode);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  private pluck(t: number, f: number, dur: number, amp: number, type: OscillatorType): void {
    const ctx = this.ctx as AudioContext;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(amp, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    g.connect(this.out as GainNode);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  private hat(t: number, amp: number): void {
    const ctx = this.ctx as AudioContext;
    const s = ctx.createBufferSource();
    s.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = 'highpass';
    f.frequency.value = 7000;
    const g = ctx.createGain();
    g.gain.setValueAtTime(amp, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.06);
    s.connect(f);
    f.connect(g);
    g.connect(this.out as GainNode);
    s.start(t, Math.random() * 0.5);
    s.stop(t + 0.08);
  }

  private kick(t: number, amp: number): void {
    const ctx = this.ctx as AudioContext;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.setValueAtTime(110, t);
    o.frequency.exponentialRampToValueAtTime(45, t + 0.15);
    g.gain.setValueAtTime(amp, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
    o.connect(g);
    g.connect(this.out as GainNode);
    o.start(t);
    o.stop(t + 0.22);
  }

  dispose(): void {
    this.stop();
    const ctx = this.ctx;
    this.ctx = null;
    this.out = null;
    if (ctx) void ctx.close().catch(() => undefined);
  }
}
