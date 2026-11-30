import {
  connectorBlockRects,
  doorSpan,
  type Blueprint,
  type BlueprintRoom,
} from '@shared/home/blueprint';
import { rectsOverlap, type Rect } from '@shared/home/geometry';
import { wallRot } from '@shared/home/placement';

export const BOARD_WIDTH = 2.2;
export const BOARD_HEIGHT = 1.32;
export const BOARD_MOUNT_Y = 0.95;
const SIDE_MARGIN = 0.35;
export const BOARD_READING_DEPTH = 1.0;
const STAIR_GUARD_BAND = 0.12;
/** Keep away from the corners of the room */
const CORNER_MARGIN = 0.4;

type Side = 'minX' | 'maxX' | 'minZ' | 'maxZ';

export interface BoardSpot {
  roomId: string;
  level: 0;
  x: number;
  z: number;
  /** Degrees; the screen faces into the room (the same convention as a wall item) */
  rot: number;
  side: Side;
  width: number;
  height: number;
  mountY: number;
}

export interface TallObstacle {
  rect: Rect;
  // Metres: anything over the screen's bottom edge hides part of it.
  height: number;
}

interface Opening {
  axis: 'x' | 'z';
  at: number;
  lo: number;
  hi: number;
}

function openingsOn(bp: Blueprint, room: BlueprintRoom): Opening[] {
  const floor = bp.floors.find((f) => f.rooms.some((r) => r.id === room.id));
  if (!floor) return [];
  const out: Opening[] = [];
  for (const d of floor.doors) {
    if (!d.rooms.includes(room.id)) continue;
    const [lo, hi] = doorSpan(d);
    out.push({ axis: d.axis, at: d.at, lo, hi });
  }
  for (const w of floor.windows) {
    if (w.roomId !== room.id) continue;
    out.push({ axis: w.axis, at: w.at, lo: w.center - w.width / 2, hi: w.center + w.width / 2 });
  }
  return out;
}

function wallOrder(
  room: BlueprintRoom,
  door: { axis: 'x' | 'z'; at: number; center: number } | null,
): Side[] {
  const r = room.rect;
  if (!door) return ['maxZ', 'minX', 'maxX', 'minZ'];
  if (door.axis === 'z') {
    const opposite: Side = Math.abs(door.at - r.minZ) < 1e-6 ? 'maxZ' : 'minZ';
    const sides: Side[] =
      door.center - r.minX <= r.maxX - door.center ? ['minX', 'maxX'] : ['maxX', 'minX'];
    return [opposite, ...sides];
  }
  const opposite: Side = Math.abs(door.at - r.minX) < 1e-6 ? 'maxX' : 'minX';
  const sides: Side[] =
    door.center - r.minZ <= r.maxZ - door.center ? ['minZ', 'maxZ'] : ['maxZ', 'minZ'];
  return [opposite, ...sides];
}

/** Where the board hangs, or null when no wall of the entry room has a clear stretch */
export function boardPlacement(
  bp: Blueprint,
  obstacles: readonly TallObstacle[] = [],
): BoardSpot | null {
  const floor = bp.floors.find((f) => f.level === 0);
  const room = floor?.rooms.find((r) => r.id === bp.entrance.roomId);
  if (!floor || !room) return null;
  const front =
    floor.doors.find((d) => d.rooms.includes(room.id) && d.rooms.includes('outside')) ?? null;
  const door = front ? { axis: front.axis, at: front.at, center: front.center } : null;
  const openings = openingsOn(bp, room);
  const blocks: Rect[] = bp.connectors.flatMap((c) => {
    const g = c.kind === 'stairs' ? STAIR_GUARD_BAND : 0;
    return connectorBlockRects(c, 0).map((b) => ({
      minX: b.minX - g,
      maxX: b.maxX + g,
      minZ: b.minZ - g,
      maxZ: b.maxZ + g,
    }));
  });
  const r = room.rect;
  const tall = obstacles.filter((o) => o.height > BOARD_MOUNT_Y);
  const half = BOARD_WIDTH / 2;

  let best: { spot: BoardSpot; score: number } | null = null;
  wallOrder(room, door).forEach((side, rank) => {
    const alongX = side === 'minZ' || side === 'maxZ';
    const lo = (alongX ? r.minX : r.minZ) + CORNER_MARGIN + half;
    const hi = (alongX ? r.maxX : r.maxZ) - CORNER_MARGIN - half;
    const wallAt =
      side === 'minX' ? r.minX : side === 'maxX' ? r.maxX : side === 'minZ' ? r.minZ : r.maxZ;
    const target = door
      ? alongX
        ? door.axis === 'z'
          ? door.center
          : (r.minX + r.maxX) / 2
        : door.axis === 'x'
          ? door.center
          : (r.minZ + r.maxZ) / 2
      : (lo + hi) / 2;
    for (let c = Math.ceil(lo * 4) / 4; c <= hi + 1e-9; c += 0.25) {
      const span = { lo: c - half - SIDE_MARGIN, hi: c + half + SIDE_MARGIN };
      const along = alongX ? { minX: span.lo, maxX: span.hi } : { minZ: span.lo, maxZ: span.hi };
      // nothing may cut the wall here: a door or window on this wall line
      const cut = openings.some(
        (o) =>
          o.axis === (alongX ? 'z' : 'x') &&
          Math.abs(o.at - wallAt) < 1e-6 &&
          o.lo < span.hi &&
          o.hi > span.lo,
      );
      if (cut) continue;
      // the screen's footprint against the wall (0.6 m deep), for stairs and tall furniture
      const foot: Rect = alongX
        ? {
            ...(along as { minX: number; maxX: number }),
            minZ: side === 'minZ' ? wallAt : wallAt - 0.7,
            maxZ: side === 'minZ' ? wallAt + 0.7 : wallAt,
          }
        : {
            ...(along as { minZ: number; maxZ: number }),
            minX: side === 'minX' ? wallAt : wallAt - 0.7,
            maxX: side === 'minX' ? wallAt + 0.7 : wallAt,
          };
      const reading: Rect = alongX
        ? {
            ...(along as { minX: number; maxX: number }),
            minZ: side === 'minZ' ? wallAt : wallAt - BOARD_READING_DEPTH,
            maxZ: side === 'minZ' ? wallAt + BOARD_READING_DEPTH : wallAt,
          }
        : {
            ...(along as { minZ: number; maxZ: number }),
            minX: side === 'minX' ? wallAt : wallAt - BOARD_READING_DEPTH,
            maxX: side === 'minX' ? wallAt + BOARD_READING_DEPTH : wallAt,
          };
      if (blocks.some((b) => rectsOverlap(b, reading))) continue;
      if (tall.some((t) => rectsOverlap(t.rect, foot))) continue;
      const score = rank * 100 + Math.abs(c - target);
      if (!best || score < best.score) {
        best = {
          score,
          spot: {
            roomId: room.id,
            level: 0,
            x: alongX ? c : wallAt,
            z: alongX ? wallAt : c,
            rot: wallRot(side),
            side,
            width: BOARD_WIDTH,
            height: BOARD_HEIGHT,
            mountY: BOARD_MOUNT_Y,
          },
        };
      }
    }
  });
  return (best as { spot: BoardSpot } | null)?.spot ?? null;
}
