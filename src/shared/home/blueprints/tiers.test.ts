import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import shipped from '../../../../assets/catalog/catalog.json';
import { fitWalls } from '../../house/modules';
import { CONNECTOR_MODULES, DOOR_MODULES, WINDOW_MODULES } from '../../house/moduleTable';
import { checkStackReachability, buildFloorStack, floodStack } from '../../nav/multiFloor';
import {
  MIN_WORK_SEATS,
  TIER_IDS,
  TIER_STYLE,
  levelsOf,
  roomsOf,
  starterWorkSeats,
  tierRank,
  validateBlueprint,
  entryClearance,
  OUTDOOR_KINDS,
  type Blueprint,
  type TierId,
} from '../blueprint';
import { seatsOf, type CatalogItem } from '../catalog';
import { rectContains, rectsOverlap } from '../geometry';
import { checkPlacement, validateLayout, type HomeLayout, type PlacedItem } from '../layout';
import { migrateLayout, placementContextFor } from '../migrate';
import { loadBlueprints } from './index';

const items = shipped.items as unknown as CatalogItem[];
const byId = new Map(items.map((i) => [i.id, i]));
const lookup = (id: string): CatalogItem | undefined => byId.get(id);
const bps = loadBlueprints({
  seatsOf: (id) => seatsOf(lookup(id)),
  knownItem: (id) => byId.has(id),
});
const root = resolve(import.meta.dirname, '../../../..');
const CHAIRS = [
  'chair',
  'chairDesk',
  'chairCushion',
  'chairRounded',
  'chairModernCushion',
  'carverChair',
  'oakStool',
  'studioChair',
  'stoolBarSquare',
];

const itemsOf = (bp: Blueprint): PlacedItem[] =>
  bp.starter.map((s) => ({
    uid: s.key,
    itemId: s.itemId,
    roomId: s.roomId,
    x: s.x,
    z: s.z,
    rot: s.rot,
    variant: s.variant ?? null,
  }));

function layoutOf(bp: Blueprint, all: readonly PlacedItem[] = itemsOf(bp)): HomeLayout {
  return {
    schema: 2,
    tier: bp.tier,
    expansions: [],
    revision: 0,
    rooms: roomsOf(bp).map((r) => ({
      roomId: r.id,
      floorMat: null,
      wallMat: null,
      items: all.filter((i) => i.roomId === r.id),
    })),
  };
}

const indoor = (bp: Blueprint, level?: number) =>
  roomsOf(bp, [], level).filter((r) => !OUTDOOR_KINDS.includes(r.kind));

