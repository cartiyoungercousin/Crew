// the one key of the Warm sound kit: F major pentatonic (F G A C D).

export const TONIC_PITCH_CLASS = 5;
export const SCALE_STEPS = [0, 2, 4, 7, 9] as const;
export const KEY_NAME = 'F major pentatonic';
export const COMBO_TONIC_MIDI = 65;
export const COMBO_TOP_STEP = 5;

const PITCH_CLASS: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

export function midiToHz(midi: number): number {
  return 440 * 2 ** ((midi - 69) / 12);
}

export function pitchClassOf(midi: number): number {
  return ((Math.round(midi) % 12) + 12) % 12;
}

export function inKey(midi: number): boolean {
  if (!Number.isInteger(midi)) return false;
  const above = (pitchClassOf(midi) - TONIC_PITCH_CLASS + 12) % 12;
  return (SCALE_STEPS as readonly number[]).includes(above);
}

// "A4" or "F#3" to a MIDI note (C4 = 60). Throws on anything else.
export function parseNote(name: string): number {
  const m = /^([A-G])([#b]?)(-?\d)$/.exec(name);
  if (!m) throw new Error(`not a note name: ${name}`);
  const accidental = m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0;
  return (Number(m[3]) + 1) * 12 + PITCH_CLASS[m[1]!]! + accidental;
}

export function keyNote(name: string): number {
  const midi = parseNote(name);
  if (!inKey(midi)) throw new Error(`${name} is not in ${KEY_NAME}`);
  return midi;
}

// The nth tone of the scale counting up from `tonicMidi` (degree 0 = the tonic, 5 = the octave).
export function degreeMidi(degree: number, tonicMidi = COMBO_TONIC_MIDI): number {
  const d = Math.max(0, Math.floor(degree));
  const octave = Math.floor(d / SCALE_STEPS.length);
  return tonicMidi + 12 * octave + SCALE_STEPS[d % SCALE_STEPS.length]!;
}

export function comboMidi(step: number): number {
  const s = Number.isFinite(step) ? Math.min(COMBO_TOP_STEP, Math.max(0, Math.floor(step))) : 0;
  return degreeMidi(s);
}
