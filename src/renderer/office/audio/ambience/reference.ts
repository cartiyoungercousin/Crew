import { dbToGain, sliderGain } from '../audioConfig';
import { ENERGY_LEVEL_DB, MUSIC_BUS_DB } from '../AudioEngine';
import { integratedLufs, lowpassBiquad, runBiquad } from '../warm/loudness';

export interface MusicMood {
  name: string;
  track: 'lofi-hip-hop-loop' | 'jazz-improvisation-looped';
  // audio.json gainDb of the mood's entry.
  trackDb: number;
  lowpassHz: number;
  energy: number;
}

export const MUSIC_MOODS: readonly MusicMood[] = [
  {
    name: 'calm (lo-fi, nobody working)',
    track: 'lofi-hip-hop-loop',
    trackDb: -18,
    lowpassHz: 1800,
    energy: 0,
  },
  {
    name: 'focused, one working (lo-fi)',
    track: 'lofi-hip-hop-loop',
    trackDb: -15,
    lowpassHz: 6000,
    energy: 0.2,
  },
  {
    name: 'busy, three working (jazz)',
    track: 'jazz-improvisation-looped',
    trackDb: -16,
    lowpassHz: 11000,
    energy: 0.6,
  },
  { name: 'late night (lo-fi)', track: 'lofi-hip-hop-loop', trackDb: -21, lowpassHz: 1200, energy: 0 },
];

export function musicGainDb(slider: number, energy: number): number {
  const lift = ENERGY_LEVEL_DB.min + (ENERGY_LEVEL_DB.max - ENERGY_LEVEL_DB.min) * energy;
  return 20 * Math.log10(sliderGain(slider)) + lift + MUSIC_BUS_DB;
}

export function musicMoodLufs(
  left: ArrayLike<number>,
  right: ArrayLike<number>,
  sr: number,
  mood: MusicMood,
  musicSlider: number,
): number {
  // the music filter is a low-pass with Q 0.5 dB, which is a linear Q of about 1.06
  const bq = lowpassBiquad(mood.lowpassHz, Math.pow(10, 0.5 / 20), sr);
  const gain = dbToGain(mood.trackDb + musicGainDb(musicSlider, mood.energy));
  const l = runBiquad(left, bq);
  const r = runBiquad(right, bq);
  for (let i = 0; i < l.length; i++) {
    l[i] = l[i]! * gain;
    r[i] = r[i]! * gain;
  }
  return integratedLufs([l, r], sr);
}

export function ambienceGainDb(slider: number, busDb: number): number {
  return 20 * Math.log10(sliderGain(slider)) + busDb;
}
