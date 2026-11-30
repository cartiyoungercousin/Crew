// The living beds: birds and night insects.

import { Bed, type Window } from './Bed';
import {
  makePhrase,
  meanBirdGap,
  pickSpecies,
  type BirdPhrase,
  type BirdSpecies,
} from '../birdSongs';
import { makeChirp, makeCricket, nextChirpGap, type CricketVoice } from '../events';
import { chance, clamp, logNormal, poissonGap, range, type Rng } from '../rng';

export const BIRD_NOTE_PEAK = 0.2;
// How loud a cricket's pulse is.
export const CRICKET_PEAK = 0.11;

interface Spent {
  end: number;
  nodes: AudioNode[];
}

export class BirdsBed extends Bed {
  readonly kind = 'birds' as const;
  private nextPhrase = -1;
  private activity = 1;
  private nextActivityChange = 0;
  private last: BirdSpecies | undefined;
  private send!: GainNode;
  private readonly waves = new Map<string, PeriodicWave>();
  private spent: Spent[] = [];

  protected build(): void {
    // the air the birds sing into
    this.send = this.bag.gain(1);
    const tone = this.bag.biquad('lowpass', 3200, 0.5);
    const left = this.bag.delay(0.131);
    const right = this.bag.delay(0.197);
    const fbL = this.bag.gain(0.3);
    const fbR = this.bag.gain(0.3);
    const m = this.bag.merger(2);
    const wet = this.bag.gain(0.5);
    this.send.connect(tone);
    tone.connect(left);
    tone.connect(right);
    left.connect(fbL);
    fbL.connect(left);
    right.connect(fbR);
    fbR.connect(right);
    left.connect(m, 0, 0);
    right.connect(m, 0, 1);
    m.connect(wet);
    wet.connect(this.out);
  }

  private waveFor(h2: number, h3: number): PeriodicWave {
    const key = `${Math.round(h2 * 20)}-${Math.round(h3 * 20)}`;
    let wave = this.waves.get(key);
    if (!wave) {
      wave = this.kit.ctx.createPeriodicWave(
        new Float32Array([0, 0, 0, 0]),
        new Float32Array([0, 1, h2, h3]),
      );
      this.waves.set(key, wave);
    }
    return wave;
  }

  private play(t: number, phrase: BirdPhrase, pan: number, far: number, scale: number): void {
    const ctx = this.kit.ctx;
    const nodes: AudioNode[] = [];
    const track = <T extends AudioNode>(n: T): T => {
      nodes.push(n);
      return n;
    };
    const voice = track(ctx.createGain());
    voice.gain.value = BIRD_NOTE_PEAK * phrase.loudness * scale * (1 - 0.6 * far);
    const tone = track(ctx.createBiquadFilter());
    tone.type = 'lowpass';
    tone.frequency.value = 9500 - 6500 * far; // a distant bird has lost its top
    tone.Q.value = 0.5;
    const panner = track(ctx.createStereoPanner());
    panner.pan.value = pan;
    const send = track(ctx.createGain());
    send.gain.value = 0.12 + 0.5 * far;
    voice.connect(tone);
    tone.connect(panner);
    panner.connect(this.out);
    tone.connect(send);
    send.connect(this.send);
    for (const n of phrase.notes) {
      const at = t + n.at;
      const osc = track(ctx.createOscillator());
      osc.setPeriodicWave(this.waveFor(n.h2, n.h3));
      const g = track(ctx.createGain());
      g.gain.value = 0;
      osc.frequency.setValueCurveAtTime(n.freq, at, n.dur);
      g.gain.setValueCurveAtTime(n.amp, at, n.dur);
      osc.connect(g);
      g.connect(voice);
      osc.start(at);
      osc.stop(at + n.dur + 0.02);
    }
    this.spent.push({ end: t + phrase.duration + 1.5, nodes });
  }

  protected override sweep(now: number): void {
    if (this.spent.length === 0) return;
    const keep: Spent[] = [];
    for (const s of this.spent) {
      if (s.end < now) for (const n of s.nodes) disconnect(n);
      else keep.push(s);
    }
    this.spent = keep;
  }

  protected override releaseExtras(): void {
    for (const s of this.spent) for (const n of s.nodes) disconnect(n);
    this.spent = [];
  }

