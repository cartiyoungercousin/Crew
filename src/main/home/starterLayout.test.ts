import { describe, expect, it } from 'vitest';
import { TIER_IDS, roomsOf, type TierId } from '@shared/home/blueprint';
import { seatsOf } from '@shared/home/catalog';
import { loadBlueprints } from '@shared/home/blueprints';
import { catalogItems } from '@shared/home/fixtures';
import { itemFootprint, validateLayout, type HomeLayout } from '@shared/home/layout';
import { rectsOverlap } from '@shared/home/geometry';
import { placementContextFor } from '@shared/home/migrate';
import { checkStackReachability } from '@shared/nav/multiFloor';
import { createCatalogStore, type CatalogStore } from './catalogStore';
import { buildStarter, seatProblems, starterSeats } from './starterLayout';
import { realCatalog, seqIds } from './testKit';

const bps = loadBlueprints();

function asLayout(tier: TierId, items: { roomId: string }[]): HomeLayout {
  return {
    schema: 2,
    tier,
    expansions: [],
    revision: 0,
    rooms: roomsOf(bps[tier]).map((r) => ({
      roomId: r.id,
      floorMat: null,
      wallMat: null,
      items: items.filter((i) => i.roomId === r.id) as never,
    })),
  };
}

for (const [name, catalog] of [
  ['fixture', createCatalogStore(catalogItems)],
  ['shipped', realCatalog()],
] as [string, CatalogStore][]) {
  describe(`starter furnishing with the ${name} catalog`, () => {
    it('every tier furnishes with no problems and at least 8 work seats', () => {
      for (const tier of TIER_IDS) {
        const s = buildStarter({ catalog, blueprint: bps[tier], newId: seqIds('s') });
        expect(s.problems, `${tier} problems`).toEqual([]);
        expect(starterSeats(s.items, catalog), `${tier} seats`).toBeGreaterThanOrEqual(8);
        expect(starterSeats(s.items, catalog)).toBe(bps[tier].workSeats);
        expect(seatProblems(s.items, catalog)).toEqual([]);
      }
    });

    it('every tier’s starter is a valid layout and fully reachable across floors (doors, stairs, the gate)', () => {
      for (const tier of TIER_IDS) {
        const bp = bps[tier];
        const s = buildStarter({ catalog, blueprint: bp, newId: seqIds('s') });
        const layout = asLayout(tier, s.items);
        const valid = validateLayout(layout, placementContextFor(bp, [], catalog.lookup));
        expect(valid.ok ? [] : valid.issues, `${tier} valid`).toEqual([]);
        const reach = checkStackReachability(bp, [], layout, catalog.lookup);
        expect(reach.ok ? 'ok' : JSON.stringify(reach.unreachable), `${tier} reachable`).toBe('ok');
      }
    });

    it('the starter is the data in the blueprint: same item ids, rooms and (mostly) the same places', () => {
      const bp = bps.cottage;
      const s = buildStarter({ catalog, blueprint: bp, newId: seqIds('s') });
      const wanted = bp.starter.map((e) => `${e.roomId}:${e.itemId}`).sort();
      const got = s.items.map((i) => `${i.roomId}:${i.itemId}`).sort();
      expect(got.filter((g) => wanted.includes(g)).length).toBe(got.length);
      // every desk is a placed work spot with its own uid and the blueprint key it came from
      expect(new Set(s.items.map((i) => i.uid)).size).toBe(s.items.length);
      expect(s.items.every((i) => i.source === 'starter')).toBe(true);
      const keys = new Set(bp.starter.map((e) => e.key));
      expect(s.items.every((i) => keys.has(i.key))).toBe(true);
    });

    if (name === 'shipped') {
      it('furnishes every tier exactly as the blueprint says: no piece had to be nudged (C4)', () => {
        for (const tier of TIER_IDS) {
          const bp = bps[tier];
          const s = buildStarter({ catalog, blueprint: bp, newId: seqIds('x') });
          expect(s.problems, tier).toEqual([]);
          expect(s.items, tier).toHaveLength(bp.starter.length);
          const want = new Map(bp.starter.map((e) => [e.key, e]));
          for (const it of s.items) {
            const e = want.get(it.key)!;
            expect([it.roomId, it.x, it.z, it.rot], `${tier} ${it.key}`).toEqual([
              e.roomId,
              e.x,
              e.z,
              e.rot,
            ]);
          }
        }
      });
    }

    it('furnishing is deterministic but for the uids', () => {
      const a = buildStarter({ catalog, blueprint: bps.villa, newId: seqIds('a') });
      const b = buildStarter({ catalog, blueprint: bps.villa, newId: seqIds('b') });
      const strip = (r: typeof a) => r.items.map((i) => ({ ...i, uid: '' }));
      expect(strip(a)).toEqual(strip(b));
    });

    it('upgrade gifts go in the new rooms only, with source "tier", around what is already there', () => {
      const cottage = buildStarter({ catalog, blueprint: bps.cottage, newId: seqIds('c') });
      const old = new Set(roomsOf(bps.cottage).map((r) => r.id));
      const fresh = new Set(
        roomsOf(bps.house)
          .map((r) => r.id)
          .filter((id) => !old.has(id)),
      );
      expect(fresh.size).toBeGreaterThan(3);
      const gifts = buildStarter({
        catalog,
        blueprint: bps.house,
        newId: seqIds('g'),
        onlyRooms: fresh,
        existing: cottage.items,
        source: 'tier',
      });
      expect(gifts.items.length).toBeGreaterThan(0);
      expect(gifts.items.every((g) => g.source === 'tier' && fresh.has(g.roomId))).toBe(true);
      expect(gifts.problems).toEqual([]);
    });

    it('decor never takes a work seat’s place: seats are placed first', () => {
      const s = buildStarter({ catalog, blueprint: bps.tower, newId: seqIds('t') });
      const seats = s.items.filter((i) => seatsOf(catalog.lookup(i.itemId)) > 0);
      const decor = s.items.filter((i) => seatsOf(catalog.lookup(i.itemId)) === 0);
      for (const d of decor) {
        const fp = itemFootprint(d, catalog.lookup(d.itemId));
        if (!fp) continue;
        for (const e of seats) {
          if (e.roomId !== d.roomId) continue;
          const sf = itemFootprint(e, catalog.lookup(e.itemId));
          if (sf) expect(rectsOverlap(fp, sf), `${d.itemId} on ${e.itemId}`).toBe(false);
        }
      }
    });
  });
}

