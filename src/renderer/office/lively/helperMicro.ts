export const MICRO_REFS = [
  'proc:idle.lookAround',
  'proc:idle.stretch',
  'proc:react.phew',
  'proc:react.fistPump',
] as const;

export type MicroRef = (typeof MICRO_REFS)[number];

// What an animal helper does at its spot instead (it sits): a look round, a yawn, a stretch.
export const ANIMAL_MICRO_REFS = [
  'proc:animal.sitLook',
  'proc:animal.sitYawn',
  'proc:animal.sitStretch',
] as const;

export const MICRO_EVERY_S: readonly [number, number] = [12, 30];

export function microDelay(random: () => number): number {
  return MICRO_EVERY_S[0] + random() * (MICRO_EVERY_S[1] - MICRO_EVERY_S[0]);
}
