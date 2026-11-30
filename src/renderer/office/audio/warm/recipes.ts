// The recipes of the Warm sound kit: which instrument plays which note of the key when

import { COMBO_TOP_STEP, comboMidi, keyNote } from './scale';

export type VoiceName = 'marimba' | 'kalimba' | 'vibes' | 'felt' | 'wood' | 'bubble' | 'thock';

export interface PartialSpec {
  ratio: number;
  // Linear amplitude relative to the fundamental.
  amp: number;
  t60: number;
}

export interface GlideSpec {
  from: number;
  ms: number;
}

export interface VoiceSpec {
  // Raised-cosine fade-in in milliseconds.
  attackMs: number;
  partials: readonly PartialSpec[];
  glide?: GlideSpec;
  tremolo?: { hz: number; depth: number };
  // The soft knock of mallet, felt or wood
  thump?: { lpHz: number; ms: number; amp: number };
  chorus?: { detune: number; amp: number };
  /** Lower notes ring longer: t60 is multiplied by (440 / f) ** tilt */
  tilt: number;
}

export const VOICES: Readonly<Record<VoiceName, VoiceSpec>> = {
  marimba: {
    attackMs: 4,
    partials: [
      { ratio: 1, amp: 1, t60: 0.6 },
      { ratio: 4, amp: 0.45, t60: 0.16 },
      { ratio: 9.9, amp: 0.1, t60: 0.05 },
    ],
    thump: { lpHz: 900, ms: 9, amp: 0.1 },
    tilt: 0.35,
  },
  kalimba: {
    attackMs: 3.4,
    partials: [
      { ratio: 1, amp: 1, t60: 0.5 },
      { ratio: 2, amp: 0.35, t60: 0.28 },
      { ratio: 5.4, amp: 0.14, t60: 0.1 },
    ],
    thump: { lpHz: 1800, ms: 5, amp: 0.05 },
    tilt: 0.3,
  },
  vibes: {
    attackMs: 5,
    partials: [
      { ratio: 1, amp: 1, t60: 1.15 },
      { ratio: 4, amp: 0.32, t60: 0.4 },
      { ratio: 10, amp: 0.09, t60: 0.12 },
    ],
    tremolo: { hz: 4.5, depth: 0.12 },
    thump: { lpHz: 1200, ms: 7, amp: 0.04 },
    tilt: 0.3,
  },
  felt: {
    attackMs: 5,
    partials: [
      { ratio: 1, amp: 1, t60: 0.8 },
      { ratio: 2.003, amp: 0.55, t60: 0.5 },
      { ratio: 3.009, amp: 0.22, t60: 0.3 },
      { ratio: 4.016, amp: 0.1, t60: 0.2 },
      { ratio: 5.03, amp: 0.04, t60: 0.14 },
    ],
    chorus: { detune: 0.0012, amp: 0.5 },
    thump: { lpHz: 500, ms: 14, amp: 0.35 },
    tilt: 0.35,
  },
  wood: {
    attackMs: 3.2,
    partials: [
      { ratio: 1, amp: 1, t60: 0.11 },
      { ratio: 2.4, amp: 0.35, t60: 0.06 },
      { ratio: 4.6, amp: 0.1, t60: 0.03 },
    ],
    glide: { from: 1.07, ms: 16 },
    thump: { lpHz: 1500, ms: 4, amp: 0.12 },
    tilt: 0.2,
  },
  bubble: {
    attackMs: 4,
    partials: [
      { ratio: 1, amp: 1, t60: 0.16 },
      { ratio: 2, amp: 0.1, t60: 0.08 },
    ],
    glide: { from: 0.8, ms: 26 },
    tilt: 0.2,
  },
  thock: {
    attackMs: 3,
    partials: [{ ratio: 1, amp: 0.8, t60: 0.1 }],
    glide: { from: 1.1, ms: 14 },
    thump: { lpHz: 1700, ms: 24, amp: 1.0 },
    tilt: 0.1,
  },
};