describe('the final blueprints: shape per tier', () => {
  it('every tier validates against the shipped catalog (known items, work seats add up)', () => {
    for (const t of TIER_IDS) {
      const r = validateBlueprint(JSON.parse(JSON.stringify(bps[t])), {
        seatsOf: (id) => seatsOf(lookup(id)),
        knownItem: (id) => byId.has(id),
      });
      expect(r.ok ? [] : r.issues, t).toEqual([]);
    }
  });

  it('floors, rooms and work seats are what the plan promises', () => {
    const summary = TIER_IDS.map((t) => ({
      t,
      levels: levelsOf(bps[t]),
      indoor: indoor(bps[t]).length,
      seats: bps[t].workSeats,
    }));
    expect(summary).toEqual([
      { t: 'cabin', levels: [0], indoor: 2, seats: 8 },
      { t: 'cottage', levels: [0], indoor: 4, seats: 8 },
      { t: 'house', levels: [0, 1], indoor: 10, seats: 10 },
      { t: 'villa', levels: [-1, 0, 1], indoor: 16, seats: 14 },
      { t: 'tower', levels: [-1, 0, 1, 2, 3, 4, 5], indoor: 26, seats: 20 },
      { t: 'skyscraper', levels: [-1, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10], indoor: 31, seats: 20 },
      { t: 'estate', levels: [-1, 0, 1, 2, 3], indoor: 40, seats: 61 },
      { t: 'castle', levels: [-1, 0, 1, 2, 3, 4, 5, 6, 7], indoor: 55, seats: 124 },
    ]);
    for (const t of TIER_IDS) {
      expect(bps[t].workSeats, t).toBeGreaterThanOrEqual(MIN_WORK_SEATS);
      expect(
        starterWorkSeats(bps[t], (id) => seatsOf(lookup(id))),
        t,
      ).toBe(bps[t].workSeats);
    }
  });

  it('the Skyscraper has seven fitted floors and five shell floors with an 800 Bean fit-out each, in five templates', () => {
    const sky = bps.skyscraper;
    expect(sky.floors.filter((f) => f.kind === 'fitted').map((f) => f.level)).toEqual([
      -1, 0, 1, 2, 3, 9, 10,
    ]);
    expect(sky.floors.filter((f) => f.kind === 'shell').map((f) => f.level)).toEqual([
      4, 5, 6, 7, 8,
    ]);
    expect(sky.expansionSlots.map((s) => [s.id, s.level, s.floorTemplate, s.price])).toEqual([
      ['fitout4', 4, 'office', 800],
      ['fitout5', 5, 'game', 800],
      ['fitout6', 6, 'garden', 800],
      ['fitout7', 7, 'residential', 800],
      ['fitout8', 8, 'gym', 800],
    ]);
    for (const level of [4, 5, 6, 7, 8]) {
      const rooms = sky.floors.find((f) => f.level === level)!.rooms;
      expect(rooms).toHaveLength(1);
      expect(rooms[0]!.kind).toBe('hall');
    }
  });

  it('each tier has its own facade style, roof and kind of window', () => {
    const roofKinds = TIER_IDS.map((t) => [...new Set(bps[t].roofs.map((r) => r.kind))]);
    expect(roofKinds).toEqual([
      ['gable'],
      ['gable'],
      ['hip'],
      ['flat'],
      ['terrace'],
      ['terrace'],
      ['terrace', 'flat'],
      ['terrace', 'flat'],
    ]);
    for (const t of TIER_IDS) {
      expect(bps[t].style).toBe(TIER_STYLE[t]);
      const windows = bps[t].floors.flatMap((f) => f.windows);
      expect(windows.length, t).toBeGreaterThan(t === 'cabin' ? 4 : 5);
      const glass = windows.filter((w) => WINDOW_MODULES[w.module].floorToCeiling);
      // floor-to-ceiling glass is the Villa's, the Skyscraper's and the Estate's look
      if (t === 'villa' || t === 'skyscraper' || t === 'estate')
        expect(glass.length, t).toBeGreaterThan(0);
      else expect(glass, t).toHaveLength(0);
    }
    // the Skyscraper is all curtain wall; the Villa has two roll-up doors for its two bays
    expect(bps.skyscraper.floors.flatMap((f) => f.windows).every((w) => w.module === 'f300')).toBe(
      true,
    );
    const garage = bps.villa.floors.flatMap((f) => f.doors).filter((d) => d.module === 'g300');
    expect(garage).toHaveLength(2);
    expect(garage.every((d) => d.rooms.includes('outside'))).toBe(true);
    expect(bps.villa.garage?.bays).toHaveLength(2);
    expect(bps.skyscraper.garage?.bays).toHaveLength(3);
    // the Estate: four roll-up doors, one per bay of its four-car garage
    const estateGarage = bps.estate.floors
      .flatMap((f) => f.doors)
      .filter((d) => d.module === 'g300');
    expect(estateGarage).toHaveLength(4);
    expect(bps.estate.garage?.bays).toHaveLength(4);
  });

  it('every opening is a kit module: windows and doors use only module widths, on the grid', () => {
    for (const t of TIER_IDS) {
      for (const f of bps[t].floors) {
        for (const d of f.doors) {
          expect(d.width, `${t} ${d.id}`).toBe(DOOR_MODULES[d.module].width);
          expect((d.center - d.width / 2) % 0.25, `${t} ${d.id}`).toBeCloseTo(0, 9);
        }
        for (const w of f.windows)
          expect(w.width, `${t} ${w.id}`).toBe(WINDOW_MODULES[w.module].width);
      }
    }
  });

  it('every tier has a street gate on the lot front, a front door onto the front yard and a way in from the entrance', () => {
    for (const t of TIER_IDS) {
      const bp = bps[t];
      expect(bp.gate.at.z).toBe(0);
      const front = bp.floors[bp.floors.findIndex((f) => f.level === 0)]!.doors.find(
        (d) => d.id === 'front',
      )!;
      expect(front.axis, t).toBe('z');
      // the Castle's gate stands behind its moat: the drawbridge (from the front yard at z = 6)
      // leads to it
      expect(front.at, t).toBe(t === 'castle' ? 9.5 : 6);
      if (t === 'castle') expect(front.rooms).toEqual(['gatehall', 'drawbridge']);
      expect(Math.abs(front.center - bp.gate.at.x), t).toBeLessThanOrEqual(1.5); // the gate is in line with the door
      expect(bp.entrance.at.x, t).toBeGreaterThan(front.center - 1);
      expect(bp.entrance.at.x, t).toBeLessThan(front.center + 1);
    }
  });

  it('the pool comes with the Villa and stays; every pool is wired to the house and the yard', () => {
    for (const t of TIER_IDS) {
      const pools = roomsOf(bps[t]).filter((r) => r.kind === 'pool');
      expect(pools.length > 0, t).toBe(tierRank(t) >= tierRank('villa'));
    }
    for (const t of ['villa', 'tower', 'skyscraper', 'estate'] as const) {
      const bp = bps[t];
      const ground = bp.floors.find((f) => f.level === 0)!;
      expect(ground.doors.filter((d) => d.rooms.includes('pool')).length, t).toBeGreaterThanOrEqual(
        3,
      );
      const pool = roomsOf(bp).find((r) => r.kind === 'pool')!;
      expect(pool.rect.maxX - pool.rect.minX).toBeGreaterThanOrEqual(16); // a basin plus a 2 m deck each side
    }
  });

  it('the module fitter lays every tier out exactly: walls, corners, doors and windows', () => {
    for (const t of TIER_IDS) {
      const mods = fitWalls(bps[t]);
      expect(mods.filter((m) => m.class === 'window').length, t).toBe(
        bps[t].floors.reduce((n, f) => n + f.windows.length, 0),
      );
      expect(
        mods.some((m) => m.class === 'corner'),
        t,
      ).toBe(true);
    }
  });
});

