import { logRange, pick, pickWeighted, range, chance, clamp, type Rng } from './rng';
import { inKey, midiToHz } from '../warm/scale';

export type BirdSpecies =
  'sparrow' | 'robin' | 'chickadee' | 'dove' | 'warbler' | 'blackbird' | 'tit';
export const BIRD_SPECIES: readonly BirdSpecies[] = [
  'sparrow',
  'robin',
  'chickadee',
  'dove',
  'warbler',
  'blackbird',
  'tit',
];

export interface BirdNote {
  /** seconds after the start of the phrase */
  at: number;
  // Seconds the note lasts.
  dur: number;
  freq: Float32Array;
  amp: Float32Array;
  h2: number;
  h3: number;
}

export interface BirdPhrase {
  species: BirdSpecies;
  notes: BirdNote[];
  duration: number;
  /** Loudness of the whole phrase, 0..1 (before the bed's own level) */
  loudness: number;
}

export const BIRD_MIN_HZ = 380;
export const BIRD_MAX_HZ = 8600;

const POINTS = 24;

// Pitch contour from f0 to f1 over a note
function contour(
  f0: number,
  f1: number,
  n = POINTS,
  opts: {
    bow?: number;
    vibratoHz?: number;
    vibratoDepth?: number;
    dur?: number;
    ease?: number;
  } = {},
): Float32Array {
  const out = new Float32Array(n);
  const { bow = 0, vibratoHz = 0, vibratoDepth = 0, dur = 0.1, ease = 1 } = opts;
  const l0 = Math.log(f0);
  const l1 = Math.log(f1);
  for (let i = 0; i < n; i++) {
    const u = i / (n - 1);
    const e = Math.pow(u, ease);
    let l = l0 + (l1 - l0) * e + bow * Math.sin(Math.PI * u);
    if (vibratoHz > 0)
      l +=
        vibratoDepth *
        Math.sin(2 * Math.PI * vibratoHz * u * dur) *
        Math.sin(Math.PI * Math.min(1, u * 1.5));
    out[i] = clamp(Math.exp(l), BIRD_MIN_HZ, BIRD_MAX_HZ);
  }
  return out;
}

/** Amplitude shape: a quick rise, a hold and a fall */
function shape(attack: number, release: number, n = POINTS): Float32Array {
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const u = i / (n - 1);
    const up = attack > 0 ? Math.min(1, u / attack) : 1;
    const down = release > 0 ? Math.min(1, (1 - u) / release) : 1;
    const a = Math.sin((Math.PI / 2) * up);
    const r = Math.sin((Math.PI / 2) * down);
    out[i] = a * r;
  }
  return out;
}

const note = (
  at: number,
  dur: number,
  freq: Float32Array,
  amp: Float32Array,
  h2 = 0.18,
  h3 = 0.05,
): BirdNote => ({ at, dur, freq, amp, h2, h3 });

function keyedHz(rng: Rng, midi: number): number {
  let m = Math.round(midi);
  while (!inKey(m)) m += 1;
  return midiToHz(m) * Math.pow(2, range(rng, -0.012, 0.012));
}

function sparrow(rng: Rng): BirdNote[] {
  const count = pick(rng, [2, 3, 3, 3, 4, 5]);
  const base = range(rng, 3000, 4300);
  const notes: BirdNote[] = [];
  let at = 0;
  for (let i = 0; i < count; i++) {
    const dur = range(rng, 0.045, 0.085);
    const f0 = base * range(rng, 0.94, 1.08);
    const kind = pickWeighted(rng, [3, 2, 1]);
    const f1 =
      kind === 0 ? f0 * range(rng, 0.74, 0.88) : kind === 1 ? f0 * range(rng, 1.08, 1.2) : f0;
    const bow = kind === 2 ? range(rng, -0.1, -0.04) : 0;
    notes.push(note(at, dur, contour(f0, f1, 16, { bow }), shape(0.12, 0.5, 16), 0.2, 0.04));
    at += dur + range(rng, 0.07, 0.15);
  }
  return notes;
}

