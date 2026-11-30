import { describe, expect, it } from 'vitest';
import { TIER_IDS, connectorBlockRects, doorSpan } from '@shared/home/blueprint';
import { loadBlueprints } from '@shared/home/blueprints';
import { rectsOverlap } from '@shared/home/geometry';
import {
  BOARD_HEIGHT,
  BOARD_MOUNT_Y,
  BOARD_OPEN_DEPTH,
  BOARD_READING_DEPTH,
  BOARD_WIDTH,
  boardPlacement,
} from './boardPlacement';

const bps = loadBlueprints();

describe('where the house board hangs', () => {
  it.each(TIER_IDS)('%s: on a clear stretch of wall in the entry room, facing in', (tier) => {
    const bp = bps[tier];
    const spot = boardPlacement(bp);
    expect(spot, tier).not.toBeNull();
    const s = spot!;
    const floor = bp.floors.find((f) => f.level === 0)!;
    const room = floor.rooms.find((r) => r.id === bp.entrance.roomId)!;
    expect(s.roomId).toBe(room.id);
    expect(s.width).toBe(BOARD_WIDTH);
    expect(s.height).toBe(BOARD_HEIGHT);
    expect(s.mountY).toBe(BOARD_MOUNT_Y);
    // on the wall line, inside the wall's length
    const r = room.rect;
    const half = BOARD_WIDTH / 2;
    if (s.side === 'minZ' || s.side === 'maxZ') {
      expect(s.z).toBe(s.side === 'minZ' ? r.minZ : r.maxZ);
      expect(s.x - half).toBeGreaterThanOrEqual(r.minX);
      expect(s.x + half).toBeLessThanOrEqual(r.maxX);
    } else {
      expect(s.x).toBe(s.side === 'minX' ? r.minX : r.maxX);
      expect(s.z - half).toBeGreaterThanOrEqual(r.minZ);
      expect(s.z + half).toBeLessThanOrEqual(r.maxZ);
    }
    // faces into the room
    expect({ minX: 90, maxX: 270, minZ: 0, maxZ: 180 }[s.side]).toBe(s.rot);
  });

  it.each(TIER_IDS)('%s: never over a door or a window, never on the stairs', (tier) => {
    const bp = bps[tier];
    const s = boardPlacement(bp)!;
    const floor = bp.floors.find((f) => f.level === 0)!;
    const alongX = s.side === 'minZ' || s.side === 'maxZ';
    const lo = (alongX ? s.x : s.z) - BOARD_WIDTH / 2;
    const hi = (alongX ? s.x : s.z) + BOARD_WIDTH / 2;
    const wallAt = alongX ? s.z : s.x;
    for (const d of floor.doors.filter((d) => d.rooms.includes(s.roomId))) {
      if (d.axis !== (alongX ? 'z' : 'x') || Math.abs(d.at - wallAt) > 1e-6) continue;
      const [a, b] = doorSpan(d);
      expect(a >= hi || b <= lo, `${tier} door ${d.id}`).toBe(true);
    }
    for (const w of floor.windows.filter((w) => w.roomId === s.roomId)) {
      if (w.axis !== (alongX ? 'z' : 'x') || Math.abs(w.at - wallAt) > 1e-6) continue;
      expect(
        w.center - w.width / 2 >= hi || w.center + w.width / 2 <= lo,
        `${tier} window ${w.id}`,
      ).toBe(true);
    }
    // nothing of a stair (flight, landing, well) in the floor in front of it where people stand to
    // read it
    const D = BOARD_READING_DEPTH;
    const foot = alongX
      ? { minX: lo, maxX: hi, minZ: s.z - D, maxZ: s.z + D }
      : { minX: s.x - D, maxX: s.x + D, minZ: lo, maxZ: hi };
    for (const c of bp.connectors)
      for (const rc of connectorBlockRects(c, 0))
        expect(rectsOverlap(rc, foot), `${tier} ${c.id}`).toBe(false);
  });

  it.each(['tower', 'skyscraper', 'estate'] as const)(
    '%s: not squeezed into a narrow aisle beside the elevator or the stairs',
    (tier) => {
      const bp = bps[tier];
      const s = boardPlacement(bp)!;
      const D = BOARD_OPEN_DEPTH;
      const half = BOARD_WIDTH / 2;
      const open =
        s.side === 'minZ' || s.side === 'maxZ'
          ? { minX: s.x - half, maxX: s.x + half, minZ: s.z - D, maxZ: s.z + D }
          : { minX: s.x - D, maxX: s.x + D, minZ: s.z - half, maxZ: s.z + half };
      for (const c of bp.connectors.filter((q) => q.levels.includes(0)))
        expect(rectsOverlap(c.rect, open), `${tier} ${c.id}`).toBe(false);
    },
  );

  it('the Cottage board is on the living-room wall facing the front door', () => {
    const bp = bps.cottage;
    const s = boardPlacement(bp)!;
    const front = bp.floors[0]!.doors.find((d) => d.id === 'front')!;
    expect(front.axis).toBe('z');
    // the door is in the wall at z = 6, so the wall that faces it is the far one
    expect(s.side).toBe('maxZ');
    expect(Math.abs(s.x - front.center)).toBeLessThanOrEqual(2);
  });

  it('prefers the wall that faces the door, and moves along it to clear a doorway', () => {
    const s = boardPlacement(bps.cottage)!;
    expect(s.z).toBe(12);
    // the kitchen doorway (x 16..18, 2 m) is on that wall: the board starts after it
    expect(s.x - BOARD_WIDTH / 2).toBeGreaterThanOrEqual(18);
  });

  it('tall furniture in front of a stretch moves the board to the next free one', () => {
    const bp = bps.cottage;
    const free = boardPlacement(bp)!;
    const blocked = boardPlacement(bp, [
      {
        rect: { minX: free.x - 1.5, maxX: free.x + 1.5, minZ: free.z - 0.6, maxZ: free.z - 0.1 },
        height: 1.9,
      },
    ]);
    expect(blocked).not.toBeNull();
    expect(blocked!.side === free.side && blocked!.x === free.x && blocked!.z === free.z).toBe(
      false,
    );
    // a low table does not hide a screen hung at a metre
    const low = boardPlacement(bp, [
      {
        rect: { minX: free.x - 1, maxX: free.x + 1, minZ: free.z - 0.6, maxZ: free.z - 0.1 },
        height: 0.5,
      },
    ]);
    expect(low).toEqual(free);
  });

  it('never over a shelf, unless the owner covered every wall', () => {
    const bp = bps.cottage;
    const free = boardPlacement(bp)!;
    // a small wall shelf, far too low to count as tall furniture
    const shelf = {
      rect: { minX: free.x - 0.4, maxX: free.x + 0.4, minZ: free.z - 0.3, maxZ: free.z },
      height: 0.35,
      wall: true,
    };
    const moved = boardPlacement(bp, [shelf])!;
    const over =
      moved.side === free.side &&
      moved.x - BOARD_WIDTH / 2 < shelf.rect.maxX &&
      moved.x + BOARD_WIDTH / 2 > shelf.rect.minX;
    expect(over).toBe(false);
    const r = bp.floors[0]!.rooms.find((q) => q.id === bp.entrance.roomId)!.rect;
    expect(boardPlacement(bp, [{ rect: r, height: 0.35, wall: true }])).toEqual(free);
  });

  it('returns null when no wall of the entry room has room for it', () => {
    const tiny = structuredClone(bps.cottage);
    const room = tiny.floors[0]!.rooms.find((r) => r.id === tiny.entrance.roomId)!;
    room.rect = { minX: 15, maxX: 16.5, minZ: 6, maxZ: 7.5 };
    expect(boardPlacement(tiny)).toBeNull();
  });
});
