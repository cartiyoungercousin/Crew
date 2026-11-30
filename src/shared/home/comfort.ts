import { rectArea, type Rect } from './geometry';

export const REPEAT_FACTORS = [1, 0.6, 0.3, 0.15] as const;

export interface ComfortInput {
  itemId: string;
  // The catalog item's comfort value.
  comfort: number;
}

export interface RoomComfortInput {
  roomId: string;
  rect: Rect;
  outdoor: boolean;
  items: readonly ComfortInput[];
}

export function roomComfort(items: readonly ComfortInput[]): number {
  const byItem = new Map<string, number[]>();
  for (const it of items) {
    if (!(it.comfort > 0)) continue;
    const list = byItem.get(it.itemId) ?? [];
    list.push(it.comfort);
    byItem.set(it.itemId, list);
  }
  let sum = 0;
  for (const values of byItem.values()) {
    values.sort((a, b) => b - a);
    values.forEach((v, i) => {
      sum += v * (REPEAT_FACTORS[i] ?? 0);
    });
  }
  return Math.round(sum * 10) / 10;
}

export interface ComfortReport {
  rooms: { roomId: string; comfort: number }[];
  /** Area-weighted average, rounded to a whole number (this is what the bonus and badges use) */
  home: number;
}

export function homeComfort(rooms: readonly RoomComfortInput[]): ComfortReport {
  let weighted = 0;
  let area = 0;
  const out = rooms.map((r) => {
    const c = roomComfort(r.items);
    const a = rectArea(r.rect) * (r.outdoor ? 0.5 : 1);
    weighted += c * a;
    area += a;
    return { roomId: r.roomId, comfort: c };
  });
  return { rooms: out, home: area > 0 ? Math.round(weighted / area) : 0 };
}

// rooms at or above this comfort get the relaxed idle variants and pets nap there.
export const COZY_ROOM_COMFORT = 60;
