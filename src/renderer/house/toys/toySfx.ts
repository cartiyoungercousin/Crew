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
  | 'splash'
  | 'chime'
  | 'crackle'
  | 'swing'
  | 'pop'
  | 'blow'
  | 'whoosh'
  | 'catch'
  | 'liftButton'
  | 'liftDoor'
  | 'liftChime'
  | 'liftHum'
  | 'chain'
  | 'creak';

interface Ctx {
  ctx: AudioContext;
  out: GainNode;
  noise: AudioBuffer;
}

export class ToySfx {
  private c: Ctx | null = null;
  private failed = false;
  /** Sounds played (for the checks): name and when */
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

  play(name: ToySound, gain = 1, pan = 0, pitch = 1): void {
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
    this.voice(c, name, t, dest, pitch);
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

  private voice(c: Ctx, name: ToySound, t: number, d: AudioNode, p = 1): void {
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
      case 'chime':
        // the garden's wind chime: five tubes struck one after another, long soft decays (a
        // pentatonic handful)
        [1047, 1319, 1568, 1760, 2093].forEach((f, i) =>
          this.tone(c, d, 'sine', f, f * 0.998, t + i * 0.11 + (i % 2) * 0.04, 1.6, 0.18, 0.003),
        );
        break;
      case 'crackle':
        // a campfire catching: a whoosh and a few pops
        this.hiss(c, d, 'lowpass', 900, 300, t, 0.5, 0.35, 0.8, 0.08);
        for (let i = 0; i < 6; i++)
          this.hiss(
            c,
            d,
            'bandpass',
            2400 + i * 300,
            1400,
            t + 0.15 + i * 0.09,
            0.03,
            0.45,
            2,
            0.002,
          );
        break;
      case 'swing':
        // the chains' creak as the swing goes
        this.tone(c, d, 'triangle', 520, 380, t, 0.22, 0.12, 0.04);
        this.tone(c, d, 'triangle', 380, 560, t + 0.5, 0.22, 0.1, 0.04);
        break;
      case 'bonk':
        this.tone(c, d, 'triangle', 400, 170, t, 0.13, 0.9);
        this.hiss(c, d, 'bandpass', 900, 500, t, 0.08, 0.4, 1.2, 0.003);
        break;
      case 'thud':
        this.tone(c, d, 'sine', 110, 46, t, 0.2, 0.8);
        this.hiss(c, d, 'lowpass', 600, 200, t, 0.1, 0.4);
        break;
      // the castle's drawbridge (world/castle)
      case 'chain':
        for (let i = 0; i < 14; i++) {
          const at = t + i * 0.085 + (i % 3) * 0.012;
          this.hiss(c, d, 'bandpass', 2600 * p, 3400 * p, at, 0.035, 0.16, 6, 0.002);
          this.tone(c, d, 'square', 1900 * p, 1300 * p, at, 0.02, 0.025, 0.001);
        }
        break;
      case 'creak':
        this.tone(c, d, 'sawtooth', 140 * p, 105 * p, t, 0.9, 0.05, 0.2);
        this.tone(c, d, 'sawtooth', 210 * p, 170 * p, t + 0.35, 0.7, 0.03, 0.15);
        this.hiss(c, d, 'bandpass', 380, 300, t, 1.0, 0.07, 3, 0.25);
        break;
      case 'boing':
        this.tone(c, d, 'sine', 260, 520, t, 0.1, 0.4);
        this.tone(c, d, 'sine', 520, 200, t + 0.1, 0.2, 0.4);
        break;
      case 'fix':
        this.hiss(c, d, 'bandpass', 1800, 1200, t, 0.2, 0.25, 1.4, 0.03);
        break;
      case 'pop':
        // a tiny wet blip: small bubbles pop higher
        this.tone(c, d, 'sine', 900 * p, 1700 * p, t, 0.035, 0.32, 0.001);
        this.hiss(c, d, 'highpass', 3800 * p, 6000, t, 0.03, 0.18, 0.9, 0.001);
        break;
      case 'blow':
        this.hiss(c, d, 'bandpass', 700, 420, t, 0.32, 0.16, 0.9, 0.06);
        break;
      case 'whoosh':
        this.hiss(c, d, 'bandpass', 500 * p, 1900 * p, t, 0.22, 0.32, 1.4, 0.04);
        break;
      case 'catch':
        this.tone(c, d, 'sine', 180, 110, t, 0.08, 0.5, 0.002);
        this.hiss(c, d, 'lowpass', 900, 300, t, 0.06, 0.25, 0.8, 0.002);
        this.tone(c, d, 'triangle', 660, 990, t + 0.06, 0.12, 0.12, 0.004);
        break;
      case 'hey':
        this.tone(c, d, 'triangle', 520, 640, t, 0.09, 0.2);
        this.tone(c, d, 'triangle', 640, 560, t + 0.09, 0.1, 0.2);
        break;
      // the elevator (player/liftRide.ts): a soft button click, the doors' slide, a two-note chime
      // on arrival
      case 'liftButton':
        this.tone(c, d, 'triangle', 1500, 1150, t, 0.035, 0.16, 0.002);
        this.hiss(c, d, 'highpass', 3500, 4500, t, 0.02, 0.06, 0.8, 0.001);
        break;
      case 'liftDoor':
        this.hiss(c, d, 'bandpass', 520, 880, t, 0.55, 0.1, 0.7, 0.14);
        this.tone(c, d, 'sine', 92, 84, t, 0.5, 0.05, 0.12);
        this.tone(c, d, 'sine', 140, 120, t + 0.5, 0.08, 0.06, 0.004);
        break;
      case 'liftChime':
        this.tone(c, d, 'sine', 659.3, 659.3, t, 0.9, 0.15, 0.008);
        this.tone(c, d, 'sine', 1318.5, 1318.5, t, 0.5, 0.025, 0.008);
        this.tone(c, d, 'sine', 523.3, 523.3, t + 0.32, 1.1, 0.15, 0.008);
        this.tone(c, d, 'sine', 1046.5, 1046.5, t + 0.32, 0.6, 0.025, 0.008);
        break;
    }
  }

