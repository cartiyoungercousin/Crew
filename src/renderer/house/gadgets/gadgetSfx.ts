import { settingsStore } from '../../shared/settingsStore';
import { onWindowSilent, windowSilent } from '../../shared/windowSight';
import { sliderGain } from '../../office/audio/audioConfig';

export type GadgetSound =
  | 'click'
  | 'gurgle'
  | 'chime'
  | 'horn'
  | 'beep'
  | 'bell'
  | 'start'
  | 'door'
  | 'crunch'
  | 'purr'
  | 'woof'
  | 'whoosh'
  | 'win'
  | 'miss'
  | 'drop'
  | 'page'
  | 'yawn';

export type LoopSound =
  'engine' | 'electric' | 'crackle' | 'water' | 'bubbles' | 'sizzle' | 'shower';

export function effectsLevel(): number {
  if (settingsStore.get('audio.muted')) return 0;
  return sliderGain(settingsStore.get('audio.master')) * sliderGain(settingsStore.get('audio.sfx'));
}

interface Ctx {
  ctx: AudioContext;
  out: GainNode;
  noise: AudioBuffer;
}

interface Loop {
  gain: GainNode;
  stop: () => void;
  level: number;
  tune?: (rate: number) => void;
}

export class GadgetSfx {
  private c: Ctx | null = null;
  private failed = false;
  private quiet = false;
  private readonly loops = new Map<string, Loop>();
  readonly played: { name: string; at: number }[] = [];

  private readonly unwatch = onWindowSilent(() => this.silence());

  constructor() {
    if (typeof document !== 'undefined')
      document.addEventListener('visibilitychange', this.onVisibility);
  }

