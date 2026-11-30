import { describe, expect, it } from 'vitest';
import { inKey } from '../warm/scale';
import {
  BIRD_MAX_HZ,
  BIRD_MIN_HZ,
  BIRD_SPECIES,
  makePhrase,
  meanBirdGap,
  pickSpecies,
  speciesWeights,
  type BirdSpecies,
} from './birdSongs';
import { mulberry32 } from './rng';

const hzToMidi = (hz: number) => 69 + 12 * Math.log2(hz / 440);
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

function phrases(species: BirdSpecies, count = 200) {
  const rng = mulberry32(species.length * 1000 + 17);
  return Array.from({ length: count }, () => makePhrase(species, rng));
}

describe('every species', () => {
  for (const species of BIRD_SPECIES) {
    it(`${species}: notes are short, in range, smooth and in order`, () => {
      for (const phrase of phrases(species)) {
        expect(phrase.species).toBe(species);
        expect(phrase.notes.length).toBeGreaterThanOrEqual(2);
        expect(phrase.duration).toBeGreaterThan(0.1);
        expect(phrase.duration).toBeLessThan(4.5);
        expect(phrase.loudness).toBeGreaterThan(0);
        expect(phrase.loudness).toBeLessThanOrEqual(1);
        let end = -1;
        for (const n of phrase.notes) {
          expect(n.dur).toBeGreaterThanOrEqual(0.018);
          expect(n.dur).toBeLessThan(0.6);
          expect(n.at).toBeGreaterThanOrEqual(0);
          expect(n.at).toBeGreaterThanOrEqual(end - 1e-9); // one note at a time per bird
          end = n.at + n.dur;
          expect(n.freq.length).toBeGreaterThanOrEqual(2);
          expect(n.amp.length).toBeGreaterThanOrEqual(2);
          for (const f of n.freq) {
            expect(Number.isFinite(f)).toBe(true);
            expect(f).toBeGreaterThanOrEqual(BIRD_MIN_HZ);
            expect(f).toBeLessThanOrEqual(BIRD_MAX_HZ);
          }
          for (const a of n.amp) {
            expect(a).toBeGreaterThanOrEqual(0);
            expect(a).toBeLessThanOrEqual(1.0001);
          }
          // a note starts and ends in silence: nothing clicks
          expect(n.amp[0]!).toBeLessThan(0.05);
          expect(n.amp[n.amp.length - 1]!).toBeLessThan(0.05);
          expect(Math.max(...n.amp)).toBeGreaterThan(0.1);
          // no pitch leaps inside a note (a glide, not a jump): neighbouring points are within a
          // third of an octave
          for (let i = 1; i < n.freq.length; i++) {
            expect(Math.abs(Math.log2(n.freq[i]! / n.freq[i - 1]!))).toBeLessThan(0.34);
          }
          expect(n.h2).toBeGreaterThanOrEqual(0);
          expect(n.h2).toBeLessThan(0.5);
          expect(n.h3).toBeLessThanOrEqual(n.h2);
        }
        expect(phrase.duration).toBeCloseTo(end, 6);
      }
    });
  }
});