describe('the final blueprints: stairs, elevators and reachability', () => {
  it('every floor of every tier is reachable from the street with the starter furniture in place', () => {
    for (const t of TIER_IDS) {
      const bp = bps[t];
      const r = checkStackReachability(bp, [], layoutOf(bp), lookup);
      expect(r.ok ? 'ok' : JSON.stringify(r.unreachable.slice(0, 3)), t).toBe('ok');
      // and the bare flood reaches a walkable cell on every level
      const reached = floodStack(buildFloorStack(bp), bp.entrance.at);
      for (const level of levelsOf(bp))
        expect(reached.get(level), `${t} level ${level}`).not.toBeNull();
    }
  });

  it('the connectors line up: same footprint on every level, entries inside their rooms, nothing else in the way', () => {
    for (const t of TIER_IDS) {
      const bp = bps[t];
      for (const c of bp.connectors) {
        const mod = CONNECTOR_MODULES[c.module];
        expect(c.kind, `${t} ${c.id}`).toBe(mod.kind);
        const swap = c.yaw === 90 || c.yaw === 270;
        expect(c.rect.maxX - c.rect.minX).toBeCloseTo(swap ? mod.d : mod.w, 9);
        expect(c.rect.maxZ - c.rect.minZ).toBeCloseTo(swap ? mod.w : mod.d, 9);
        // the host room of each level holds the footprint and the landing in front of its entry
        for (const level of c.levels) {
          const host = indoorOrTerrace(bp, level).find((r) => rectContains(r.rect, c.rect));
          expect(host, `${t} ${c.id} level ${level}`).toBeDefined();
          const entry = c.entries.find((e) => e.level === level)!;
          expect(entry.roomId, `${t} ${c.id} level ${level}`).toBe(host!.id);
          expect(
            rectContains(host!.rect, entryClearance(c, entry)),
            `${t} ${c.id} landing ${level}`,
          ).toBe(true);
          // no other connector's footprint on this level overlaps the landing
          for (const other of bp.connectors) {
            if (other.id === c.id || !other.levels.includes(level)) continue;
            // a U-stair chain shares one stairwell; everything else keeps its own ground
            const sameWell =
              other.module === c.module && JSON.stringify(other.rect) === JSON.stringify(c.rect);
            if (!sameWell)
              expect(
                rectsOverlap(other.rect, c.rect),
                `${t} ${c.id} / ${other.id} bodies at ${level}`,
              ).toBe(false);
            expect(
              rectsOverlap(other.rect, entryClearance(c, entry)) && !sameWell,
              `${t} ${c.id} landing / ${other.id} at ${level}`,
            ).toBe(false);
          }
        }
      }
    }
  });

  it('stairs chain from floor to floor and every level is joined to the one below it', () => {
    for (const t of TIER_IDS) {
      const bp = bps[t];
      const levels = levelsOf(bp);
      for (let i = 1; i < levels.length; i++) {
        const lo = levels[i - 1] as number;
        const hi = levels[i] as number;
        const joining = bp.connectors.filter((c) => c.levels.includes(lo) && c.levels.includes(hi));
        expect(joining.length, `${t} ${lo}-${hi}`).toBeGreaterThan(0);
        expect(
          joining.some((c) => c.kind === 'stairs'),
          `${t} ${lo}-${hi} has stairs (the elevator is not the only way)`,
        ).toBe(true);
      }
    }
    // the Tower and Skyscraper add an elevator that serves every level, on one shaft
    for (const t of ['tower', 'skyscraper', 'estate'] as const) {
      const el = bps[t].connectors.filter((c) => c.kind === 'elevator');
      expect(el, t).toHaveLength(1);
      expect(el[0]!.levels, t).toEqual(levelsOf(bps[t]));
      expect(el[0]!.entries, t).toHaveLength(levelsOf(bps[t]).length);
      expect(new Set(el[0]!.entries.map((e) => `${e.at.x},${e.at.z}`)).size, t).toBe(1);
    }
    expect(bps.cottage.connectors).toHaveLength(0);
    expect(bps.cabin.connectors).toHaveLength(0);
    expect(bps.house.connectors.map((c) => c.module)).toEqual(['stairStraight']);
    expect(bps.villa.connectors.map((c) => c.levels)).toEqual([
      [0, 1],
      [-1, 0],
    ]);
  });
});

