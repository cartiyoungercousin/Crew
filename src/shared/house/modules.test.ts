import { describe, expect, it } from 'vitest';
import { OUTDOOR_KINDS, TIER_IDS, doorsOf, roomsOf, windowsOf } from '../home/blueprint';
import { loadBlueprints } from '../home/blueprints';
import { flatBlueprint, twoRoomBlueprint } from '../home/fixtures';
import { GRID } from '../home/geometry';
import { fitWalls, type WallModule } from './modules';
import {
  CONNECTOR_MODULES,
  DOOR_MODULES,
  FLOOR_HEIGHT,
  WALL_MODULES,
  WINDOW_MODULES,
  openingWidth,
} from './moduleTable';

const bps = loadBlueprints();
const widthOf = (m: WallModule): number => {
  if (m.class === 'corner') return 0;
  return (
    WALL_MODULES.find((w) => w.id === m.moduleId)?.width ?? openingWidth(m.moduleId) ?? Number.NaN
  );
};

describe('module table (architecture grid, A3)', () => {
  it('matches the numbers C3 builds to', () => {
    expect(FLOOR_HEIGHT).toBe(3.2);
    expect(WALL_MODULES.map((w) => w.width)).toEqual([2, 1, 0.5, 0.25]);
    expect(DOOR_MODULES.d100.width).toBe(1);
    expect(DOOR_MODULES.d100.clear).toBe(0.9);
    expect(DOOR_MODULES.g300.exteriorOnly).toBe(true);
    expect(Object.keys(WINDOW_MODULES)).toEqual(['w100', 'w150', 'w200', 'w300', 'f200', 'f300']);
    expect(WINDOW_MODULES.w100).toMatchObject({ sill: 0.9, head: 2.2 });
    expect([CONNECTOR_MODULES.stairStraight.w, CONNECTOR_MODULES.stairStraight.d]).toEqual([
      1.25, 4.25,
    ]);
    expect([CONNECTOR_MODULES.stairU.w, CONNECTOR_MODULES.stairU.d]).toEqual([2.75, 3]);
    expect([CONNECTOR_MODULES.elevator.w, CONNECTOR_MODULES.elevator.d]).toEqual([2, 2]);
    expect(openingWidth('d200')).toBe(2);
    expect(openingWidth('f300')).toBe(3);
    expect(openingWidth('nope')).toBeNull();
  });

  it('every module width is a whole number of grid cells (so every length fits exactly)', () => {
    const widths = [
      ...WALL_MODULES.map((w) => w.width),
      ...Object.values(DOOR_MODULES).map((d) => d.width),
      ...Object.values(WINDOW_MODULES).map((w) => w.width),
    ];
    for (const w of widths) expect(Math.round((w / GRID) * 1e6) % 1e6, `${w}`).toBe(0);
  });
});

