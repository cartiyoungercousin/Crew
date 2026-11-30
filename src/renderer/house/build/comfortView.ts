import type { ActivityKind } from '@shared/home/activities';
import { COZY_ROOM_COMFORT, type ComfortReport } from '@shared/home/comfort';
import { RULES, comfortMultiplier } from '@shared/home/economy';

export const HEARTS = 5;
// Home Comfort at which the bonus is full (and the "Cozy home" achievement is earned).
export const FULL_HOME_COMFORT = RULES.comfortBonusMax * RULES.comfortPerBonusPoint;

export interface Hearts {
  full: number;
  half: boolean;
  empty: number;
}

export function heartsFor(value: number, max: number): Hearts {
  const halves = Math.max(
    0,
    Math.min(HEARTS * 2, Math.round((Math.max(0, value) / max) * HEARTS * 2)),
  );
  const full = Math.floor(halves / 2);
  const half = halves % 2 === 1;
  return { full, half, empty: HEARTS - full - (half ? 1 : 0) };
}

export function bonusPercent(comfort: number): number {
  return Math.round((comfortMultiplier(comfort) - 1) * 100);
}

/** The Beans a work reward of `base` gains from Comfort (rounded down, like the ledger) */
export function bonusOnReward(base: number, comfort: number): number {
  return Math.floor(base * comfortMultiplier(comfort)) - base;
}

export interface ComfortMeter {
  home: number;
  homeHearts: Hearts;
  bonusPct: number;
  toFull: number;
  room: { id: string; comfort: number; hearts: Hearts; cozy: boolean } | null;
  // Change against the saved house (build mode's draft), 0 when nothing changed.
  delta: number;
  // One plain sentence for the tooltip.
  line: string;
}

export function comfortMeter(
  report: ComfortReport,
  roomId: string | null,
  saved?: ComfortReport,
): ComfortMeter {
  const home = Math.max(0, report.home);
  const roomEntry = roomId ? report.rooms.find((r) => r.roomId === roomId) : undefined;
  const room = roomEntry
    ? {
        id: roomEntry.roomId,
        comfort: roomEntry.comfort,
        hearts: heartsFor(roomEntry.comfort, COZY_ROOM_COMFORT),
        cozy: roomEntry.comfort >= COZY_ROOM_COMFORT,
      }
    : null;
  const bonusPct = bonusPercent(home);
  const delta = saved ? home - Math.max(0, saved.home) : 0;
  const toFull = Math.max(0, FULL_HOME_COMFORT - home);
  const fullPct = RULES.comfortBonusMax * 100;
  const line =
    bonusPct >= fullPct
      ? `Comfort ${home}: the full +${bonusPct}% on work Beans.`
      : `Comfort ${home}: +${bonusPct}% on work Beans. ${toFull} more for the full +${fullPct}%.`;
  return {
    home,
    homeHearts: heartsFor(home, FULL_HOME_COMFORT),
    bonusPct,
    toFull,
    room,
    delta,
    line,
  };
}

export const RELAXED_KINDS: readonly ActivityKind[] = [
  'reading',
  'console',
  'coffeeChat',
  'sunbathe',
  'garden',
];

export function stationComfort(kind: ActivityKind, roomComfort: number): number {
  const c = Math.max(0, roomComfort);
  return RELAXED_KINDS.includes(kind) ? c * 1.5 : c;
}
