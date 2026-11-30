// The record player's music (Crew House)

import { settingsStore } from '../../shared/settingsStore';
import { onWindowSilent, windowSilent } from '../../shared/windowSight';
import { sliderGain } from '../../office/audio/audioConfig';

const CHORDS: number[][] = [
  [174.61, 220.0, 261.63, 329.63], // Fmaj7
  [164.81, 196.0, 246.94, 293.66],
  [146.83, 174.61, 220.0, 261.63], // Dm7
  [130.81, 164.81, 196.0, 246.94], // Cmaj7
];
const BASS = [87.31, 82.41, 73.42, 65.41];
const BAR = (60 / 72) * 4;

export class RecordSound {
  private ctx: AudioContext | null = null;
  private out: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private crackle: AudioBufferSourceNode | null = null;
  private timer: number | null = null;
  private nextBar = 0;
  private bar = 0;
  private distanceGain = 1;
  private readonly unwatch = onWindowSilent(() => this.applyGain());
  private quiet = false;
  playing = false;

  private level(): number {
    if (settingsStore.get('audio.muted')) return 0;
    return (
      sliderGain(settingsStore.get('audio.master')) * sliderGain(settingsStore.get('audio.music'))
    );
  }

  start(): void {
    if (this.playing) return;
    if (typeof AudioContext === 'undefined') return;
    try {
      this.ctx ??= new AudioContext({ latencyHint: 'playback' });
    } catch {
      return;
    }
    const ctx = this.ctx;
    if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
    this.out = ctx.createGain();
    this.out.gain.value = 0;
    const tone = ctx.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.value = 2400;
    this.out.connect(tone);
    tone.connect(ctx.destination);
    if (!this.noise) {
      const n = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const d = n.getChannelData(0);
      let seed = 4242;
      for (let i = 0; i < d.length; i++) {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        const r = seed / 4294967296;
        // sparse pops over a faint hiss: the sound of a record
        d[i] = (r < 0.0009 ? (r * 2000 - 0.9) * 0.9 : (r - 0.5) * 0.02) as number;
      }
      this.noise = n;
    }
    const cr = ctx.createBufferSource();
    cr.buffer = this.noise;
    cr.loop = true;
    const crg = ctx.createGain();
    crg.gain.value = 0.35;
    cr.connect(crg);
    crg.connect(this.out);
    cr.start();
    this.crackle = cr;
    this.playing = true;
    this.bar = 0;
    this.nextBar = ctx.currentTime + 0.15;
    this.schedule();
    this.timer = window.setInterval(() => this.schedule(), 400);
  }

  stop(): void {
    if (!this.playing) return;
    this.playing = false;
    if (this.timer !== null) window.clearInterval(this.timer);
    this.timer = null;
    const ctx = this.ctx;
    const out = this.out;
    if (ctx && out) {
      out.gain.setTargetAtTime(0, ctx.currentTime, 0.15);
      const cr = this.crackle;
      window.setTimeout(() => {
        try {
          cr?.stop();
        } catch {
          // already stopped
        }
        out.disconnect();
      }, 900);
    }
    this.crackle = null;
    this.out = null;
  }

  setNearness(k: number): void {
    this.distanceGain = Math.max(0, Math.min(1, k));
    this.applyGain();
  }

  /** The house is not on screen: the record waits, silent, and goes on when the house shows again */
  setQuiet(quiet: boolean): void {
    this.quiet = quiet;
    this.applyGain();
  }

  private applyGain(): void {
    const ctx = this.ctx;
    if (!ctx || !this.out) return;
    const hidden = this.quiet || windowSilent();
    const goal = hidden ? 0 : this.level() * 0.32 * this.distanceGain;
    this.out.gain.setTargetAtTime(goal, ctx.currentTime, 0.2);
  }

  private schedule(): void {
    const ctx = this.ctx;
    const out = this.out;
    if (!ctx || !out || !this.playing) return;
    // (on the timer too: with the window minimized no frame calls setNearness, and the mute button
    // still counts)
    this.applyGain();
    if (this.quiet) {
      this.nextBar = ctx.currentTime + 0.15;
      return;
    }
    while (this.nextBar < ctx.currentTime + 1.2) {
      const t = this.nextBar;
      const i = this.bar % CHORDS.length;
      for (const f of CHORDS[i] as number[]) this.pad(ctx, out, f, t, BAR * 0.98);
      this.pluck(ctx, out, BASS[i] as number, t, 0.9);
      this.pluck(ctx, out, (BASS[i] as number) * 1.5, t + BAR / 2, 0.6);
      for (let b = 0; b < 8; b++) this.hat(ctx, out, t + (b * BAR) / 8, b % 2 ? 0.05 : 0.09);
      this.nextBar += BAR;
      this.bar++;
    }
  }

  private pad(ctx: AudioContext, out: AudioNode, f: number, t: number, dur: number): void {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'triangle';
    o.frequency.value = f;
    o.detune.value = (Math.random() - 0.5) * 8;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.07, t + 0.25);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    g.connect(out);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  private pluck(ctx: AudioContext, out: AudioNode, f: number, t: number, peak: number): void {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'sine';
    o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.22 * peak, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.9);
    o.connect(g);
    g.connect(out);
    o.start(t);
    o.stop(t + 1);
  }

  private hat(ctx: AudioContext, out: AudioNode, t: number, peak: number): void {
    if (!this.noise) return;
    const s = ctx.createBufferSource();
    s.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = 'highpass';
    f.frequency.value = 6000;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak * 6, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.06);
    s.connect(f);
    f.connect(g);
    g.connect(out);
    s.start(t, Math.random());
    s.stop(t + 0.08);
  }

  dispose(): void {
    this.unwatch();
    this.stop();
    const ctx = this.ctx;
    this.ctx = null;
    if (ctx) window.setTimeout(() => void ctx.close().catch(() => undefined), 1000);
  }
}