function indoorOrTerrace(bp: Blueprint, level: number) {
  return roomsOf(bp, [], level).filter((r) => r.kind !== 'yard' && r.kind !== 'pool');
}

describe('the final blueprints: starter furnishing', () => {
  it('every starter piece is legal exactly where it stands, and the whole layout validates', () => {
    for (const t of TIER_IDS) {
      const bp = bps[t];
      const ctx = placementContextFor(bp, [], lookup);
      const all = itemsOf(bp);
      for (const it of all) {
        const r = checkPlacement(it, all, ctx);
        expect(r.ok ? 'ok' : JSON.stringify(r.problems), `${t} ${it.uid}`).toBe('ok');
      }
      const v = validateLayout(layoutOf(bp), ctx);
      expect(v.ok ? [] : v.issues, t).toEqual([]);
      expect(new Set(bp.starter.map((s) => s.key)).size, t).toBe(bp.starter.length);
    }
  });

  it('every work seat has a chair on it, and the work spots are real work spots', () => {
    for (const t of TIER_IDS) {
      const bp = bps[t];
      const seats = bp.starter.reduce((n, s) => n + seatsOf(lookup(s.itemId)), 0);
      // (a chair set at a seat is named after its table; a stool at a barrel or a chess board is
      // not a work seat)
      const table = (key: string): string | undefined =>
        bp.starter.find((s) => s.key === key.split('-chair-')[0])?.itemId;
      const chairs = bp.starter.filter((s) => {
        const at = s.key.includes('-chair-') ? table(s.key) : undefined;
        return CHAIRS.includes(s.itemId) && at !== undefined && seatsOf(lookup(at)) > 0;
      }).length;
      expect(chairs, t).toBe(seats);
    }
  });

  it('the leisure stations follow the tier unlocks', () => {
    const stations = (t: TierId): Record<string, number> => {
      const out: Record<string, number> = {};
      for (const s of bps[t].starter) {
        const a = lookup(s.itemId)?.activity;
        if (a) out[a] = (out[a] ?? 0) + 1;
      }
      return out;
    };
    // Cottage: hoop, reading nook, couch and console
    expect(stations('cottage')).toEqual({ console: 1, reading: 1, basketball: 1 });
    // Family House adds the arcade and the garden
    expect(stations('house')).toMatchObject({ arcade: 1, garden: 1, basketball: 1 });
    // Villa adds the pool table, ping-pong, swimming and sunbathing, and a second arcade
    expect(stations('villa')).toMatchObject({
      pool: 1,
      pingpong: 1,
      swim: 1,
      sunbathe: 2,
      arcade: 2,
    });
    for (const t of ['tower', 'skyscraper'] as const)
      expect(stations(t)).toMatchObject({ pool: 1, pingpong: 1, swim: 1, sunbathe: 2, reading: 2 });
    // the pool glows at night: the lights the swim rule asks for are in the Villa and up
    for (const t of ['villa', 'tower', 'skyscraper'] as const)
      expect(bps[t].starter.filter((s) => s.itemId === 'poolLights').length, t).toBe(2);
    // nothing in the house is a monitoring-mode utility
    for (const t of TIER_IDS)
      for (const s of bps[t].starter)
        expect([
          'whiteboard',
          'inbox',
          'reviewDesk',
          'filingCabinet',
          'coffeeCounter',
          'globe',
          'guardPost',
        ]).not.toContain(s.itemId);
  });

  it('beds, sofas and a bed per bedroom give the sleepers and the overflow seats their places', () => {
    const rest = (t: TierId, kind: 'bed' | 'sofa'): number =>
      bps[t].starter.filter((s) => lookup(s.itemId)?.rest === kind).length;
    expect(rest('cottage', 'bed')).toBe(0);
    expect(rest('house', 'bed')).toBe(2);
    expect(rest('villa', 'bed')).toBe(2);
    expect(rest('tower', 'bed')).toBe(4);
    expect(rest('skyscraper', 'bed')).toBe(4);
    for (const t of TIER_IDS) expect(rest(t, 'sofa'), t).toBeGreaterThanOrEqual(2);
  });
});