export interface NoteSpec {
  voice: VoiceName;
  midi: number;
  // Milliseconds from the start of the cue.
  at: number;
  // Linear level relative to the cue's other notes (default 1).
  level?: number;
  ring?: number;
  // overrides the voice's glide (a falling bloop for panelClose).
  glide?: GlideSpec;
}

export type CueKind = 'tick' | 'interface' | 'chime' | 'stinger';

export interface CueRecipe {
  event: string;
  kind: CueKind;
  // The variations (the picker never plays the same one twice in a row).
  variants: readonly (readonly NoteSpec[])[];
  lufs: number;
  pitchVariance: number;
  maxPerSecond?: number;
  repeat?: { count: number; gapMs: number };
  stepped?: boolean;
  // what it sounds like, for the docs and the report.
  note: string;
}

const note = (
  voice: VoiceName,
  name: string,
  at: number,
  level = 1,
  ring = 1,
  glide?: GlideSpec,
): NoteSpec => ({
  voice,
  midi: keyNote(name),
  at,
  level,
  ring,
  ...(glide ? { glide } : {}),
});

const FALL: GlideSpec = { from: 1.06, ms: 26 };
/** A note that starts a little flat and lifts onto its pitch (the send flick) */
const LIFT: GlideSpec = { from: 0.94, ms: 30 };
const DONE_LAND_MS = 170;
/** The dong of every approval ding-dong lands here (the stinger's hum enters on it) */
const DONG_MS = 230;
const SIGH_MS = 120;

function comboNote(step: number): readonly NoteSpec[] {
  const midi = comboMidi(step);
  const top = step >= COMBO_TOP_STEP;
  const main: NoteSpec = { voice: 'kalimba', midi, at: 0, level: 1, ring: top ? 1.5 : 1 };
  return top
    ? [main, { voice: 'kalimba', midi: midi - 12, at: 0, level: 0.45, ring: 1.6 }]
    : [main];
}

const up = (a: string, b: string): readonly NoteSpec[] => [
  note('marimba', a, 0, 1, 0.3),
  note('marimba', b, 70, 1, 0.38),
];
const down = (a: string, b: string): readonly NoteSpec[] => [
  note('marimba', a, 0, 1, 0.3),
  note('marimba', b, 70, 0.9, 0.38),
];

