export const MAX_ROOM_LEVEL = 10;

import { levelPrice } from './pricing';

export const LEVEL_DESIGN_TOTALS: readonly number[] = [
  0, 0, 1_000, 3_000, 6_000, 10_000, 16_000, 25_000, 40_000, 65_000, 100_000,
];

/** Beans spent in total to reach each level (index = level; level 1 is free) */
export const LEVEL_TOTALS: readonly number[] = LEVEL_DESIGN_TOTALS.map(levelPrice);

export function isRoomLevel(value: unknown): value is number {
  return (
    typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= MAX_ROOM_LEVEL
  );
}

/** Cumulative Beans for a level (0 for level 1 and below) */
export function levelTotal(level: number): number {
  if (!isRoomLevel(level)) return level > MAX_ROOM_LEVEL ? (LEVEL_TOTALS[MAX_ROOM_LEVEL] ?? 0) : 0;
  return LEVEL_TOTALS[level] ?? 0;
}

export function stepCost(level: number): number {
  if (!isRoomLevel(level) || level <= 1) return 0;
  return levelTotal(level) - levelTotal(level - 1);
}

export function nextLevel(level: number): number | null {
  return isRoomLevel(level) && level < MAX_ROOM_LEVEL ? level + 1 : null;
}

export interface RoomGrowth {
  x: number;
  z: number;
}

export function growthMetres(level: number): number {
  return isRoomLevel(level) ? Math.floor(level / 2) : 0;
}

export function roomGrowth(level: number): RoomGrowth {
  const g = growthMetres(level);
  return { x: g, z: g };
}

export const WINDOW_VIEWS = ['none', 'city', 'forest', 'sea'] as const;
export type WindowView = (typeof WINDOW_VIEWS)[number];
export const LIGHT_MOODS = ['default', 'warm', 'fairy', 'neon'] as const;
export type LightMood = (typeof LIGHT_MOODS)[number];

export const WINDOW_VIEW_LEVEL = 4;
export const LIGHT_MOOD_LEVEL = 7;
export const LOFT_LEVEL = 9;
export const LEGENDARY_LEVEL = 10;

export const VIEW_NAMES: Readonly<Record<WindowView, string>> = {
  none: 'Open sky',
  city: 'City',
  forest: 'Forest',
  sea: 'Sea',
};
export const MOOD_NAMES: Readonly<Record<LightMood, string>> = {
  default: 'Daylight',
  warm: 'Warm lamps',
  fairy: 'Fairy lights',
  neon: 'Neon strip',
};

export const isWindowView = (v: unknown): v is WindowView =>
  typeof v === 'string' && (WINDOW_VIEWS as readonly string[]).includes(v);
export const isLightMood = (v: unknown): v is LightMood =>
  typeof v === 'string' && (LIGHT_MOODS as readonly string[]).includes(v);

export function viewAllowed(level: number, view: WindowView): boolean {
  return view === 'none' || level >= WINDOW_VIEW_LEVEL;
}
export function moodAllowed(level: number, mood: LightMood): boolean {
  return mood === 'default' || level >= LIGHT_MOOD_LEVEL;
}
export const hasLoft = (level: number): boolean => level >= LOFT_LEVEL;
export const hasGoldPlate = (level: number): boolean => level >= LEGENDARY_LEVEL;
