import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  crossfadeSeconds,
  cutoffFor,
  dbToGain,
  eligibleTracks,
  parseAudioConfig,
  sliderGain,
  type AudioConfig,
} from './audioConfig';
import { expandEvent } from './sfx';

const raw: unknown = JSON.parse(
  readFileSync(resolve(import.meta.dirname, '../../../../assets/audio/audio.json'), 'utf8'),
);
const config = parseAudioConfig(raw) as AudioConfig;

describe('audio.json', () => {
  it('the bright interface sounds play lower than their raw files and the hover tick stays quiet (owner: "too high pitched, a little distracting")', () => {
    for (const name of [
      'hover',
      'press',
      'toggle',
      'panelOpen',
      'panelClose',
      'streamPop',
      'doneChime',
      'coin',
      'ring',
      'subagentPop',
      'keyboard',
      'stingerApproval',
    ]) {
      const rate = config.events[name]?.rate;
      expect(rate, name).toBeDefined();
      expect(rate!, name).toBeLessThanOrEqual(0.85);
      expect(rate!, name).toBeGreaterThanOrEqual(0.7);
    }
    expect(config.events['hover']!.gainDb).toBeLessThanOrEqual(-24);
  });

  it('reads an event rate and keeps it between 0.5 and 1.5', () => {
    const parsed = parseAudioConfig({
      events: {
        a: { files: ['x'], gainDb: -10, rate: 0.2 },
        b: { files: ['x'], gainDb: -10, rate: 3 },
        c: { files: ['x'], gainDb: -10 },
      },
    })!;
    expect(parsed.events['a']!.rate).toBe(0.5);
    expect(parsed.events['b']!.rate).toBe(1.5);
    expect(parsed.events['c']!.rate).toBeUndefined();
  });

  it('parses: two tracks, three moods, every event with files or layers', () => {
    expect(Object.keys(config.tracks).sort()).toEqual([
      'chill-lofi-inspired',
      'chill-loopable',
      'deuces',
      'jazz-improvisation-looped',
      'lofi-hip-hop-loop',
      'space-jazz',
    ]);
    expect(Object.keys(config.moods).sort()).toEqual(['calm', 'focused', 'late-night']);
    for (const [name, def] of Object.entries(config.events)) {
      expect(def.files.length > 0 || (def.layers?.length ?? 0) > 0, name).toBe(true);
    }
    expect(config.crossfadeSec).toBe(4);
    expect(crossfadeSeconds(config)).toBe(4);
    expect(config.minStateHoldSec).toBe(10);
  });

  it('keeps every sound event on the contract: 2-4 variations (hover 3, subagent 2)', () => {
    for (const [name, def] of Object.entries(config.events)) {
      if (def.files.length === 0) continue;
      expect(def.files.length, name).toBeGreaterThanOrEqual(2);
      expect(def.files.length, name).toBeLessThanOrEqual(4);
    }
  });

  it('plays the approval knock twice 140 ms apart, and the handoff as paper + whoosh together', () => {
    expect(expandEvent('approvalKnock', config.events)).toEqual([
      { event: 'approvalKnock', delayMs: 0 },
      { event: 'approvalKnock', delayMs: 140 },
    ]);
    expect(expandEvent('handoff', config.events)).toEqual([
      { event: 'handoffPaper', delayMs: 0 },
      { event: 'handoffWhoosh', delayMs: 0 },
    ]);
  });

  it('gives footsteps +/-6% pitch variance and everything else the 4% default', () => {
    expect(config.events['footstepWood']?.pitchVariance).toBe(0.06);
    expect(config.events['doneChime']?.pitchVariance).toBeUndefined();
  });
});