  private ensure(): Ctx | null {
    if (this.c) return this.c;
    if (this.failed || typeof AudioContext === 'undefined') return null;
    try {
      const ctx = new AudioContext({ latencyHint: 'interactive' });
      const out = ctx.createGain();
      out.connect(ctx.destination);
      const noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const d = noise.getChannelData(0);
      let seed = 9001;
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

  private note(name: string): void {
    this.played.push({ name, at: performance.now() });
    if (this.played.length > 60) this.played.shift();
  }

  play(name: GadgetSound, gain = 1): void {
    this.note(name);
    const lvl = effectsLevel() * gain;
    if (this.quiet || lvl <= 0.001 || windowSilent()) return;
    const c = this.ensure();
    if (!c) return;
    if (c.ctx.state === 'suspended') void c.ctx.resume().catch(() => undefined);
    const t = c.ctx.currentTime + 0.005;
    const bus = c.ctx.createGain();
    bus.gain.value = lvl * 0.5;
    bus.connect(c.out);
    this.voice(c, name, t, bus);
  }

  // A piano-ish note (Hz) at time offset `at` seconds.
  pianoNote(freq: number, at = 0, gain = 1): void {
    this.note('piano');
    const lvl = effectsLevel() * gain;
    if (this.quiet || lvl <= 0.001 || windowSilent()) return;
    const c = this.ensure();
    if (!c) return;
    if (c.ctx.state === 'suspended') void c.ctx.resume().catch(() => undefined);
    const t = c.ctx.currentTime + 0.01 + at;
    const bus = c.ctx.createGain();
    bus.gain.value = lvl * 0.35;
    const lp = c.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 2600;
    bus.connect(lp);
    lp.connect(c.out);
    // a struck string: a fundamental and two soft partials, quick attack, long decay
    for (const [mult, amp, type] of [
      [1, 0.6, 'triangle'],
      [2, 0.18, 'sine'],
      [3, 0.08, 'sine'],
    ] as const) {
      const o = c.ctx.createOscillator();
      const g = c.ctx.createGain();
      o.type = type;
      o.frequency.value = freq * mult;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(amp, t + 0.006);
      g.gain.exponentialRampToValueAtTime(amp * 0.3, t + 0.3);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 1.6);
      o.connect(g);
      g.connect(bus);
      o.start(t);
      o.stop(t + 1.7);
    }
  }

  loop(key: string, kind: LoopSound, level: number, rate = 1): void {
    const lvl = windowSilent() ? 0 : effectsLevel() * level;
    let l = this.loops.get(key);
    if (!l) {
      if (lvl <= 0.002) return;
      const c = this.ensure();
      if (!c) return;
      if (c.ctx.state === 'suspended') void c.ctx.resume().catch(() => undefined);
      l = this.startLoop(c, kind);
      this.loops.set(key, l);
    }
    l.level = lvl;
    const c = this.c;
    if (!c) return;
    l.gain.gain.setTargetAtTime(lvl * 0.4, c.ctx.currentTime, 0.15);
    l.tune?.(rate);
    if (lvl <= 0.002) {
      const dead = l;
      this.loops.delete(key);
      window.setTimeout(() => dead.stop(), 900);
    }
  }

  setQuiet(quiet: boolean): void {
    this.quiet = quiet;
    if (quiet) this.silence();
  }

  silence(): void {
    for (const [key, l] of this.loops) {
      l.stop();
      this.loops.delete(key);
    }
  }

  private readonly onVisibility = (): void => {
    if (windowSilent()) this.silence();
  };

  private startLoop(c: Ctx, kind: LoopSound): Loop {
    const ctx = c.ctx;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    gain.connect(c.out);
    let tune: ((rate: number) => void) | undefined;
    const ease = (p: AudioParam, v: number): void => {
      p.setTargetAtTime(v, ctx.currentTime, 0.09);
    };
    const nodes: (AudioScheduledSourceNode | null)[] = [];
    const noise = (type: BiquadFilterType, f: number, q: number, amp: number): BiquadFilterNode => {
      const s = ctx.createBufferSource();
      s.buffer = c.noise;
      s.loop = true;
      const flt = ctx.createBiquadFilter();
      flt.type = type;
      flt.frequency.value = f;
      flt.Q.value = q;
      const g = ctx.createGain();
      g.gain.value = amp;
      s.connect(flt);
      flt.connect(g);
      g.connect(gain);
      s.start(ctx.currentTime, Math.random());
      nodes.push(s);
      return flt;
    };
    const osc = (
      type: OscillatorType,
      f: number,
      amp: number,
      dest: AudioNode = gain,
    ): OscillatorNode => {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = f;
      const g = ctx.createGain();
      g.gain.value = amp;
      o.connect(g);
      g.connect(dest);
      o.start();
      nodes.push(o);
      return o;
    };
    const wobble = (param: AudioParam, rate: number, depth: number): void => {
      const lfo = ctx.createOscillator();
      lfo.frequency.value = rate;
      const g = ctx.createGain();
      g.gain.value = depth;
      lfo.connect(g);
      g.connect(param);
      lfo.start();
      nodes.push(lfo);
    };
    switch (kind) {
      case 'engine': {
        // a lumpy idle: a low sawtooth through a lowpass, its pitch and level wobbling like
        // cylinders firing
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 260;
        const pre = ctx.createGain();
        pre.gain.value = 1;
        pre.connect(lp);
        lp.connect(gain);
        const o = osc('sawtooth', 42, 0.55, pre);
        const sub = osc('square', 21, 0.18, pre);
        wobble(o.frequency, 6.5, 2.2);
        wobble(pre.gain, 13, 0.35);
        tune = (rate) => {
          ease(o.frequency, 42 * rate);
          ease(sub.frequency, 21 * rate);
          ease(lp.frequency, 170 + 90 * rate);
        };
        noise('lowpass', 180, 0.7, 0.25);
        break;
      }
      case 'electric': {
        const o = osc('sine', 440, 0.08);
        const high = osc('sine', 880, 0.03);
        tune = (rate) => {
          ease(o.frequency, 330 + 110 * rate);
          ease(high.frequency, 660 + 220 * rate);
        };
        wobble(o.frequency, 0.3, 6);
        noise('bandpass', 1200, 0.6, 0.05);
        break;
      }
      case 'crackle': {
        // a soft roar and random pops (a gated noise burst made by an LFO through a sharp filter)
        noise('lowpass', 500, 0.5, 0.35);
        const pops = noise('bandpass', 2400, 4, 0.0);
        const g = pops.context.createGain();
        g.gain.value = 0;
        pops.disconnect();
        pops.connect(g);
        g.connect(gain);
        const lfo = ctx.createOscillator();
        lfo.type = 'square';
        lfo.frequency.value = 7.3;
        const depth = ctx.createGain();
        depth.gain.value = 0.6;
        lfo.connect(depth);
        depth.connect(g.gain);
        lfo.start();
        nodes.push(lfo);
        wobble(lfo.frequency, 0.7, 5);
        break;
      }
      case 'water': {
        const f = noise('bandpass', 1400, 0.9, 0.6);
        noise('highpass', 4200, 0.5, 0.12);
        wobble(f.frequency, 0.4, 300);
        break;
      }
      case 'shower': {
        noise('highpass', 2200, 0.4, 0.5);
        const f = noise('bandpass', 800, 0.8, 0.3);
        wobble(f.frequency, 0.25, 160);
        break;
      }
      case 'bubbles': {
        const f = noise('bandpass', 600, 3, 0.7);
        wobble(f.frequency, 9, 260);
        noise('lowpass', 300, 0.5, 0.3);
        break;
      }
      case 'sizzle': {
        const f = noise('highpass', 3500, 0.7, 0.4);
        wobble(f.frequency, 3, 900);
        break;
      }
    }
    return {
      gain,
      level: 0,
      stop: () => {
        for (const n of nodes) {
          try {
            n?.stop();
          } catch {
            // already stopped
          }
        }
        gain.disconnect();
      },
      tune,
    };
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

  private voice(c: Ctx, name: GadgetSound, t: number, d: AudioNode): void {
    switch (name) {
      case 'click':
        this.tone(c, d, 'square', 2200, 1600, t, 0.012, 0.15, 0.001);
        break;
      case 'gurgle':
        for (let i = 0; i < 9; i++)
          this.hiss(c, d, 'bandpass', 500 + (i % 3) * 220, 350, t + i * 0.18, 0.16, 0.4, 6, 0.01);
        this.hiss(c, d, 'highpass', 3000, 5000, t + 1.4, 0.8, 0.12, 0.6, 0.1);
        break;
      case 'chime':
        for (const [f, at] of [
          [523.25, 0],
          [659.25, 0.45],
          [587.33, 0.9],
          [392.0, 1.35],
        ] as const) {
          this.tone(c, d, 'sine', f, f, t + at, 1.6, 0.35, 0.004);
          this.tone(c, d, 'sine', f * 2.76, f * 2.76, t + at, 0.6, 0.06, 0.004);
        }
        break;
      case 'horn':
        this.tone(c, d, 'sawtooth', 392, 392, t, 0.42, 0.18, 0.01);
        this.tone(c, d, 'sawtooth', 494, 494, t, 0.42, 0.14, 0.01);
        break;
      case 'beep':
        this.tone(c, d, 'square', 880, 880, t, 0.12, 0.12, 0.004);
        this.tone(c, d, 'square', 880, 880, t + 0.18, 0.12, 0.12, 0.004);
        break;
      case 'bell':
        for (const at of [0, 0.16]) {
          this.tone(c, d, 'sine', 2100, 2080, t + at, 0.7, 0.25, 0.002);
          this.tone(c, d, 'sine', 5250, 5200, t + at, 0.3, 0.06, 0.002);
        }
        break;
      case 'start':
        this.hiss(c, d, 'bandpass', 300, 900, t, 0.5, 0.35, 1.4, 0.02);
        this.tone(c, d, 'sawtooth', 30, 70, t + 0.1, 0.6, 0.3, 0.05);
        break;
      case 'door':
        this.tone(c, d, 'sine', 160, 90, t, 0.12, 0.4);
        this.hiss(c, d, 'lowpass', 800, 300, t, 0.08, 0.2);
        break;
      case 'crunch':
        for (let i = 0; i < 4; i++)
          this.hiss(c, d, 'bandpass', 2600, 1400, t + i * 0.09, 0.06, 0.35, 1.2, 0.003);
        break;
      case 'purr':
        for (let i = 0; i < 6; i++)
          this.hiss(c, d, 'lowpass', 160, 120, t + i * 0.32, 0.28, 0.5, 0.7, 0.08);
        break;
      case 'woof':
        this.tone(c, d, 'sawtooth', 320, 180, t, 0.13, 0.3, 0.004);
        this.hiss(c, d, 'bandpass', 900, 500, t, 0.12, 0.25, 1.4, 0.004);
        break;
      case 'whoosh':
        this.hiss(c, d, 'bandpass', 400, 1600, t, 0.5, 0.3, 0.8, 0.12);
        break;
      case 'win':
        for (let i = 0; i < 5; i++)
          this.tone(
            c,
            d,
            'square',
            523 * 2 ** (i / 4),
            523 * 2 ** (i / 4),
            t + i * 0.09,
            0.12,
            0.08,
            0.003,
          );
        break;
      case 'miss':
        this.tone(c, d, 'triangle', 330, 196, t, 0.45, 0.2, 0.01);
        break;
      case 'drop':
        this.tone(c, d, 'sine', 600, 200, t, 0.35, 0.15, 0.01);
        break;
      case 'page':
        this.hiss(c, d, 'highpass', 2000, 4000, t, 0.18, 0.25, 0.7, 0.02);
        break;
      case 'yawn':
        this.tone(c, d, 'sine', 300, 180, t, 1.1, 0.12, 0.2);
        break;
    }
  }

  dispose(): void {
    this.unwatch();
    if (typeof document !== 'undefined')
      document.removeEventListener('visibilitychange', this.onVisibility);
    this.silence();
    const c = this.c;
    this.c = null;
    if (c) void c.ctx.close().catch(() => undefined);
  }
}