/** The landings of a floor (the Villa's is the upper hall) */
const LANDING = /^(core\d|upper-hall)$/;
function piecesOfGoneLandings(a: Blueprint, b: Blueprint): string[] {
  const next = new Set(roomsOf(b).map((r) => r.id));
  return a.starter
    .filter((s) => LANDING.test(s.roomId) && !next.has(s.roomId))
    .map((s) => s.key)
    .sort();
}

describe('the final blueprints: upgrading keeps the layout', () => {
  it('a tier up moves every piece with its room: nothing goes to the inventory, the layout stays valid and reachable', () => {
    for (let i = 0; i < TIER_IDS.length - 1; i++) {
      const a = bps[TIER_IDS[i] as TierId];
      const b = bps[TIER_IDS[i + 1] as TierId];
      const from = layoutOf(a);
      const r = migrateLayout(from, a, b, lookup);
      const gone = piecesOfGoneLandings(a, b);
      expect(r.inventory.sort(), `${a.tier} -> ${b.tier} inventory`).toEqual(gone);
      expect(r.dropped).toEqual([]);
      const kept = r.layout.rooms.flatMap((x) => x.items);
      expect(kept.length, `${a.tier} -> ${b.tier}`).toBe(a.starter.length - gone.length);
      // every piece stays in the room it was in, with the same facing (or the one the new tier's
      // own room has for it)
      const facings = new Set(b.starter.map((s) => `${s.roomId}:${s.itemId}:${s.rot}`));
      const before = new Map(from.rooms.flatMap((x) => x.items).map((it) => [it.uid, it]));
      for (const it of kept) {
        const was = before.get(it.uid)!;
        expect(it.roomId, `${a.tier} -> ${b.tier} ${it.uid}`).toBe(was.roomId);
        const designed = facings.has(`${it.roomId}:${it.itemId}:${it.rot}`);
        if (lookup(it.itemId)?.placeOn !== 'wall' && !designed)
          expect(it.rot, `${b.tier} ${it.uid}`).toBe(was.rot);
      }
      const v = validateLayout(r.layout, placementContextFor(b, [], lookup));
      expect(v.ok ? [] : v.issues, `${a.tier} -> ${b.tier}`).toEqual([]);
      const reach = checkStackReachability(b, [], r.layout, lookup);
      expect(
        reach.ok ? 'ok' : JSON.stringify(reach.unreachable.slice(0, 2)),
        `${a.tier} -> ${b.tier}`,
      ).toBe('ok');
    }
  });

  it('a persisting indoor room keeps its size or grows toward +x and +z (so its furniture still fits)', () => {
    for (let i = 0; i < TIER_IDS.length - 1; i++) {
      const a = bps[TIER_IDS[i] as TierId];
      const b = bps[TIER_IDS[i + 1] as TierId];
      const next = new Map(roomsOf(b).map((r) => [r.id, r]));
      for (const room of roomsOf(a)) {
        if (OUTDOOR_KINDS.includes(room.kind)) continue; // the lawns give ground to the bigger house
        if (!a.starter.some((s) => s.roomId === room.id)) continue; // unfurnished rooms may change shape freely
        if (LANDING.test(room.id) && !next.has(room.id)) continue;
        const n = next.get(room.id);
        expect(n, `${a.tier} -> ${b.tier}: ${room.id} persists`).toBeDefined();
        expect(n!.rect.maxX - n!.rect.minX, `${room.id} width`).toBeGreaterThanOrEqual(
          room.rect.maxX - room.rect.minX,
        );
        expect(n!.rect.maxZ - n!.rect.minZ, `${room.id} depth`).toBeGreaterThanOrEqual(
          room.rect.maxZ - room.rect.minZ,
        );
      }
    }
  });

  it('the Cabin furniture survives the whole climb to the Castle, upgrade by upgrade', () => {
    let layout = layoutOf(bps.cabin);
    const startUids = layout.rooms.flatMap((r) => r.items.map((i) => i.uid));
    const rooms = new Map(
      layout.rooms.flatMap((r) => r.items.map((i) => [i.uid, i.roomId] as const)),
    );
    for (let i = 0; i < TIER_IDS.length - 1; i++) {
      const a = bps[TIER_IDS[i] as TierId];
      const b = bps[TIER_IDS[i + 1] as TierId];
      const r = migrateLayout(layout, a, b, lookup);
      expect(r.inventory).toEqual([]);
      layout = r.layout;
      const here = new Map(
        layout.rooms.flatMap((x) => x.items.map((it) => [it.uid, it.roomId] as const)),
      );
      for (const uid of startUids) expect(here.get(uid), `${b.tier} ${uid}`).toBe(rooms.get(uid));
    }
    expect(layout.tier).toBe('castle');
  });
});

describe('the final blueprints: the plan images', () => {
  it.skip('there is a floor plan per floor per tier for review', () => {
    for (const t of TIER_IDS)
      for (const level of levelsOf(bps[t])) {
        const file = join(
          root,
          'docs/screenshots/house/plans',
          `${t}-L${level < 0 ? `b${-level}` : level}.png`,
        );
        expect(existsSync(file), file).toBe(true);
      }
    expect(existsSync(join(root, 'docs/screenshots/house/neighborhood.png'))).toBe(true);
  });
});
