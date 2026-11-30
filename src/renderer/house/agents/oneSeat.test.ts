// One agent per seat (Crew House): in every house, however full it gets, no two agents sit in each
// other

import { describe, expect, it } from 'vitest';
import { TIER_IDS, roomsOf, type TierId } from '@shared/home/blueprint';
import { loadBlueprints } from '@shared/home/blueprints';
import type { HomeLayout } from '@shared/home/layout';
import { chooseSpot } from '@shared/house/presence';
import { SEAT_GAP, crowdedSpots, spotsOf, type Spot } from '@shared/house/spots';
import { catalogLookup } from '../data/houseCatalog';
import { seatAnchorsOf } from './stations';

const bps = loadBlueprints();

function spotsIn(tier: TierId): Spot[] {
  const bp = bps[tier];
  const layout: HomeLayout = {
    schema: 2,
    tier,
    expansions: [],
    revision: 0,
    rooms: roomsOf(bp).map((r) => ({
      roomId: r.id,
      floorMat: null,
      wallMat: null,
      items: bp.starter
        .filter((s) => s.roomId === r.id)
        .map((s) => ({ ...s, uid: s.key, variant: null })),
    })),
  };
  return spotsOf({
    layout,
    blueprint: bp,
    catalog: catalogLookup,
    seatAnchors: seatAnchorsOf,
  });
}

// take every spot of a kind of life until none is free.
function fill(spots: readonly Spot[]): Spot[] {
  const held = new Set<number>();
  for (const type of ['work', 'sleep', 'leisure'] as const)
    for (;;) {
      const spot = chooseSpot(spots, {
        type,
        pinUid: null,
        taken: crowdedSpots(spots, held),
        stayAt: null,
      });
      if (!spot || held.has(spot.index)) break;
      held.add(spot.index);
    }
  return spots.filter((s) => held.has(s.index));
}

describe('one agent per seat', () => {
  for (const tier of TIER_IDS)
    it(`${tier}: a full house has nobody sitting in anybody`, () => {
      const spots = spotsIn(tier);
      const seated = fill(spots);
      expect(seated.length).toBeGreaterThan(8);
      const close: string[] = [];
      for (const [i, a] of seated.entries())
        for (const b of seated.slice(i + 1)) {
          if (a.level !== b.level) continue;
          // (at a table everybody has a chair of their own, half a metre apart)
          const gap = a.kind === 'work' && b.kind === 'work' ? 0.45 : SEAT_GAP - 1e-6;
          const d = Math.hypot(a.at.x - b.at.x, a.at.z - b.at.z);
          if (d < gap)
            close.push(`${a.itemUid}:${a.slot} and ${b.itemUid}:${b.slot} ${d.toFixed(2)} m`);
        }
      expect(close).toEqual([]);
    });

  it('the game nook seats two, not three in a heap', () => {
    const nook = spotsIn('cottage').filter((s) => s.itemId === 'gameNook');
    expect(nook).toHaveLength(3);
    const first = nook[0] as Spot;
    const left = nook.filter((s) => !crowdedSpots(nook, new Set([first.index])).has(s.index));
    expect(left.length).toBeLessThanOrEqual(1);
  });
});
