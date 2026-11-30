// Sounds of the user's tools and the street (Crew House), made with Web Audio on the spot (no
// files)

import { settingsStore } from '../../shared/settingsStore';
import { sliderGain } from '../../office/audio/audioConfig';

export type ToySound =
  | 'equip'
  | 'shutter'
  | 'pour'
  | 'sparkle'
  | 'toss'
  | 'bounce'
  | 'click'
  | 'spray'
  | 'dig'
  | 'bonk'
  | 'thud'
  | 'boing'
  | 'fix'
  | 'hey'
  | 'splash';

interface Ctx {
  ctx: AudioContext;
  out: GainNode;
  noise: AudioBuffer;
}

export class ToySfx {
  private c: Ctx | null = null;
  private failed = false;
  // Sounds played (for the checks): name and when.
  readonly played: { name: ToySound; at: number }[] = [];

  private ensure(): Ctx | null {
    if (this.c) return this.c;
    if (this.failed || typeof AudioContext === 'undefined') return null;
    try {
      const ctx = new AudioContext({ latencyHint: 'interactive' });
      const out = ctx.createGain();
      out.connect(ctx.destination);
      const noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const d = noise.getChannelData(0);
      let seed = 12345;
      for (let i = 0; i < d.length; i++) {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        d[i] = (seed / 4294967296) * 2 - 1;
      }
      this.c = { ctx, out, noise };
      return this.c;
    } catch {
      this.failed = true;
      return null;
    }
  }

  private level(): number {
    if (settingsStore.get('audio.muted')) return 0;
    return (
      sliderGain(settingsStore.get('audio.master')) * sliderGain(settingsStore.get('audio.sfx'))
    );
  }

  play(name: ToySound, gain = 1, pan = 0): void {
    this.played.push({ name, at: performance.now() });
    if (this.played.length > 40) this.played.shift();
    const lvl = this.level() * gain;
    if (lvl <= 0.001 || document.visibilityState === 'hidden') return;
    const c = this.ensure();
    if (!c) return;
    if (c.ctx.state === 'suspended') void c.ctx.resume().catch(() => undefined);
    const t = c.ctx.currentTime + 0.005;
    const bus = c.ctx.createGain();
    bus.gain.value = lvl * 0.55;
    let dest: AudioNode = bus;
    if (c.ctx.createStereoPanner) {
      const p = c.ctx.createStereoPanner();
      p.pan.value = Math.max(-0.8, Math.min(0.8, pan));
      bus.connect(p);
      p.connect(c.out);
      dest = bus;
    } else bus.connect(c.out);
    c.out.gain.value = 1;
    this.voice(c, name, t, dest);
  }

  private tone(
    c: Ctx,
    dest: AudioNode,
    type: OscillatorType,
    f0: number,
    f1: number,
    t: number,
    dur: number,
    peak: number,
    attack = 0.005,
  ): void {
    const o = c.ctx.createOscillator();
    const g = c.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    g.connect(dest);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  private hiss(
    c: Ctx,
    dest: AudioNode,
    kind: BiquadFilterType,
    f0: number,
    f1: number,
    t: number,
    dur: number,
    peak: number,
    q = 0.8,
    attack = 0.01,
  ): void {
    const s = c.ctx.createBufferSource();
    s.buffer = c.noise;
    s.loop = true;
    const f = c.ctx.createBiquadFilter();
    f.type = kind;
    f.frequency.setValueAtTime(f0, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(40, f1), t + dur);
    f.Q.value = q;
    const g = c.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f);
    f.connect(g);
    g.connect(dest);
    s.start(t, Math.random() * 0.5);
    s.stop(t + dur + 0.05);
  }

  private voice(c: Ctx, name: ToySound, t: number, d: AudioNode): void {
    switch (name) {
      case 'equip':
        this.tone(c, d, 'triangle', 420, 760, t, 0.09, 0.3);
        this.hiss(c, d, 'highpass', 3000, 5000, t, 0.05, 0.12);
        break;
      case 'shutter':
        this.hiss(c, d, 'highpass', 2400, 5200, t, 0.035, 0.5, 0.9, 0.002);
        this.tone(c, d, 'square', 1800, 900, t, 0.02, 0.12, 0.001);
        this.hiss(c, d, 'bandpass', 3200, 1800, t + 0.07, 0.05, 0.35, 1.2, 0.002);
        this.tone(c, d, 'triangle', 700, 520, t + 0.08, 0.05, 0.1, 0.002);
        break;
      case 'pour':
        this.hiss(c, d, 'bandpass', 900, 1500, t, 0.6, 0.35, 2.2, 0.08);
        this.hiss(c, d, 'bandpass', 2600, 3400, t + 0.05, 0.5, 0.12, 3, 0.08);
        break;
      case 'sparkle':
        for (let i = 0; i < 5; i++)
          this.tone(c, d, 'sine', 1320 + i * 220, 1500 + i * 240, t + i * 0.06, 0.16, 0.08, 0.004);
        break;
      case 'toss':
        this.hiss(c, d, 'bandpass', 600, 1500, t, 0.14, 0.25, 1.1, 0.03);
        break;
      case 'bounce':
        this.tone(c, d, 'sine', 210, 120, t, 0.09, 0.5);
        this.hiss(c, d, 'lowpass', 700, 300, t, 0.05, 0.2);
        break;
      case 'click':
        this.tone(c, d, 'square', 2400, 1800, t, 0.012, 0.15, 0.001);
        this.tone(c, d, 'triangle', 900, 700, t + 0.015, 0.03, 0.12, 0.002);
        break;
      case 'spray':
        this.hiss(c, d, 'highpass', 2600, 4800, t, 0.3, 0.55, 0.7, 0.02);
        this.hiss(c, d, 'bandpass', 5200, 3800, t, 0.3, 0.2, 1.2, 0.02);
        break;
      case 'dig':
        this.hiss(c, d, 'lowpass', 900, 260, t, 0.16, 0.7);
        this.hiss(c, d, 'bandpass', 2200, 1200, t + 0.11, 0.1, 0.35, 1.5);
        this.tone(c, d, 'sine', 120, 60, t + 0.09, 0.14, 0.45);
        break;
      case 'splash':
        this.hiss(c, d, 'bandpass', 2000, 900, t, 0.14, 0.4, 1.1, 0.004);
        break;
      case 'bonk':
        this.tone(c, d, 'triangle', 400, 170, t, 0.13, 0.9);
        this.hiss(c, d, 'bandpass', 900, 500, t, 0.08, 0.4, 1.2, 0.003);
        break;
      case 'thud':
        this.tone(c, d, 'sine', 110, 46, t, 0.2, 0.8);
        this.hiss(c, d, 'lowpass', 600, 200, t, 0.1, 0.4);
        break;
      case 'boing':
        this.tone(c, d, 'sine', 260, 520, t, 0.1, 0.4);
        this.tone(c, d, 'sine', 520, 200, t + 0.1, 0.2, 0.4);
        break;
      case 'fix':
        this.hiss(c, d, 'bandpass', 1800, 1200, t, 0.2, 0.25, 1.4, 0.03);
        break;
      case 'hey':
        this.tone(c, d, 'triangle', 520, 640, t, 0.09, 0.2);
        this.tone(c, d, 'triangle', 640, 560, t + 0.09, 0.1, 0.2);
        break;
    }
  }

  dispose(): void {
    const c = this.c;
    this.c = null;
    if (c) void c.ctx.close().catch(() => undefined);
  }
}
