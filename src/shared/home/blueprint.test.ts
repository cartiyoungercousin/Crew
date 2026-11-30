import { describe, expect, it } from 'vitest';
import {
  connectedAcross,
  connectedRooms,
  connectorBlockRects,
  doorsOf,
  levelOf,
  levelOfOpening,
  levelRooms,
  levelsOf,
  roomAt,
  roomsOf,
  starterWorkSeats,
  validateBlueprint,
  windowsOf,
  type Blueprint,
} from './blueprint';
import { flatBlueprint, twoRoomBlueprint } from './fixtures';
import { loadBlueprints } from './blueprints';

const clone = <T>(b: T): T => JSON.parse(JSON.stringify(b)) as T;
const seatsOf = (id: string): number => (id === 'desk' ? 1 : 0);
const paths = (b: unknown): string[] => {
  const r = validateBlueprint(b, { seatsOf });
  return r.ok ? [] : r.issues.map((i) => `${i.path}: ${i.message}`);
};
const has = (list: string[], text: string): boolean => list.some((x) => x.includes(text));

const house = loadBlueprints().house;
const villa = loadBlueprints().villa;
const tower = loadBlueprints().tower;

describe('blueprint v2: shape', () => {
  it('accepts the flat and two-room fixtures', () => {
    expect(paths(flatBlueprint)).toEqual([]);
    expect(paths(twoRoomBlueprint)).toEqual([]);
  });

  it('rejects non-objects, schema 1 files, a wrong style and another lot size', () => {
    expect(validateBlueprint(null).ok).toBe(false);
    const b = clone(flatBlueprint) as unknown as Record<string, unknown>;
    b.schema = 1;
    expect(has(paths(b), 'schema')).toBe(true);
    const style = clone(flatBlueprint);
    style.style = 'villa';
    expect(has(paths(style), 'style')).toBe(true);
    const lot = clone(flatBlueprint);
    lot.lot.w = 30;
    expect(has(paths(lot), 'same 40 x 48 m lot')).toBe(true);
  });

  it('maxDesks and overflowRoomId are gone: extra fields are simply not part of the type', () => {
    const b = clone(flatBlueprint) as unknown as Record<string, unknown>;
    expect('maxDesks' in b).toBe(false);
    expect('overflowRoomId' in b).toBe(false);
  });
});

describe('blueprint v2: rooms, doors and windows per level', () => {
  it('rooms must be on the grid, big enough, in the lot and not overlap (per level)', () => {
    const b = clone(twoRoomBlueprint);
    b.floors[0]!.rooms[1]!.rect.minX = 12.1; // off grid and overlapping
    const p = paths(b);
    expect(has(p, 'on the 0.25 m grid')).toBe(true);
    expect(has(p, 'overlap')).toBe(true);
    const tiny = clone(flatBlueprint);
    tiny.floors[0]!.rooms[0]!.rect = { minX: 0, maxX: 1.5, minZ: 0, maxZ: 12.5 };
    expect(has(paths(tiny), 'at least 2 m')).toBe(true);
    const out = clone(flatBlueprint);
    out.floors[0]!.rooms[0]!.rect.maxX = 45;
    expect(has(paths(out), 'inside the lot')).toBe(true);
  });

  it('room ids are unique across levels', () => {
    const b = clone(house);
    b.floors[1]!.rooms[0]!.id = 'living';
    expect(has(paths(b), 'duplicate room id "living"')).toBe(true);
  });

  it('doors must sit on a shared wall, keep jambs, and have the width of their module', () => {
    const b = clone(twoRoomBlueprint);
    b.floors[0]!.doors[1]!.at = 11; // not a wall of either room
    expect(has(paths(b), 'not on a wall')).toBe(true);
    const c = clone(twoRoomBlueprint);
    c.floors[0]!.doors[1]!.center = 0.5;
    expect(has(paths(c), 'runs past')).toBe(true);
    const d = clone(twoRoomBlueprint);
    d.floors[0]!.doors[1]!.width = 0.7;
    expect(has(paths(d), 'module d100 is 1 m wide')).toBe(true);
    const e = clone(twoRoomBlueprint) as unknown as {
      floors: { doors: Record<string, unknown>[] }[];
    };
    e.floors[0]!.doors[1]!.module = 'd999';
    expect(has(paths(e), 'unknown door module')).toBe(true);
  });

  it('door and window centres put the module edges on the 0.25 grid', () => {
    const b = clone(twoRoomBlueprint);
    b.floors[0]!.doors[1]!.center = 6.1;
    expect(has(paths(b), 'edges must be on the 0.25 m grid')).toBe(true);
    const w = clone(flatBlueprint);
    w.floors[0]!.windows[0]!.center = 5.6;
    expect(has(paths(w), 'edges must be on the 0.25 m grid')).toBe(true);
  });

  it('a garage door is an exterior door, floor-to-ceiling glass starts at the Villa, openings may not overlap', () => {
    const g = clone(twoRoomBlueprint);
    g.floors[0]!.doors[1]!.module = 'g300';
    g.floors[0]!.doors[1]!.width = 3;
    expect(has(paths(g), 'g300 is an exterior door')).toBe(true);
    const f = clone(flatBlueprint);
    f.floors[0]!.windows[0]!.module = 'f200';
    expect(has(paths(f), 'starts at the Villa')).toBe(true);
    const o = clone(flatBlueprint);
    o.floors[0]!.windows.push({ ...o.floors[0]!.windows[0]!, id: 'w2', center: 6 });
    expect(has(paths(o), 'overlap')).toBe(true);
  });

  it('every room needs a door path from the entrance', () => {
    const b = clone(twoRoomBlueprint);
    b.floors[0]!.doors.pop();
    expect(has(paths(b), 'room "lounge" has no door path')).toBe(true);
    const f = twoRoomBlueprint.floors[0]!;
    expect([...connectedRooms(f.rooms, f.doors, 'work')].sort()).toEqual(['lounge', 'work']);
  });
});

