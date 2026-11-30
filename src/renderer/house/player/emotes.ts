// The emote wheel of the first-person player (Crew House C6)

export type EmoteId = 'wave' | 'thumbs' | 'dance' | 'sit';

export interface EmoteDef {
  id: EmoteId;
  label: string;
  ref: string | null;
  seconds: number;
  slot: 0 | 1 | 2 | 3;
  key: '1' | '2' | '3' | '4';
}

export const EMOTES: readonly EmoteDef[] = [
  { id: 'wave', label: 'Wave', ref: 'proc:wave', seconds: 2.4, slot: 0, key: '1' },
  {
    id: 'thumbs',
    label: 'Thumbs up',
    ref: 'proc:celebrate.thumbsUp',
    seconds: 3.1,
    slot: 1,
    key: '2',
  },
  { id: 'dance', label: 'Dance', ref: 'clip:Dance_Loop', seconds: 6, slot: 2, key: '3' },
  { id: 'sit', label: 'Sit', ref: null, seconds: 0, slot: 3, key: '4' },
];

/** Pixels of mouse travel before a slot is chosen (a tap of Q with no movement chooses nothing) */
export const WHEEL_DEAD_ZONE = 36;

export function wheelSlot(dx: number, dy: number): 0 | 1 | 2 | 3 | null {
  if (Math.hypot(dx, dy) < WHEEL_DEAD_ZONE) return null;
  // screen y grows downward: up is dy < 0
  const angle = Math.atan2(dx, -dy); // 0 = up, +90 degrees = right
  const quarter = Math.round(angle / (Math.PI / 2));
  return (((quarter % 4) + 4) % 4) as 0 | 1 | 2 | 3;
}

export function emoteAtSlot(slot: number | null): EmoteDef | null {
  return slot === null ? null : (EMOTES.find((e) => e.slot === slot) ?? null);
}

export function emoteByKey(key: string): EmoteDef | null {
  return EMOTES.find((e) => e.key === key) ?? null;
}