describe('starter edge cases', () => {
  it('an unknown item is reported, and a work seat that cannot be placed is a problem', () => {
    const small = createCatalogStore(catalogItems.filter((i) => i.id !== 'writingDesk'));
    const s = buildStarter({ catalog: small, blueprint: bps.cottage, newId: seqIds('x') });
    expect(s.problems.some((p) => p.includes('no writingDesk'))).toBe(true);
    expect(seatProblems(s.items, small)[0]).toMatch(/seats 6 agents, not 8/);
  });

  it('decor that cannot be legal is simply left out (not a problem)', () => {
    const noPlants = createCatalogStore(catalogItems.filter((i) => i.id !== 'pottedPlant'));
    const s = buildStarter({ catalog: noPlants, blueprint: bps.cottage, newId: seqIds('y') });
    // the plant entries name an item the catalog lacks: reported as unknown, never placed
    expect(s.items.some((i) => i.itemId === 'pottedPlant')).toBe(false);
    expect(seatProblems(s.items, noPlants)).toEqual([]);
  });

  it('there is no desk grant, no utility and no copied office layout left in the module', async () => {
    const mod = await import('./starterLayout');
    expect(Object.keys(mod).sort()).toEqual(['buildStarter', 'seatProblems', 'starterSeats']);
  });
});