describe('blueprint v2: floors, support and connectors', () => {
  it('floors must be 1-12, unique, contiguous, include level 0 and be sorted', () => {
    const none = clone(flatBlueprint);
    none.floors = [];
    expect(has(paths(none), 'floors')).toBe(true);
    const gap = clone(house);
    gap.floors[1]!.level = 3;
    expect(has(paths(gap), 'contiguous')).toBe(true);
    const noGround = clone(house);
    noGround.floors[0]!.level = 1;
    noGround.floors[1]!.level = 2;
    expect(has(paths(noGround), 'must include level 0')).toBe(true);
    const dup = clone(house);
    dup.floors[1]!.level = 0;
    expect(has(paths(dup), 'duplicate level')).toBe(true);
  });

  it('an upper room must stand on the level below (the support rule)', () => {
    const b = clone(house);
    b.floors[1]!.rooms[1]!.rect = { minX: 15, maxX: 21, minZ: 6, maxZ: 25 };
    expect(has(paths(b), 'rooms.bedroom1: is not supported')).toBe(true);
  });

  it('a basement must lie inside the ground floor', () => {
    const b = clone(villa);
    b.floors[0]!.rooms[0]!.rect = { minX: 0, maxX: 10, minZ: 0, maxZ: 8 };
    expect(has(paths(b), 'basement must lie inside the ground floor')).toBe(true);
  });

  it('every level must be reachable: a missing connector cuts the upper floor off', () => {
    const b = clone(house);
    b.connectors = [];
    expect(has(paths(b), 'room "bedroom1" has no door path from the entrance')).toBe(true);
  });

  it('connectors: stairs join exactly two adjacent levels, the module sets the footprint, entries sit outside', () => {
    const s = clone(villa);
    s.connectors[1]!.levels = [-1, 0, 1];
    expect(has(paths(s), 'stairs join exactly two levels')).toBe(true);
    const size = clone(house);
    size.connectors[0]!.rect.maxZ += 0.5;
    expect(has(paths(size), 'stairStraight is 1.25 x 4.25 m')).toBe(true);
    const yaw = clone(house);
    yaw.connectors[0]!.yaw = 90;
    expect(has(paths(yaw), 'is 4.25 x 1.25 m at yaw 90')).toBe(true);
    const inside = clone(house);
    inside.connectors[0]!.entries[0]!.at = { x: 12.9, z: 11.5 };
    expect(has(paths(inside), 'must be outside the connector')).toBe(true);
    const missing = clone(house);
    missing.connectors[0]!.entries.pop();
    expect(has(paths(missing), 'needs an entry on level 1')).toBe(true);
    const bad = clone(house);
    bad.connectors[0]!.rect = { minX: 16, maxX: 17.25, minZ: 14, maxZ: 18.25 }; // across two rooms
    expect(has(paths(bad), 'must lie inside one room of level')).toBe(true);
  });

  it('an elevator serves two or more contiguous levels with the same rect', () => {
    const elevator = tower.connectors.find((c) => c.kind === 'elevator')!;
    expect(elevator.levels).toEqual([-1, 0, 1, 2, 3, 4, 5]);
    const b = clone(tower);
    b.connectors.find((c) => c.kind === 'elevator')!.levels = [-1, 0, 2];
    expect(has(paths(b), 'levels must be adjacent')).toBe(true);
  });

  it('connectedAcross follows doors and connectors', () => {
    const all = roomsOf(house);
    const reach = connectedAcross(all, doorsOf(house), house.connectors, 'living');
    expect(reach.has('bedroom2')).toBe(true);
    expect(connectedAcross(all, doorsOf(house), [], 'living').has('bedroom2')).toBe(false);
  });

  it('roofs lie over indoor rooms and may not have a room standing on them', () => {
    const b = clone(house);
    b.roofs[0]!.level = 0; // the ground-floor roof where level 1 stands
    expect(has(paths(b), 'stands on this roof')).toBe(true);
    const c = clone(house);
    c.roofs[0]!.rect = { minX: 9, maxX: 30, minZ: 6, maxZ: 20 };
    expect(has(paths(c), 'must lie over indoor rooms')).toBe(true);
    const r = clone(villa);
    r.roofs[0]!.ridge = 'x';
    expect(has(paths(r), 'only gable and hip roofs have a ridge')).toBe(true);
  });
});