export const WARM_RECIPES: readonly CueRecipe[] = [
  {
    event: 'hover',
    kind: 'tick',
    lufs: -53,
    pitchVariance: 0.004,
    maxPerSecond: 6,
    note: 'a very soft marimba tip on A, C or D (the quietest cue)',
    variants: [
      [note('marimba', 'A4', 0, 1, 0.22)],
      [note('marimba', 'C5', 0, 1, 0.22)],
      [note('marimba', 'D5', 0, 1, 0.22)],
    ],
  },
  {
    event: 'keyboard',
    kind: 'tick',
    lufs: -55,
    pitchVariance: 0.01,
    maxPerSecond: 10,
    note: 'a soft felt thock, five low pitches of the key so a typing burst never repeats',
    variants: ['G3', 'A3', 'C4', 'D4', 'F4'].map((n) => [note('thock', n, 0)]),
  },
  {
    event: 'streamPop',
    kind: 'tick',
    lufs: -54,
    pitchVariance: 0.004,
    maxPerSecond: 8,
    note: 'a tiny, very quiet bubble on one of five pentatonic notes',
    variants: ['A4', 'C5', 'D5', 'F5', 'G5'].map((n) => [note('bubble', n, 0)]),
  },
  {
    event: 'press',
    kind: 'interface',
    lufs: -42,
    pitchVariance: 0.004,
    note: 'a soft wooden tok with a hint of pitch (C, F or A)',
    variants: ['C4', 'F4', 'A4'].map((n) => [note('wood', n, 0)]),
  },
  {
    event: 'toggleOn',
    kind: 'interface',
    lufs: -39,
    pitchVariance: 0.004,
    note: 'two tiny marimba notes, up (a fourth)',
    variants: [up('A4', 'D5'), up('C5', 'F5')],
  },
  {
    event: 'toggleOff',
    kind: 'interface',
    lufs: -39,
    pitchVariance: 0.004,
    note: 'the same two notes, down',
    variants: [down('D5', 'A4'), down('F5', 'C5')],
  },
  {
    event: 'panelOpen',
    kind: 'interface',
    lufs: -40,
    pitchVariance: 0.004,
    note: 'a soft rising two-note bloop (a fifth up)',
    variants: [
      [note('bubble', 'F4', 0), note('bubble', 'C5', 80, 0.9)],
      [note('bubble', 'G4', 0), note('bubble', 'D5', 80, 0.9)],
      [note('bubble', 'D4', 0), note('bubble', 'A4', 80, 0.9)],
    ],
  },
  {
    event: 'panelClose',
    kind: 'interface',
    lufs: -40,
    pitchVariance: 0.004,
    note: 'the same bloop falling (a fifth down)',
    variants: [
      [note('bubble', 'C5', 0, 1, 1, FALL), note('bubble', 'F4', 80, 0.9, 1, FALL)],
      [note('bubble', 'D5', 0, 1, 1, FALL), note('bubble', 'G4', 80, 0.9, 1, FALL)],
      [note('bubble', 'A4', 0, 1, 1, FALL), note('bubble', 'D4', 80, 0.9, 1, FALL)],
    ],
  },
  {
    event: 'subagentPop',
    kind: 'interface',
    lufs: -38,
    pitchVariance: 0.004,
    note: 'a bright but not shrill kalimba pluck (D, F, G or A)',
    variants: ['D5', 'F5', 'G5', 'A5'].map((n) => [note('kalimba', n, 0, 1, 0.45)]),
  },
  {
    event: 'commandClunk',
    kind: 'interface',
    lufs: -37,
    pitchVariance: 0.004,
    note: 'a soft low wooden block (A, C or D)',
    variants: ['A3', 'C4', 'D4'].map((n) => [note('wood', n, 0, 1, 1.4)]),
  },
  {
    event: 'send',
    kind: 'interface',
    lufs: -42,
    pitchVariance: 0.004,
    note: 'a light upward flick as a message goes: a short kalimba note that rises into the fourth above (the message left)',
    variants: [
      [note('kalimba', 'C5', 0, 0.75, 0.3, LIFT), note('kalimba', 'F5', 50, 1, 0.34)],
      [note('kalimba', 'D5', 0, 0.75, 0.3, LIFT), note('kalimba', 'G5', 50, 1, 0.34)],
      [note('kalimba', 'A4', 0, 0.75, 0.3, LIFT), note('kalimba', 'D5', 50, 1, 0.34)],
    ],
  },
  {
    event: 'approvalAllow',
    kind: 'interface',
    lufs: -40,
    pitchVariance: 0.003,
    note: 'the answer to the ding-dong: the same low vibraphone, two short notes rising a fourth (settled, go on)',
    variants: [
      [note('vibes', 'C5', 0, 0.8, 0.16), note('vibes', 'F5', 75, 1, 0.2)],
      [note('vibes', 'A4', 0, 0.8, 0.16), note('vibes', 'D5', 75, 1, 0.2)],
      [note('vibes', 'G4', 0, 0.8, 0.16), note('vibes', 'C5', 75, 1, 0.2)],
    ],
  },
  {
    event: 'approvalDeny',
    kind: 'interface',
    lufs: -42,
    pitchVariance: 0.003,
    note: 'a soft low wooden tok that steps down: declined, no drama',
    variants: [
      [note('wood', 'D4', 0, 1, 1.1), note('wood', 'C4', 80, 0.75, 1.1)],
      [note('wood', 'C4', 0, 1, 1.1), note('wood', 'A3', 80, 0.75, 1.1)],
      [note('wood', 'A3', 0, 1, 1.1), note('wood', 'G3', 80, 0.75, 1.1)],
    ],
  },
  {
    event: 'uiNudge',
    kind: 'interface',
    lufs: -42,
    pitchVariance: 0.003,
    note: 'something the owner just tried did not go through: one short, low felt note that settles a step (much smaller than an agent error)',
    variants: [
      [note('felt', 'C4', 0, 1, 0.16), note('felt', 'A3', 70, 0.7, 0.18)],
      [note('felt', 'D4', 0, 1, 0.16), note('felt', 'C4', 70, 0.7, 0.18)],
      [note('felt', 'A3', 0, 1, 0.16), note('felt', 'G3', 70, 0.7, 0.18)],
    ],
  },
  {
    event: 'coin',
    kind: 'chime',
    lufs: -37,
    pitchVariance: 0.003,
    maxPerSecond: 12,
    stepped: true,
    note: 'a kalimba that climbs the pentatonic one step per clink in a combo (F G A C D F) and rings out on the top',
    variants: [0, 1, 2, 3, 4, 5].map((s) => comboNote(s)),
  },
  {
    event: 'doneChime',
    kind: 'chime',
    lufs: -28,
    pitchVariance: 0.003,
    note: 'a warm rising marimba arpeggio that lands on the tonic (F)',
    variants: [
      [
        note('marimba', 'A4', 0, 0.9, 0.7),
        note('marimba', 'C5', DONE_LAND_MS / 2, 0.95, 0.7),
        note('marimba', 'F5', DONE_LAND_MS, 1, 1.5),
      ],
      [
        note('marimba', 'G4', 0, 0.9, 0.7),
        note('marimba', 'C5', DONE_LAND_MS / 2, 0.95, 0.7),
        note('marimba', 'F5', DONE_LAND_MS, 1, 1.5),
      ],
      [
        note('marimba', 'F4', 0, 0.85, 0.6),
        note('marimba', 'A4', DONE_LAND_MS / 3, 0.9, 0.6),
        note('marimba', 'C5', (DONE_LAND_MS * 2) / 3, 0.95, 0.6),
        note('marimba', 'F5', DONE_LAND_MS, 1, 1.5),
      ],
    ],
  },
  {
    event: 'approvalKnock',
    kind: 'chime',
    lufs: -28,
    pitchVariance: 0.003,
    note: 'a low vibraphone ding-dong, falling a fourth or fifth: noticed without being shrill',
    variants: [
      [note('vibes', 'C5', 0, 0.8, 0.6), note('vibes', 'F4', DONG_MS, 1, 0.8)],
      [note('vibes', 'A4', 0, 0.8, 0.6), note('vibes', 'D4', DONG_MS, 1, 0.8)],
      [note('vibes', 'G4', 0, 0.8, 0.6), note('vibes', 'D4', DONG_MS, 1, 0.8)],
    ],
  },
  {
    event: 'ring',
    kind: 'chime',
    lufs: -31,
    pitchVariance: 0.003,
    note: 'a rising vibraphone ding-dong (a fourth up): a question, an agent is calling',
    variants: [
      [note('vibes', 'D4', 0, 0.85, 0.5), note('vibes', 'G4', 200, 1, 0.7)],
      [note('vibes', 'G4', 0, 0.85, 0.5), note('vibes', 'C5', 200, 1, 0.7)],
      [note('vibes', 'A4', 0, 0.85, 0.5), note('vibes', 'D5', 200, 1, 0.7)],
    ],
  },
  {
    event: 'alarmRing',
    kind: 'chime',
    lufs: -27,
    pitchVariance: 0.003,
    repeat: { count: 3, gapMs: 640 },
    note: 'the workflow alarm: ding-ding-dong on low vibraphone fifths, rung three times, still warm',
    variants: [
      [
        note('vibes', 'C5', 0, 0.8, 0.5),
        note('vibes', 'G5', 0, 0.55, 0.45),
        note('vibes', 'C5', 150, 0.7, 0.5),
        note('vibes', 'G5', 150, 0.5, 0.45),
        note('vibes', 'F4', 300, 1, 0.8),
        note('vibes', 'C5', 300, 0.55, 0.7),
      ],
      [
        note('vibes', 'D5', 0, 0.8, 0.5),
        note('vibes', 'A5', 0, 0.5, 0.45),
        note('vibes', 'D5', 150, 0.7, 0.5),
        note('vibes', 'A5', 150, 0.45, 0.45),
        note('vibes', 'G4', 300, 1, 0.8),
        note('vibes', 'D5', 300, 0.55, 0.7),
      ],
    ],
  },
  {
    event: 'errorThud',
    kind: 'chime',
    lufs: -31,
    pitchVariance: 0.003,
    note: 'a soft low felt-piano thud that settles down a step: never a buzzer',
    variants: [
      [note('felt', 'A3', 0, 1, 0.8), note('felt', 'G3', SIGH_MS, 0.7, 1)],
      [note('felt', 'G3', 0, 1, 0.8), note('felt', 'F3', SIGH_MS, 0.7, 1)],
      [note('felt', 'C4', 0, 1, 0.8), note('felt', 'A3', SIGH_MS, 0.7, 1)],
    ],
  },
  {
    event: 'stingerDone',
    kind: 'stinger',
    lufs: -35,
    pitchVariance: 0.003,
    note: 'a vibraphone and felt-piano bloom on the tonic that enters as the arpeggio lands: the richer resolution',
    variants: [
      [
        note('vibes', 'F5', DONE_LAND_MS, 0.7, 0.7),
        note('vibes', 'C5', DONE_LAND_MS + 10, 0.6, 0.7),
        note('felt', 'F3', DONE_LAND_MS, 0.9, 0.8),
      ],
      [
        note('vibes', 'F5', DONE_LAND_MS, 0.7, 0.7),
        note('vibes', 'A5', DONE_LAND_MS + 15, 0.45, 0.6),
        note('felt', 'F3', DONE_LAND_MS, 0.9, 0.8),
        note('felt', 'C4', DONE_LAND_MS, 0.5, 0.8),
      ],
      [
        note('vibes', 'A4', DONE_LAND_MS, 0.6, 0.7),
        note('vibes', 'F5', DONE_LAND_MS + 5, 0.7, 0.7),
        note('felt', 'F3', DONE_LAND_MS, 0.9, 0.8),
      ],
    ],
  },
  {
    event: 'stingerApproval',
    kind: 'stinger',
    lufs: -35,
    pitchVariance: 0.003,
    note: 'a soft vibraphone fifth that swells in under the dong and hums on',
    variants: [
      [note('vibes', 'C4', DONG_MS, 0.75, 0.8), note('vibes', 'G4', DONG_MS + 12, 0.6, 0.8)],
      [note('vibes', 'D4', DONG_MS, 0.75, 0.8), note('vibes', 'A4', DONG_MS + 12, 0.6, 0.8)],
      [note('vibes', 'F4', DONG_MS, 0.7, 0.8), note('vibes', 'C5', DONG_MS + 12, 0.55, 0.8)],
    ],
  },
  {
    event: 'stingerError',
    kind: 'stinger',
    lufs: -36,
    pitchVariance: 0.003,
    note: 'a slow felt-piano sigh down the scale that settles on A, the relative minor: sympathetic',
    variants: [
      [
        note('felt', 'D4', SIGH_MS + 110, 0.6, 0.7),
        note('felt', 'C4', SIGH_MS + 270, 0.55, 0.7),
        note('felt', 'A3', SIGH_MS + 450, 0.65, 0.85),
      ],
      [
        note('felt', 'C4', SIGH_MS + 110, 0.6, 0.7),
        note('felt', 'A3', SIGH_MS + 270, 0.55, 0.7),
        note('felt', 'F3', SIGH_MS + 450, 0.65, 0.85),
      ],
      [
        note('felt', 'G4', SIGH_MS + 110, 0.5, 0.7),
        note('felt', 'D4', SIGH_MS + 270, 0.55, 0.7),
        note('felt', 'A3', SIGH_MS + 450, 0.65, 0.85),
      ],
    ],
  },
];

export function recipeFor(event: string): CueRecipe | undefined {
  return WARM_RECIPES.find((r) => r.event === event);
}

export function warmId(event: string, variant: number): string {
  return `synth:warm/${event}/${variant}`;
}

export function parseWarmId(id: string): { event: string; variant: number } | null {
  const m = /^synth:warm\/([A-Za-z0-9]+)\/(\d+)$/.exec(id);
  return m ? { event: m[1]!, variant: Number(m[2]) } : null;
}
