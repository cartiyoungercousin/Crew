// The small random happenings inside the beds, as data

import { chance, clamp, logNormal, logRange, pick, range, type Rng } from './rng';

export function wander(t: number, phase: number): number {
  const v =
    0.5 * Math.sin(2 * Math.PI * 0.0713 * t + phase) +
    0.3 * Math.sin(2 * Math.PI * 0.1129 * t + phase * 1.7 + 1.3) +
    0.2 * Math.sin(2 * Math.PI * 0.1733 * t + phase * 2.9 + 2.1);
  return 0.5 + 0.5 * v;
}

export interface BubbleEvent {
  f0: number;
  f1: number;
  dur: number;
  amp: number;
  pan: number;
}

export function makeBubble(rng: Rng, kind: 'stream' | 'fountain'): BubbleEvent {
  if (kind === 'fountain' && chance(rng, 0.07)) {
    const f0 = logRange(rng, 300, 700);
    return {
      f0,
      f1: f0 * range(rng, 1.3, 1.9),
      dur: range(rng, 0.07, 0.14),
      amp: range(rng, 0.5, 0.9),
      pan: range(rng, -0.6, 0.6),
    };
  }
  const [lo, hi] = kind === 'stream' ? [330, 1500] : [1000, 3600];
  const f0 = logRange(rng, lo, hi);
  const size = 1 - Math.log(f0 / lo) / Math.log(hi / lo);
  const dur =
    (kind === 'stream' ? 0.03 : 0.012) +
    (kind === 'stream' ? 0.06 : 0.028) * size * range(rng, 0.6, 1.2);
  const amp = clamp(0.25 + 0.6 * size, 0.2, 1) * logNormal(rng, 0.35);
  return {
    f0,
    f1: f0 * range(rng, 1.22, 1.9),
    dur,
    amp: clamp(amp, 0.1, 1),
    pan: range(rng, -0.7, 0.7),
  };
}

export function bubbleRate(kind: 'stream' | 'fountain', t: number, phase: number): number {
  const w = wander(t, phase);
  return kind === 'stream' ? 9 + 17 * w : 22 + 24 * w;
}

export interface DropEvent {
  freq: number;
  q: number;
  amp: number;
  tau: number;
  pan: number;
}

export function makeRainDrop(rng: Rng): DropEvent {
  const freq = logRange(rng, 1100, 5200);
  return {
    freq,
    q: range(rng, 2.5, 8),
    amp: clamp(logNormal(rng, 0.6) * 0.55, 0.08, 2.4),
    tau: range(rng, 0.004, 0.014) * (freq < 3000 ? 1.4 : 1),
    pan: range(rng, -0.9, 0.9),
  };
}

export function rainRate(t: number, phase: number): number {
  return 40 + 40 * wander(t, phase);
}

export interface CrackleEvent {
  freq: number;
  q: number;
  amp: number;
  tau: number;
  pan: number;
  /** A bigger snap, with a little low thump */
  snap: boolean;
  followups: { delay: number; amp: number }[];
}

export function makeCrackle(rng: Rng): CrackleEvent {
  const snap = chance(rng, 0.07);
  const followups: { delay: number; amp: number }[] = [];
  if (chance(rng, 0.3)) {
    const n = 1 + Math.floor(rng() * 4);
    let delay = 0;
    for (let i = 0; i < n; i++) {
      delay += range(rng, 0.012, 0.08);
      followups.push({ delay, amp: range(rng, 0.35, 0.8) });
    }
  }
  return {
    freq: snap ? logRange(rng, 1500, 3800) : logRange(rng, 700, 6500),
    q: range(rng, 1.2, 5),
    amp: clamp(logNormal(rng, 0.85) * 0.25 * (snap ? 2.4 : 1), 0.04, 1.8),
    tau: snap ? range(rng, 0.012, 0.025) : range(rng, 0.0012, 0.009),
    pan: range(rng, -0.4, 0.4),
    snap,
    followups,
  };
}

export function crackleRate(t: number, phase: number): number {
  return 3 + 6 * wander(t, phase);
}

export interface CricketVoice {
  /** The carrier, Hz */
  carrier: number;
  rate: number;
  pulsesMin: number;
  pulsesMax: number;
  pulseHz: number;
  // Length of one pulse, seconds.
  pulseDur: number;
  amp: number;
  pan: number;
}

export function makeCricket(rng: Rng, pan: number): CricketVoice {
  return {
    carrier: range(rng, 4100, 5000),
    rate: range(rng, 1.5, 2.7),
    pulsesMin: 3,
    pulsesMax: pick(rng, [4, 5]),
    pulseHz: range(rng, 30, 38),
    pulseDur: range(rng, 0.011, 0.016),
    amp: range(rng, 0.6, 1),
    pan,
  };
}

export interface CricketChirp {
  pulses: { at: number; dur: number; amp: number }[];
  // Seconds from the start of the chirp to the end of its last pulse.
  dur: number;
}

export function makeChirp(rng: Rng, voice: CricketVoice): CricketChirp {
  const n = voice.pulsesMin + Math.floor(rng() * (voice.pulsesMax - voice.pulsesMin + 1));
  const gap = 1 / voice.pulseHz;
  const pulses: CricketChirp['pulses'] = [];
  for (let i = 0; i < n; i++) {
    pulses.push({
      at: i * gap + range(rng, -0.0008, 0.0008) + (i === 0 ? 0.0008 : 0),
      dur: voice.pulseDur * range(rng, 0.9, 1.1),
      amp: (0.72 + 0.28 * (i / Math.max(1, n - 1))) * range(rng, 0.92, 1),
    });
  }
  const last = pulses[pulses.length - 1]!;
  return { pulses, dur: last.at + last.dur };
}

export function nextChirpGap(rng: Rng, voice: CricketVoice, chirpDur: number): number {
  const base = 1 / voice.rate;
  let gap = Math.max(chirpDur + 0.08, base * range(rng, 0.88, 1.12));
  if (chance(rng, 0.05)) gap += range(rng, 0.6, 2.6);
  return gap;
}

export interface WaveEvent {
  rise: number;
  crest: number;
  fall: number;
  peak: number;
  lpStart: number;
  lpCrest: number;
  lpEnd: number;
  foam: number;
  // Seconds from this wave's start to the next one's.
  gap: number;
}

export function makeWave(rng: Rng): WaveEvent {
  return {
    rise: range(rng, 2.4, 4),
    crest: range(rng, 0.4, 0.8),
    fall: range(rng, 3.8, 6),
    peak: range(rng, 0.6, 1),
    lpStart: range(rng, 220, 320),
    lpCrest: range(rng, 1700, 3000),
    lpEnd: range(rng, 300, 480),
    foam: range(rng, 0.4, 1),
    gap: range(rng, 6.5, 12),
  };
}

export interface PassEvent {
  dur: number;
  peak: number;
  f0: number;
  f1: number;
  f2: number;
  gap: number;
}

export function makePass(rng: Rng): PassEvent {
  const f1 = range(rng, 380, 520);
  return {
    dur: range(rng, 7, 12),
    peak: range(rng, 0.4, 0.8),
    f0: range(rng, 180, 260),
    f1,
    f2: f1 * range(rng, 0.5, 0.65),
    gap: range(rng, 14, 40),
  };
}