describe('the species sound different', () => {
  const avgHz = (species: BirdSpecies) =>
    mean(phrases(species, 60).flatMap((p) => p.notes.map((n) => mean(Array.from(n.freq)))));

  it('keeps their pitch to their own part of the range', () => {
    expect(avgHz('dove')).toBeLessThan(700);
    expect(avgHz('tit')).toBeGreaterThan(5000);
    expect(avgHz('sparrow')).toBeGreaterThan(2800);
    expect(avgHz('sparrow')).toBeLessThan(4600);
    expect(avgHz('chickadee')).toBeGreaterThan(2800);
    expect(avgHz('chickadee')).toBeLessThan(4000);
    expect(avgHz('warbler')).toBeGreaterThan(3500);
    expect(avgHz('blackbird')).toBeLessThan(avgHz('sparrow'));
    expect(avgHz('robin')).toBeLessThan(avgHz('sparrow'));
  });

  it('a chickadee sings two long whistles, the second about a minor third down', () => {
    for (const p of phrases('chickadee', 40)) {
      expect(p.notes.length % 2).toBe(0);
      const [first, second] = p.notes;
      expect(first!.dur).toBeGreaterThan(0.28);
      expect(second!.freq[0]! / first!.freq[0]!).toBeCloseTo(0.84, 1);
    }
  });

  it('a warbler trills: many very short notes, fast', () => {
    for (const p of phrases('warbler', 40)) {
      expect(p.notes.length).toBeGreaterThanOrEqual(14);
      const rate = (p.notes.length - 1) / p.notes[p.notes.length - 1]!.at;
      expect(rate).toBeGreaterThan(17);
      expect(rate).toBeLessThan(29);
      expect(Math.max(...p.notes.map((n) => n.dur))).toBeLessThan(0.03);
    }
  });

  it('a dove coos low and soft with a rounder tone', () => {
    for (const p of phrases('dove', 40)) {
      expect(p.notes).toHaveLength(4);
      for (const n of p.notes) {
        expect(n.freq[0]!).toBeLessThan(700);
        expect(n.dur).toBeGreaterThan(0.2);
        expect(n.h2).toBeGreaterThan(0.25);
      }
    }
  });

  it("a robin sings on the music's own key (the first note of a phrase is a note of the F pentatonic, give or take a few cents)", () => {
    let checked = 0;
    for (const p of phrases('robin', 120)) {
      const midi = hzToMidi(p.notes[0]!.freq[0]!);
      const nearest = Math.round(midi);
      expect(Math.abs(midi - nearest)).toBeLessThan(0.2);
      expect(inKey(nearest)).toBe(true);
      checked++;
    }
    expect(checked).toBe(120);
  });

  it('no two phrases of a species are alike', () => {
    const list = phrases('blackbird', 30);
    const sigs = new Set(list.map((p) => p.notes.map((n) => Math.round(n.freq[0]!)).join(',')));
    expect(sigs.size).toBeGreaterThan(25);
  });

  it('is deterministic for a seed', () => {
    const a = makePhrase('robin', mulberry32(5));
    const b = makePhrase('robin', mulberry32(5));
    expect(a.notes.map((n) => n.at)).toEqual(b.notes.map((n) => n.at));
    expect(Array.from(a.notes[0]!.freq)).toEqual(Array.from(b.notes[0]!.freq));
  });
});

describe('who sings when', () => {
  const weightOf = (hour: number, presence: number, species: BirdSpecies) =>
    speciesWeights(hour, presence)[BIRD_SPECIES.indexOf(species)]!;

  it('the morning is for the songsters, the day for simple calls, the evening for the mellow singers', () => {
    expect(weightOf(7, 1, 'robin')).toBeGreaterThan(weightOf(13, 1, 'robin'));
    expect(weightOf(13, 1, 'sparrow')).toBeGreaterThan(weightOf(13, 1, 'robin'));
    expect(weightOf(13, 1, 'chickadee')).toBeGreaterThan(weightOf(7, 1, 'chickadee'));
    expect(weightOf(18, 1, 'blackbird')).toBeGreaterThan(weightOf(13, 1, 'blackbird'));
    expect(weightOf(18, 1, 'dove')).toBeGreaterThan(weightOf(7, 1, 'dove'));
  });

  it('a quiet scene has the simple calls, not the full songs', () => {
    for (const species of ['robin', 'warbler', 'blackbird'] as const) {
      expect(weightOf(7, 0.2, species)).toBeLessThan(weightOf(7, 1, species));
    }
    expect(weightOf(7, 0.2, 'sparrow')).toBe(weightOf(7, 1, 'sparrow'));
  });

  it('draws every species over a day and avoids the one that just sang', () => {
    const rng = mulberry32(3);
    const seen = new Set<BirdSpecies>();
    let repeats = 0;
    let previous: BirdSpecies | undefined;
    let total = 0;
    for (let i = 0; i < 1500; i++) {
      const s = pickSpecies(rng, [7, 13, 18][i % 3]!, 0.8, previous);
      seen.add(s);
      if (s === previous) repeats++;
      previous = s;
      total++;
    }
    expect(seen.size).toBe(BIRD_SPECIES.length);
    expect(repeats / total).toBeLessThan(0.1);
  });

  it('the gap between phrases shrinks from about 26 s to 4.5 s as the presence rises, and with the busyness', () => {
    expect(meanBirdGap(0)).toBeCloseTo(26, 6);
    expect(meanBirdGap(1)).toBeCloseTo(4.5, 6);
    expect(meanBirdGap(0.6)).toBeGreaterThan(meanBirdGap(0.9));
    expect(meanBirdGap(0.5, 2)).toBeCloseTo(meanBirdGap(0.5) / 2, 6);
    expect(Number.isFinite(meanBirdGap(0.5, 0))).toBe(true);
  });
});
