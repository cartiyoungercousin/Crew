// The key of the Warm kit: F major pentatonic, and the Beans combo that climbs it.

import { describe, expect, it } from 'vitest';
import { COMBO_SEMITONES, comboRate } from '../../../shared/beans/gains';
import {
  COMBO_TONIC_MIDI,
  COMBO_TOP_STEP,
  KEY_NAME,
  SCALE_STEPS,
  TONIC_PITCH_CLASS,
  comboMidi,
  degreeMidi,
  inKey,
  keyNote,
  midiToHz,
  parseNote,
  pitchClassOf,
} from './scale';

describe('the key', () => {
  it('is F major pentatonic: F G A C D', () => {
    expect(KEY_NAME).toBe('F major pentatonic');
    expect(TONIC_PITCH_CLASS).toBe(5);
    expect([...SCALE_STEPS]).toEqual([0, 2, 4, 7, 9]);
    const names = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
    const inScale = names.filter((_, pc) => inKey(60 + pc));
    expect(inScale).toEqual(['C', 'D', 'F', 'G', 'A']);
  });

  it('accepts the five tones in every octave and nothing else', () => {
    for (let midi = 24; midi <= 108; midi++) {
      const pc = midi % 12;
      expect(inKey(midi), String(midi)).toBe([0, 2, 5, 7, 9].includes(pc));
    }
    expect(inKey(65.5)).toBe(false);
  });

  it('reads note names and refuses notes outside the key', () => {
    expect(parseNote('A4')).toBe(69);
    expect(parseNote('C4')).toBe(60);
    expect(parseNote('F#3')).toBe(54);
    expect(parseNote('Bb2')).toBe(46);
    expect(() => parseNote('H4')).toThrow();
    expect(keyNote('F4')).toBe(65);
    for (const bad of ['E4', 'B4', 'C#5', 'Bb3']) expect(() => keyNote(bad), bad).toThrow();
  });

  it('uses equal temperament around A = 440 Hz', () => {
    expect(midiToHz(69)).toBeCloseTo(440, 6);
    expect(midiToHz(81)).toBeCloseTo(880, 6);
    expect(midiToHz(65)).toBeCloseTo(349.228, 2);
    expect(pitchClassOf(65)).toBe(TONIC_PITCH_CLASS);
  });

  it('counts scale degrees up from the tonic, an octave every five', () => {
    expect([0, 1, 2, 3, 4, 5, 6].map((d) => degreeMidi(d, 60))).toEqual([
      60, 62, 64, 67, 69, 72, 74,
    ]);
  });
});

describe('the combo', () => {
  it('climbs one scale step per clink, F G A C D F, and holds the top', () => {
    const notes = [0, 1, 2, 3, 4, 5, 6, 9, 40].map(comboMidi);
    expect(notes.slice(0, 6)).toEqual([65, 67, 69, 72, 74, 77]);
    expect(notes.slice(6)).toEqual([77, 77, 77]);
    expect(COMBO_TOP_STEP).toBe(5);
    for (let i = 1; i <= COMBO_TOP_STEP; i++) {
      expect(comboMidi(i)).toBeGreaterThan(comboMidi(i - 1));
    }
  });

  it('stays in the key and resolves on the tonic an octave up', () => {
    for (let step = 0; step < 12; step++) expect(inKey(comboMidi(step)), String(step)).toBe(true);
    expect(pitchClassOf(comboMidi(0))).toBe(TONIC_PITCH_CLASS);
    expect(pitchClassOf(comboMidi(COMBO_TOP_STEP))).toBe(TONIC_PITCH_CLASS);
    expect(comboMidi(COMBO_TOP_STEP) - comboMidi(0)).toBe(12);
    expect(comboMidi(0)).toBe(COMBO_TONIC_MIDI);
  });

  it('copes with a bad step', () => {
    expect(comboMidi(-3)).toBe(comboMidi(0));
    expect(comboMidi(Number.NaN)).toBe(comboMidi(0));
    expect(comboMidi(2.9)).toBe(comboMidi(2));
  });

  it('is the same ladder the Classic clink climbs by playback rate (the semitones of the major pentatonic)', () => {
    const semitones = [0, 1, 2, 3, 4, 5].map((s) => comboMidi(s) - comboMidi(0));
    expect(semitones).toEqual([...COMBO_SEMITONES]);
    for (let s = 0; s <= 5; s++) {
      expect(midiToHz(comboMidi(s)) / midiToHz(comboMidi(0))).toBeCloseTo(comboRate(s), 6);
    }
  });
});
