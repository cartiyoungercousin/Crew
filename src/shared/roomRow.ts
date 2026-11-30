export type DoorSide = 'left' | 'right';

export const ROW_WRAPS = false;

export interface RowRoom {
  id: string;
  name: string;
}

export interface RowNeighbour {
  id: string;
  name: string;
}

export interface RoomRow {
  /** Where the shown room stands in the row (0 = first), or -1 when it is not in the row */
  index: number;
  /** How many rooms the row has */
  count: number;
  left: RowNeighbour | null;
  right: RowNeighbour | null;
}

export const oppositeSide = (side: DoorSide): DoorSide => (side === 'left' ? 'right' : 'left');

// The neighbours of the shown room. A room that is not in the row (or no room at all) has none.
export function roomRow(rooms: readonly RowRoom[], currentId: string | null): RoomRow {
  const index = currentId === null ? -1 : rooms.findIndex((r) => r.id === currentId);
  if (index < 0) return { index: -1, count: rooms.length, left: null, right: null };
  const pick = (r: RowRoom | undefined): RowNeighbour | null =>
    r ? { id: r.id, name: r.name } : null;
  return {
    index,
    count: rooms.length,
    left: pick(rooms[index - 1]),
    right: pick(rooms[index + 1]),
  };
}

export function neighbourOn(row: RoomRow, side: DoorSide): RowNeighbour | null {
  return side === 'left' ? row.left : row.right;
}

export function stepRoomId(
  rooms: readonly RowRoom[],
  currentId: string | null,
  side: DoorSide,
): string | null {
  return neighbourOn(roomRow(rooms, currentId), side)?.id ?? null;
}

export function sideToward(
  rooms: readonly Pick<RowRoom, 'id'>[],
  fromId: string | null,
  toId: string | null,
): DoorSide | null {
  if (fromId === null || toId === null || fromId === toId) return null;
  const from = rooms.findIndex((r) => r.id === fromId);
  const to = rooms.findIndex((r) => r.id === toId);
  if (from < 0 || to < 0) return null;
  return to > from ? 'right' : 'left';
}

// What the doors of the shown room look like at build time: which sides have a door and the name
// each carries
export interface DoorLabels {
  left: string | null;
  right: string | null;
}

export function doorLabels(row: RoomRow): DoorLabels {
  return { left: row.left?.name ?? null, right: row.right?.name ?? null };
}

export const doorKey = (labels: DoorLabels): string =>
  `${labels.left !== null ? 'L' : '-'}${labels.right !== null ? 'R' : '-'}`;

// The hover tooltip and the accessible name of a door.
export const doorTooltip = (name: string): string => `Go to ${name}`;

export function clipName(name: string, max: number): string {
  const text = name.trim().replace(/\s+/g, ' ');
  if (max < 2) return text.slice(0, Math.max(0, max));
  return text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`;
}

export function fitText(text: string, maxWidth: number, measure: (s: string) => number): string {
  const clean = text.trim().replace(/\s+/g, ' ');
  if (clean === '' || measure(clean) <= maxWidth) return clean;
  const ellipsis = '…';
  let lo = 0;
  let hi = clean.length;
  // the largest n with measure(clean.slice(0, n) + ellipsis) <= maxWidth (binary search
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (measure(clean.slice(0, mid).trimEnd() + ellipsis) <= maxWidth) lo = mid;
    else hi = mid - 1;
  }
  return lo === 0 ? ellipsis : clean.slice(0, lo).trimEnd() + ellipsis;
}