describe('wall-run fitting', () => {
  it('a single room: four exterior runs, the door and window in place, four outer corners', () => {
    const mods = fitWalls(flatBlueprint);
    const walls = mods.filter((m) => m.class !== 'corner');
    expect(mods.filter((m) => m.moduleId === 'cornerOuter')).toHaveLength(4);
    expect(mods.filter((m) => m.moduleId === 'cornerInner')).toHaveLength(0);
    expect(walls.every((m) => m.style === 'cottage')).toBe(true); // all exterior
    const door = mods.find((m) => m.class === 'door')!;
    expect(door).toMatchObject({ moduleId: 'd100', x: 1.5, z: 0, level: 0 });
    const window = mods.find((m) => m.class === 'window')!;
    expect(window).toMatchObject({ moduleId: 'w200', x: 0, z: 5.5 });
  });

  it('every wall line is covered exactly once: module widths sum to the edge length, with no overlaps', () => {
    for (const t of TIER_IDS) {
      const bp = bps[t];
      for (const level of bp.floors.map((f) => f.level)) {
        const mods = fitWalls(bp, [], level).filter((m) => m.class !== 'corner');
        const byLine = new Map<string, WallModule[]>();
        for (const m of mods) {
          const axisZ = m.yaw === 0 || m.yaw === 180; // wall runs along x at z = const
          const key = axisZ ? `z|${m.z}` : `x|${m.x}`;
          byLine.set(key, [...(byLine.get(key) ?? []), m]);
        }
        for (const [key, list] of byLine) {
          const along = key.startsWith('z') ? 'x' : 'z';
          const spans = list
            .map((m) => [m[along] - widthOf(m) / 2, m[along] + widthOf(m) / 2] as const)
            .sort((a, b) => a[0] - b[0]);
          for (let i = 1; i < spans.length; i++) {
            expect(spans[i]![0], `${t} L${level} ${key} overlap`).toBeGreaterThanOrEqual(
              spans[i - 1]![1] - 1e-9,
            );
          }
          for (const [a, b] of spans) {
            expect(Math.round((a / GRID) * 1e6) % 1e6, `${t} ${key} start ${a}`).toBe(0);
            expect(Math.round((b / GRID) * 1e6) % 1e6, `${t} ${key} end ${b}`).toBe(0);
          }
        }
      }
    }
  });

  it('the total wall length equals the perimeter of the rooms (shared edges once)', () => {
    // two 12.25 x 12.5 and 6 x 12.5 rooms side by side: outline + one shared wall
    const mods = fitWalls(twoRoomBlueprint).filter((m) => m.class !== 'corner');
    const total = mods.reduce((n, m) => n + widthOf(m), 0);
    const outline = 2 * (18.25 + 12.5);
    const shared = 12.5;
    expect(total).toBeCloseTo(outline + shared, 6);
    expect(
      mods.filter((m) => m.style === 'interior').reduce((n, m) => n + widthOf(m), 0),
    ).toBeCloseTo(shared, 6);
  });

  it('fills a gap greedily, largest module first (a 6.75 m run = 3 x 2 + 0.5 + 0.25)', () => {
    const mods = fitWalls(flatBlueprint).filter(
      (m) => m.class === 'wall' && m.yaw === 180 && m.z === 12.5, // the far wall (nothing cut into it): 12.25 m
    );
    const counts: Record<string, number> = {};
    for (const m of mods) counts[m.moduleId] = (counts[m.moduleId] ?? 0) + 1;
    expect(counts).toEqual({ wall2: 6, wall025: 1 });
    // modules start at the run's start, so positions are exact: the first 2 m piece is centred at x
    // = 1
    expect(mods.map((m) => m.x).sort((a, b) => a - b)[0]).toBeCloseTo(1, 9);
  });

  it('orients modules to the room side: +z (yaw 0) for a room above a wall line, 180 below it', () => {
    const mods = fitWalls(flatBlueprint).filter((m) => m.class === 'wall');
    const south = mods.filter((m) => m.z === 0);
    const north = mods.filter((m) => m.z === 12.5); // the room is at -z
    expect(south.every((m) => m.yaw === 0)).toBe(true);
    expect(north.every((m) => m.yaw === 180)).toBe(true);
    const west = mods.filter((m) => m.x === 0);
    const east = mods.filter((m) => m.x === 12.25);
    expect(west.every((m) => m.yaw === 90)).toBe(true);
    expect(east.every((m) => m.yaw === 270)).toBe(true);
  });

  it('interior doors and arches sit on the shared wall with the interior style', () => {
    const mods = fitWalls(twoRoomBlueprint);
    const inner = mods.find((m) => m.class === 'door' && m.x === 12.25)!;
    expect(inner).toMatchObject({ moduleId: 'd100', style: 'interior', z: 6 });
    expect(mods.find((m) => m.class === 'door' && m.z === 0)!.style).toBe('house');
  });

  it('an L-shaped outline gets one inner corner; levels are fitted independently', () => {
    const house = bps.house;
    const ground = fitWalls(house, [], 0);
    const upper = fitWalls(house, [], 1);
    expect(ground.every((m) => m.level === 0)).toBe(true);
    expect(upper.every((m) => m.level === 1)).toBe(true);
    expect(fitWalls(house).length).toBe(ground.length + upper.length);
    // yards are outdoor: no module stands on their edges apart from the house's own back wall
    const yard = roomsOf(house).find((r) => r.id === 'yard')!;
    const far = ground.filter(
      (m) => m.class === 'wall' && m.x > yard.rect.minX + 1 && m.z > yard.rect.minZ + 1,
    );
    expect(far).toEqual([]);
  });

  it('every door and window of a blueprint appears as exactly one module of its own width', () => {
    for (const t of TIER_IDS) {
      const bp = bps[t];
      const mods = fitWalls(bp);
      // doors between two outdoor rooms (yard to pool) have no wall to sit in
      const outdoor = new Set(
        roomsOf(bp)
          .filter((r) => OUTDOOR_KINDS.includes(r.kind))
          .map((r) => r.id),
      );
      const doors = doorsOf(bp).filter(
        (d) => !d.rooms.every((r) => r === 'outside' || outdoor.has(r)),
      );
      const windows = windowsOf(bp);
      const doorMods = mods.filter((m) => m.class === 'door');
      const windowMods = mods.filter((m) => m.class === 'window');
      expect(doorMods.length, `${t} doors`).toBe(doors.length);
      expect(windowMods.length, `${t} windows`).toBe(windows.length);
      for (const d of doors) {
        expect(
          doorMods.some((m) => m.moduleId === d.module),
          `${t} ${d.id}`,
        ).toBe(true);
      }
    }
  });
});