  liftHum(seconds: number, up: boolean, gain = 1): void {
    this.played.push({ name: 'liftHum', at: performance.now() });
    if (this.played.length > 40) this.played.shift();
    const lvl = this.level() * gain;
    if (lvl <= 0.001 || document.visibilityState === 'hidden') return;
    const c = this.ensure();
    if (!c) return;
    if (c.ctx.state === 'suspended') void c.ctx.resume().catch(() => undefined);
    const t = c.ctx.currentTime + 0.005;
    const dur = Math.max(0.4, seconds);
    const bus = c.ctx.createGain();
    bus.gain.setValueAtTime(0.0001, t);
    bus.gain.exponentialRampToValueAtTime(lvl * 0.22, t + 0.3);
    bus.gain.setValueAtTime(lvl * 0.22, t + dur - 0.35);
    bus.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    const low = c.ctx.createBiquadFilter();
    low.type = 'lowpass';
    low.frequency.value = 420;
    bus.connect(low);
    low.connect(c.out);
    const f = up ? 1.04 : 0.97;
    for (const [type, hz, peak] of [
      ['sine', 58, 0.9],
      ['triangle', 116, 0.35],
    ] as const) {
      const o = c.ctx.createOscillator();
      const g = c.ctx.createGain();
      o.type = type;
      o.frequency.setValueAtTime(hz, t);
      o.frequency.linearRampToValueAtTime(hz * f, t + dur * 0.5);
      o.frequency.linearRampToValueAtTime(hz, t + dur);
      g.gain.value = peak;
      o.connect(g);
      g.connect(bus);
      o.start(t);
      o.stop(t + dur + 0.05);
    }
    // the air moving past the car
    this.hiss(c, bus, 'bandpass', 300, 260, t, dur, 0.18, 0.6, 0.3);
  }

  dispose(): void {
    const c = this.c;
    this.c = null;
    if (c) void c.ctx.close().catch(() => undefined);
  }
}
