export const START_QUIET_MS = 1500;

export interface EffectGate {
  stopped: boolean;
  ready: boolean;
  /** The engine is muted or faded out */
  silenced: boolean;
  muted: boolean;
  master: number;
  sfx: number;
  /** Milliseconds since the audio system started */
  sinceStartMs: number;
}

export function canPlayEffect(g: EffectGate): boolean {
  if (g.stopped || !g.ready || g.silenced) return false;
  if (g.muted || g.master <= 0 || g.sfx <= 0) return false;
  return g.sinceStartMs >= START_QUIET_MS;
}

export const VISIBLE_ONLY: ReadonlySet<string> = new Set([
  'send',
  'approvalAllow',
  'approvalDeny',
  'uiNudge',
  'purchase',
  'levelUp',
  'rankUp',
  'roomSwitch',
  'unmute',
]);

export function visibleEnough(event: string, hidden: boolean, desk: boolean): boolean {
  return !VISIBLE_ONLY.has(event) || !hidden || desk;
}

export const CLASSIC_FALLBACK: Readonly<Record<string, string | null>> = {
  toggleOn: 'toggle',
  toggleOff: 'toggle',
  send: 'subagentPop',
  approvalAllow: 'toggle',
  approvalDeny: 'press',
  uiNudge: null,
};

/** The event to play for a name: itself when the style has it, else its fallback (null = nothing) */
export function resolveEvent(name: string, has: (event: string) => boolean): string | null {
  if (has(name)) return name;
  const fallback = CLASSIC_FALLBACK[name];
  return fallback && has(fallback) ? fallback : null;
}

export const PURCHASE_CLINKS: readonly { step: number; atMs: number }[] = [
  { step: 0, atMs: 0 },
  { step: 2, atMs: 160 },
];
/** A new level or rank: four clinks rising and resolving on the ringing top note */
export const LEVEL_CLINKS: readonly { step: number; atMs: number }[] = [0, 2, 3, 5].map(
  (step, i) => ({ step, atMs: i * 160 }),
);
// The trip through a door to another room: the cloth whoosh, softly, as the iris closes.
export const ROOM_SWITCH = { event: 'handoffWhoosh', gain: 0.45 } as const;
// The click that says the sound is back, this long after unmuting (the master level is still rising
// before it).
export const UNMUTE_CLICK_DELAY_MS = 140;