function robin(rng: Rng): BirdNote[] {
  const count = pick(rng, [4, 5, 5, 6, 7, 8]);
  const notes: BirdNote[] = [];
  let at = 0;
  let midi = pick(rng, [88, 91, 93, 96, 98]);
  for (let i = 0; i < count; i++) {
    const step = pick(rng, [-4, -3, -2, -1, 1, 2, 3, 4, 5]);
    midi = clamp(midi + step * 1.6, 84, 103);
    const f0 = keyedHz(rng, midi);
    const dur = i === count - 1 ? range(rng, 0.2, 0.3) : range(rng, 0.09, 0.2);
    const swing = pick(rng, [0, 0.04, -0.04, 0.09, -0.09, 0.14]);
    const vibrato = chance(rng, 0.35);
    notes.push(
      note(
        at,
        dur,
        contour(f0, f0 * Math.exp(swing), 28, {
          bow: range(rng, -0.015, 0.02),
          vibratoHz: vibrato ? range(rng, 22, 34) : 0,
          vibratoDepth: vibrato ? range(rng, 0.012, 0.03) : 0,
          dur,
        }),
        shape(0.2, 0.4, 28),
        0.26,
        0.07,
      ),
    );
    at += dur + range(rng, 0.04, 0.12);
  }
  if (chance(rng, 0.4)) {
    // the quick descending trill the robin ends on
    const n = pick(rng, [5, 6, 7, 8, 9]);
    let f = notes[notes.length - 1]!.freq[0]! * range(rng, 0.9, 1.0);
    for (let i = 0; i < n; i++) {
      const amp = shape(0.15, 0.55, 12).map((v) => v * (1 - (i / n) * 0.7));
      notes.push(note(at, 0.03, contour(f, f * 0.97, 12), amp, 0.22, 0.05));
      at += 0.03 + 0.014;
      f *= 0.985;
    }
  }
  return notes;
}

function chickadee(rng: Rng): BirdNote[] {
  const notes: BirdNote[] = [];
  const f = range(rng, 3300, 3750);
  const again = pick(rng, [1, 1, 2]);
  let at = 0;
  for (let r = 0; r < again; r++) {
    const dur1 = range(rng, 0.3, 0.4);
    const dur2 = range(rng, 0.34, 0.44);
    notes.push(note(at, dur1, contour(f, f * 0.985, 20), shape(0.18, 0.3, 20), 0.07, 0.015));
    at += dur1 + range(rng, 0.06, 0.1);
    notes.push(note(at, dur2, contour(f * 0.84, f * 0.82, 20), shape(0.16, 0.4, 20), 0.06, 0.012));
    at += dur2 + range(rng, 0.55, 0.9);
  }
  return notes;
}

function dove(rng: Rng): BirdNote[] {
  const notes: BirdNote[] = [];
  const f = range(rng, 470, 620);
  let at = 0;
  const durations = [0.26, 0.5, 0.46, 0.42].map((d) => d * range(rng, 0.9, 1.15));
  const heights = [1.0, 1.12, 1.05, 1.0];
  durations.forEach((dur, i) => {
    const f0 = f * heights[i]!;
    notes.push(
      note(
        at,
        dur,
        contour(f0 * 0.94, f0 * 0.9, 20, { bow: 0.035 }),
        shape(0.3, 0.45, 20),
        0.35,
        0.12,
      ),
    );
    at += dur + range(rng, 0.12, 0.2);
  });
  return notes;
}

function warbler(rng: Rng): BirdNote[] {
  const count = pick(rng, [14, 16, 18, 20, 22, 26]);
  const rate = range(rng, 18, 28);
  const f0 = range(rng, 4300, 5400);
  const f1 = f0 * (chance(rng, 0.7) ? range(rng, 0.78, 0.9) : range(rng, 1.08, 1.2));
  const notes: BirdNote[] = [];
  for (let i = 0; i < count; i++) {
    const u = i / (count - 1);
    const f = f0 * Math.pow(f1 / f0, u);
    const swell = Math.pow(Math.sin(Math.PI * (0.08 + 0.84 * u)), 0.8);
    const dur = 0.022 * range(rng, 0.9, 1.15);
    notes.push(
      note(
        i / rate,
        dur,
        contour(f, f * 0.96, 10),
        shape(0.2, 0.6, 10).map((v) => v * swell),
        0.15,
        0.03,
      ),
    );
  }
  return notes;
}