  protected override events(w: Window): void {
    const rng: Rng = this.kit.rng;
    if (this.nextPhrase < 0) this.nextPhrase = w.from + range(rng, 0.6, 3.5);
    if (this.nextPhrase < w.from) this.nextPhrase = w.from + range(rng, 0, 1.5);
    if (w.from >= this.nextActivityChange) {
      // lulls and flurries: the busyness drifts, pulled back toward normal
      this.activity = clamp(1 + (this.activity * logNormal(rng, 0.3) - 1) * 0.6, 0.45, 1.6);
      this.nextActivityChange = w.from + range(rng, 40, 90);
    }
    // a gap drawn for a quiet scene should not hold up a presence that has since risen
    const mean = meanBirdGap(w.presence, this.activity);
    if (this.nextPhrase - w.from > 2.5 * mean)
      this.nextPhrase = w.from + poissonGap(rng, 1 / mean, 1.4);
    let guard = 0;
    while (this.nextPhrase < w.to && guard++ < 3) {
      const t = this.nextPhrase;
      const species = pickSpecies(rng, w.hour, w.presence, this.last);
      this.last = species;
      const phrase = makePhrase(species, rng);
      const far = clamp(Math.pow(rng(), 0.7) * 0.9 + 0.05, 0, 1);
      const pan = range(rng, -0.8, 0.8);
      this.play(t, phrase, pan, far, range(rng, 0.8, 1));
      let end = t + phrase.duration;
      if (chance(rng, 0.12 + 0.28 * w.presence)) {
        // an answer from somewhere else
        const reply = makePhrase(pickSpecies(rng, w.hour, w.presence, species), rng);
        const at = end + range(rng, 0.35, 1.6);
        this.play(
          at,
          reply,
          clamp(-pan + range(rng, -0.25, 0.25), -0.85, 0.85),
          clamp(far + range(rng, -0.1, 0.3), 0.05, 1),
          0.8,
        );
        end = at + reply.duration;
      }
      this.nextPhrase = end + poissonGap(rng, 1 / meanBirdGap(w.presence, this.activity), 1.4);
    }
  }
}

function disconnect(n: AudioNode): void {
  try {
    n.disconnect();
  } catch {
    // already gone
  }
}

interface Cricket {
  voice: CricketVoice;
  osc: OscillatorNode;
  gain: GainNode;
  next: number;
}

export class InsectsBed extends Bed {
  readonly kind = 'night-insects' as const;
  private readonly crickets: Cricket[] = [];

  protected build(): void {
    const pans = [-0.75, -0.3, 0.25, 0.7];
    for (const pan of pans) {
      const voice = makeCricket(this.kit.rng, pan);
      const osc = this.bag.osc('sine', voice.carrier);
      osc.setPeriodicWave(
        this.kit.ctx.createPeriodicWave(
          new Float32Array([0, 0, 0, 0]),
          new Float32Array([0, 1, 0.08, 0.02]),
        ),
      );
      const gain = this.bag.gain(0);
      const p = this.bag.panner(pan);
      osc.connect(gain);
      gain.connect(p);
      p.connect(this.out);
      this.crickets.push({ voice, osc, gain, next: -1 });
    }
  }

  protected override events(w: Window): void {
    const rng: Rng = this.kit.rng;
    this.crickets.forEach((c, i) => {
      // more crickets join as the presence rises: the first always sings, the last only in a full
      // night
      const wanted = i === 0 || w.presence > (i / this.crickets.length) * 0.85;
      if (!wanted) {
        c.next = -1;
        return;
      }
      if (c.next < 0) c.next = w.from + range(rng, 0, 1 / c.voice.rate + 0.4);
      if (c.next < w.from) c.next = w.from + range(rng, 0, 0.5);
      let guard = 0;
      while (c.next < w.to && guard++ < 6) {
        const chirp = makeChirp(rng, c.voice);
        const g = c.gain.gain;
        c.osc.frequency.setValueAtTime(c.voice.carrier * range(rng, 0.996, 1.004), c.next);
        for (const p of chirp.pulses) {
          const a = c.next + p.at;
          g.setValueAtTime(0, a);
          g.linearRampToValueAtTime(CRICKET_PEAK * c.voice.amp * p.amp, a + 0.003);
          g.linearRampToValueAtTime(0, a + p.dur);
        }
        c.next += nextChirpGap(rng, c.voice, chirp.dur);
      }
    });
  }
}