describe('blueprint v2: entrance, gate, starter, slots', () => {
  it('checks the entrance, the gate, the garage and expansion slots', () => {
    const b = clone(flatBlueprint);
    b.entrance.at = { x: 30, z: 1 };
    b.gate.at = { x: 1.5, z: 3 };
    b.garage = { roomId: 'work', bays: [] };
    b.expansionSlots[0]!.room!.rect = { minX: 11, maxX: 15, minZ: 0, maxZ: 5 };
    const p = paths(b);
    expect(has(p, 'entrance.at')).toBe(true);
    expect(has(p, 'gate.at')).toBe(true);
    expect(has(p, 'garage.roomId')).toBe(true);
    expect(has(p, 'garage.bays')).toBe(true);
    expect(has(p, 'overlaps room "work"')).toBe(true);
  });

  it('every tier seats at least 8 working agents, and workSeats equals the starter seats', () => {
    const b = clone(flatBlueprint);
    b.workSeats = 6;
    expect(has(paths(b), 'seats at least 8')).toBe(true);
    const c = clone(flatBlueprint);
    c.workSeats = 9;
    expect(has(paths(c), 'but the starter furnishing seats 8')).toBe(true);
    expect(starterWorkSeats(flatBlueprint, seatsOf)).toBe(8);
  });

  it('starter entries need unique keys, real rooms and grid positions', () => {
    const b = clone(flatBlueprint);
    b.starter[1]!.key = b.starter[0]!.key;
    b.starter[2]!.roomId = 'attic';
    b.starter[3]!.x = 2.6;
    const p = paths(b);
    expect(has(p, 'duplicate key')).toBe(true);
    expect(has(p, 'unknown room')).toBe(true);
    expect(has(p, 'on the 0.25 m grid')).toBe(true);
    const items = validateBlueprint(clone(flatBlueprint), { knownItem: () => false });
    expect(!items.ok && items.issues.some((i) => i.message.includes('unknown item'))).toBe(true);
  });

  it('slots: a room slot needs a room and a door; a fit-out needs a shell floor and a template', () => {
    const sky = loadBlueprints().skyscraper;
    const fit = clone(sky);
    fit.expansionSlots[0]!.level = 1; // a fitted floor
    expect(has(paths(fit), 'a fit-out needs a shell floor')).toBe(true);
    const bare = clone(flatBlueprint);
    delete bare.expansionSlots[0]!.door;
    expect(has(paths(bare), 'a slot room needs a door')).toBe(true);
    const shell = clone(sky);
    delete shell.expansionSlots[0]!.floorTemplate;
    expect(has(paths(shell), 'needs a template')).toBe(true);
  });
});

describe('blueprint v2: reading helpers', () => {
  it('rooms and doors include bought expansions and can be asked per level', () => {
    expect(roomsOf(flatBlueprint).map((r) => r.id)).toEqual(['work']);
    expect(roomsOf(flatBlueprint, ['nook']).map((r) => r.id)).toEqual(['work', 'nook']);
    expect(doorsOf(flatBlueprint, ['nook']).map((d) => d.id)).toEqual(['front', 'nook-door']);
    expect(roomAt(roomsOf(flatBlueprint, ['nook']), { x: 13, z: 1 })?.id).toBe('nook');
    expect(roomAt(roomsOf(flatBlueprint), { x: 13, z: 1 })).toBeNull();
    expect(
      roomsOf(house, [], 1)
        .map((r) => r.id)
        .sort(),
    ).toEqual(['bedroom1', 'bedroom2', 'playroom', 'study', 'upper-hall'].sort());
    expect(windowsOf(house, 1).every((w) => levelOfOpening(house, w.id) === 1)).toBe(true);
  });

  it('levelOf finds a room on any level, owned or not', () => {
    expect(levelOf(house, 'living')).toBe(0);
    expect(levelOf(house, 'bedroom2')).toBe(1);
    expect(levelOf(villa, 'workroom')).toBe(-1);
    expect(levelOf(flatBlueprint, 'nook')).toBe(0);
    expect(levelOf(house, 'attic')).toBeNull();
    expect(levelsOf(villa)).toEqual([-1, 0, 1]);
  });

  it('levelRooms reports fitted and shell floors; owning a fit-out fits the shell', () => {
    const sky = loadBlueprints().skyscraper;
    const before = levelRooms(sky).find((l) => l.level === 4)!;
    expect(before.kind).toBe('shell');
    const after = levelRooms(sky, ['fitout4']).find((l) => l.level === 4)!;
    expect(after.kind).toBe('fitted');
    expect(levelRooms(sky).filter((l) => l.kind === 'shell')).toHaveLength(5);
  });

  it('a connector blocks its footprint and its landings on the levels it serves', () => {
    const stair = house.connectors[0] as Blueprint['connectors'][number];
    expect(connectorBlockRects(stair, 0).length).toBe(2);
    expect(connectorBlockRects(stair, 1).length).toBe(2);
    expect(connectorBlockRects(stair, 5)).toEqual([]);
  });
});