function blackbird(rng: Rng): BirdNote[] {
  const count = pick(rng, [3, 4, 4, 5, 6]);
  const notes: BirdNote[] = [];
  let at = 0;
  let f = range(rng, 1300, 2000);
  for (let i = 0; i < count; i++) {
    const dur = range(rng, 0.14, 0.4);
    const to = clamp(f * range(rng, 0.68, 1.45), 1100, 3300);
    const vibrato = dur > 0.25 && chance(rng, 0.5);
    notes.push(
      note(
        at,
        dur,
        contour(f, to, 30, {
          bow: range(rng, -0.05, 0.08),
          ease: range(rng, 0.8, 1.5),
          vibratoHz: vibrato ? range(rng, 5, 9) : 0,
          vibratoDepth: vibrato ? 0.012 : 0,
          dur,
        }),
        shape(0.25, 0.35, 30),
        0.34,
        0.14,
      ),
    );
    at += dur + range(rng, 0.08, 0.25);
    f = to * range(rng, 0.92, 1.1);
  }
  if (chance(rng, 0.5)) {
    // a couple of high, quick notes to finish
    const top = range(rng, 3300, 4400);
    for (let i = 0; i < 2; i++) {
      notes.push(note(at, 0.06, contour(top, top * 0.85, 12), shape(0.15, 0.5, 12), 0.2, 0.05));
      at += 0.06 + 0.07;
    }
  }
  return notes;
}

function tit(rng: Rng): BirdNote[] {
  const count = pick(rng, [2, 3, 3, 4]);
  const base = logRange(rng, 6200, 7600);
  const notes: BirdNote[] = [];
  let at = 0;
  for (let i = 0; i < count; i++) {
    const dur = range(rng, 0.05, 0.08);
    notes.push(
      note(
        at,
        dur,
        contour(base * 0.86, base * range(rng, 0.97, 1.04), 12),
        shape(0.2, 0.5, 12),
        0.08,
        0.01,
      ),
    );
    at += dur + range(rng, 0.09, 0.14);
  }
  return notes;
}

const BUILDERS: Record<BirdSpecies, (rng: Rng) => BirdNote[]> = {
  sparrow,
  robin,
  chickadee,
  dove,
  warbler,
  blackbird,
  tit,
};

const LOUDNESS: Record<BirdSpecies, number> = {
  sparrow: 0.8,
  robin: 1,
  chickadee: 0.85,
  dove: 0.75,
  warbler: 0.7,
  blackbird: 0.95,
  tit: 0.55,
};

export function makePhrase(species: BirdSpecies, rng: Rng): BirdPhrase {
  const notes = BUILDERS[species](rng);
  let end = 0;
  for (const n of notes) end = Math.max(end, n.at + n.dur);
  return { species, notes, duration: end, loudness: LOUDNESS[species] };
}

export function speciesWeights(hour: number, presence: number): number[] {
  const h = ((hour % 24) + 24) % 24;
  // sparrow robin chickadee dove warbler blackbird tit
  const morning = [2, 3, 1, 0.7, 1.5, 2.5, 1];
  const day = [3, 1, 2, 1.2, 0.7, 0.6, 1.5];
  const evening = [1, 2, 0.6, 1.5, 0.8, 3, 0.4];
  const w = h < 10 ? morning : h < 16.5 ? day : evening;
  const songs = 0.4 + 0.6 * clamp(presence, 0, 1); // robin, warbler, blackbird need a lively scene
  return w.map((v, i) => (i === 1 || i === 4 || i === 5 ? v * songs : v));
}

export function pickSpecies(
  rng: Rng,
  hour: number,
  presence: number,
  not?: BirdSpecies,
): BirdSpecies {
  const weights = speciesWeights(hour, presence).map((w, i) =>
    BIRD_SPECIES[i] === not ? w * 0.15 : w,
  );
  return BIRD_SPECIES[pickWeighted(rng, weights)]!;
}

// Mean seconds between phrases: about 26 for a faint presence, 4.5 for a full dawn chorus.
export function meanBirdGap(presence: number, activity = 1): number {
  const p = clamp(presence, 0, 1);
  return (26 - (26 - 4.5) * p) / Math.max(0.2, activity);
}
