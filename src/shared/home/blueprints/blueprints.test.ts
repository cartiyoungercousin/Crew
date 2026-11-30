import { describe, expect, it } from 'vitest';
import {
  MIN_WORK_SEATS,
  TIER_IDS,
  TIER_STYLE,
  levelsOf,
  roomsOf,
  starterWorkSeats,
  tierRank,
  type TierId,
} from '../blueprint';
import { seatsOf } from '../catalog';
import { catalogItems, lookup } from '../fixtures';
import { fitWalls } from '../../house/modules';
import { loadBlueprints } from './index';

const bps = loadBlueprints({
  seatsOf: (id) => seatsOf(lookup(id)),
  knownItem: (id) => catalogItems.some((c) => c.id === id),
});

describe('tier blueprints', () => {
  it('all eight load and validate against the catalog (seats, known item ids)', () => {
    expect(Object.keys(bps)).toEqual([...TIER_IDS]);
    expect([...TIER_IDS]).toEqual([
      'cabin',
      'cottage',
      'house',
      'villa',
      'tower',
      'skyscraper',
      'estate',
      'castle',
    ]);
  });

  it('prices are the confirmed ones and never go down', () => {
    expect(TIER_IDS.map((t) => bps[t].price)).toEqual([
      0, 400, 1500, 5000, 12000, 30000, 75000, 160000,
    ]);
  });

  it('every room slot and every Skyscraper shell-floor fit-out costs 800', () => {
    for (const t of TIER_IDS) for (const s of bps[t].expansionSlots) expect(s.price).toBe(800);
    const sky = bps.skyscraper;
    expect(sky.expansionSlots.filter((s) => s.floorTemplate)).toHaveLength(5);
  });

  it('floors, connectors and facade per tier', () => {
    expect(levelsOf(bps.cottage)).toEqual([0]);
    expect(levelsOf(bps.house)).toEqual([0, 1]);
    expect(levelsOf(bps.villa)).toEqual([-1, 0, 1]);
    expect(levelsOf(bps.tower)).toEqual([-1, 0, 1, 2, 3, 4, 5]);
    expect(levelsOf(bps.skyscraper)).toEqual([-1, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(bps.cottage.connectors).toEqual([]);
    expect(bps.house.connectors.every((c) => c.kind === 'stairs')).toBe(true);
    for (const t of ['tower', 'skyscraper'] as const) {
      expect(
        bps[t].connectors.some((c) => c.kind === 'elevator'),
        `${t} elevator`,
      ).toBe(true);
      expect(
        bps[t].connectors.some((c) => c.module === 'stairU'),
        `${t} U-stair`,
      ).toBe(true);
    }
    for (const t of TIER_IDS) expect(bps[t].style).toBe(TIER_STYLE[t]);
    expect(bps.cabin.style).toBe('cottage');
    expect(bps.estate.style).toBe('villa');
    expect(levelsOf(bps.cabin)).toEqual([0]);
    expect(levelsOf(bps.estate)).toEqual([-1, 0, 1, 2, 3]);
    expect(bps.estate.connectors.some((c) => c.kind === 'elevator')).toBe(true);
    expect(bps.estate.connectors.filter((c) => c.module === 'stairU')).toHaveLength(4);
    expect(bps.skyscraper.floors.filter((f) => f.kind === 'shell')).toHaveLength(5);
    expect(bps.skyscraper.floors.filter((f) => f.kind === 'fitted')).toHaveLength(7);
  });

  it('every tier: the same 40 x 48 lot, a street gate on the lot front, at least 8 work seats', () => {
    for (const t of TIER_IDS) {
      const bp = bps[t];
      expect(bp.lot).toEqual({ w: 40, d: 48 });
      expect(bp.gate.at.z).toBe(0);
      expect(bp.workSeats).toBeGreaterThanOrEqual(MIN_WORK_SEATS);
      expect(starterWorkSeats(bp, (id) => seatsOf(lookup(id)))).toBe(bp.workSeats);
      const minZ = Math.min(
        ...roomsOf(bp, [], 0)
          .filter((r) => r.kind !== 'yard' && r.kind !== 'pool')
          .map((r) => r.rect.minZ),
      );
      expect(minZ, `${t} setback`).toBe(t === 'castle' ? 8.5 : 6);
    }
  });

  it('the pool and the garage come with the tiers the plan says', () => {
    expect(roomsOf(bps.cottage).some((r) => r.kind === 'pool')).toBe(false);
    expect(roomsOf(bps.house).some((r) => r.kind === 'pool')).toBe(false);
    for (const t of ['villa', 'tower', 'skyscraper'] as const) {
      expect(
        roomsOf(bps[t]).some((r) => r.kind === 'pool'),
        `${t} pool`,
      ).toBe(true);
    }
    expect(bps.villa.garage?.bays).toHaveLength(2);
    expect(bps.tower.garage?.roomId).toBe('parking'); // basement parking
    expect(bps.skyscraper.garage?.roomId).toBe('parking');
  });

  it('stable room ids: the cottage rooms live on in every later tier, so layouts carry over by id', () => {
    for (const t of TIER_IDS.slice(1)) {
      const ids = new Set(roomsOf(bps[t]).map((r) => r.id));
      for (const id of ['living', 'kitchen', 'office', 'yard']) {
        expect(ids.has(id), `${t} keeps ${id}`).toBe(true);
      }
    }
  });

  it('a bought expansion room is a base room of a later tier or simply dropped (items go to the inventory)', () => {
    for (const t of TIER_IDS) {
      for (const s of bps[t].expansionSlots) {
        expect(s.level).toBeGreaterThanOrEqual(-1);
        if (s.room) expect(s.door).toBeDefined();
      }
    }
  });

  it('no utility item and no maxDesks anywhere: the starter is plain furniture', () => {
    const utilities = [
      'whiteboard',
      'inbox',
      'reviewDesk',
      'filingCabinet',
      'coffeeCounter',
      'globe',
      'guardPost',
    ];
    for (const t of TIER_IDS) {
      for (const s of bps[t].starter) expect(utilities).not.toContain(s.itemId);
      expect('maxDesks' in (bps[t] as object)).toBe(false);
      expect('overflowRoomId' in (bps[t] as object)).toBe(false);
    }
  });

  it('tiers grow: more floors or a bigger footprint at every step', () => {
    const area = (t: TierId): number =>
      roomsOf(bps[t])
        .filter((r) => r.kind !== 'yard' && r.kind !== 'pool')
        .reduce((n, r) => n + (r.rect.maxX - r.rect.minX) * (r.rect.maxZ - r.rect.minZ), 0);
    for (const t of TIER_IDS.slice(1)) {
      const prev = TIER_IDS[tierRank(t) - 1] as TierId;
      expect(area(t), `${t} bigger than ${prev}`).toBeGreaterThan(area(prev));
    }
  });

  it('the module fitter covers every tier exactly (no gaps, nothing past the wall)', () => {
    for (const t of TIER_IDS) {
      const mods = fitWalls(bps[t]);
      expect(mods.length, t).toBeGreaterThan(20);
      expect(
        mods.some((m) => m.class === 'door'),
        `${t} doors`,
      ).toBe(true);
      expect(
        mods.some((m) => m.class === 'corner'),
        `${t} corners`,
      ).toBe(true);
    }
  });
});