describe('eligibleTracks', () => {
  const names = (mood: 'calm' | 'focused' | 'late-night', working: number, night = false) =>
    eligibleTracks(config, mood, { working, night }).map((t) => t.track);

  const LOFI_CALM = [
    'lofi-hip-hop-loop',
    'chill-lofi-inspired',
    'chill-loopable',
  ];
  const JAZZ = ['jazz-improvisation-looped', 'space-jazz', 'deuces'];

  it('calm is the lo-fi tracks and late-night the slow ones: several of each, never jazz', () => {
    expect(names('calm', 0)).toEqual(LOFI_CALM);
    expect(names('late-night', 4, true)).toEqual(['lofi-hip-hop-loop', 'chill-loopable', 'chill-lofi-inspired']);
    for (const jazz of JAZZ) expect(names('late-night', 4, true)).not.toContain(jazz);
  });

  it('focused: two lo-fi tracks for one agent, the jazz tracks from two (daytime only)', () => {
    expect(names('focused', 1)).toEqual(['chill-lofi-inspired', 'lofi-hip-hop-loop']);
    expect(names('focused', 2)).toEqual(JAZZ);
    expect(names('focused', 7)).toEqual(JAZZ);
  });

  it('never offers a jazz track at night, even if asked', () => {
    expect(names('focused', 3, true)).toEqual(['chill-lofi-inspired', 'lofi-hip-hop-loop']);
  });

  it('falls back to the whole daytime list rather than going silent', () => {
    expect(names('focused', 0)).toEqual(['chill-lofi-inspired', 'lofi-hip-hop-loop', ...JAZZ]);
  });
});

describe('cutoffFor and levels', () => {
  const jazz = config.moods['focused']!.tracks.find((t) => t.track === 'jazz-improvisation-looped')!;

  it('uses a fixed cutoff as is', () => {
    expect(cutoffFor(1800, 0)).toBe(1800);
    expect(cutoffFor(1800, 9)).toBe(1800);
  });

  it('opens the filter between min and max as more agents work (2 to 5)', () => {
    expect(cutoffFor(jazz.lowpassHz, 2)).toBe(8000);
    expect(cutoffFor(jazz.lowpassHz, 5)).toBe(16000);
    expect(cutoffFor(jazz.lowpassHz, 9)).toBe(16000);
    expect(cutoffFor(jazz.lowpassHz, 0)).toBe(8000);
    const mid = cutoffFor(jazz.lowpassHz, 3.5);
    expect(mid).toBeGreaterThan(8000);
    expect(mid).toBeLessThan(16000);
  });

  it('applies the per-track trims from the art direction', () => {
    const calm = config.moods['calm']!.tracks[0]!;
    expect(calm).toMatchObject({ gainDb: -10.5, lowpassHz: 1800, rate: 1 });
    const night = config.moods['late-night']!.tracks[0]!;
    expect(night).toMatchObject({ gainDb: -13.5, lowpassHz: 1200, rate: 0.96 });
    expect(dbToGain(-20)).toBeCloseTo(0.1);
    expect(dbToGain(0)).toBe(1);
  });

  it('keeps the crossfade between 3 and 6 seconds', () => {
    expect(crossfadeSeconds({ crossfadeSec: 1 })).toBe(3);
    expect(crossfadeSeconds({ crossfadeSec: 4.5 })).toBe(4.5);
    expect(crossfadeSeconds({ crossfadeSec: 20 })).toBe(6);
  });
});

describe('sliderGain', () => {
  it('is silent at 0, unity at 1, increasing, and gentler than a straight line at low values', () => {
    expect(sliderGain(0)).toBe(0);
    expect(sliderGain(1)).toBe(1);
    expect(sliderGain(-1)).toBe(0);
    expect(sliderGain(2)).toBe(1);
    let last = 0;
    for (let v = 0.05; v <= 1; v += 0.05) {
      expect(sliderGain(v)).toBeGreaterThan(last);
      last = sliderGain(v);
    }
    expect(sliderGain(0.25)).toBeGreaterThan(0.25);
    expect(sliderGain(0.25)).toBeCloseTo(0.435, 2);
  });
});

describe('parseAudioConfig', () => {
  it('survives garbage', () => {
    expect(parseAudioConfig(null)).toBeNull();
    expect(parseAudioConfig([])).toBeNull();
    const odd = parseAudioConfig({
      tracks: 3,
      moods: { calm: { tracks: [{ track: 'nope' }] } },
      events: { x: 5 },
    });
    expect(odd).toMatchObject({ moods: { calm: { tracks: [] } }, events: {} });
  });
});
