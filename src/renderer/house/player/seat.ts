export type SeatedMode = 'sit' | 'lie' | 'station';

export function isSeated(mode: string): mode is SeatedMode {
  return mode === 'sit' || mode === 'lie' || mode === 'station';
}

export const SEATED_PROMPT = { key: 'E', text: 'Stand up (or walk, or Esc)' } as const;

const MOVE = new Set(['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright']);

// A key (KeyboardEvent.key, lower case) that gets a seated player up: E, Esc, Space or any walking
// key.
export function seatedKeyStands(key: string): boolean {
  return key === 'e' || key === 'escape' || key === ' ' || MOVE.has(key);
}

export function lockLossStands(
  seated: boolean,
  releasedByHouse: boolean,
  windowFocused: boolean,
): boolean {
  return seated && !releasedByHouse && windowFocused;
}

export interface Point2 {
  x: number;
  z: number;
}

export function standUpCandidates(
  mode: SeatedMode,
  feet: Point2,
  facing: number,
  standAt: Point2 | null,
): Point2[] {
  const step = mode === 'station' ? -0.75 : 0.75;
  const out: Point2[] = [];
  if (standAt) out.push({ x: standAt.x, z: standAt.z });
  out.push({ x: feet.x + Math.sin(facing) * step, z: feet.z + Math.cos(facing) * step });
  out.push({ x: feet.x, z: feet.z });
  return out;
}
