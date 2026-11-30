import { describe, expect, it } from 'vitest';
import { TIER_IDS, connectorBlockRects, roomsOf, type TierId } from '@shared/home/blueprint';
import { loadBlueprints } from '@shared/home/blueprints';
import { rectsOverlap } from '@shared/home/geometry';
import type { HomeLayout } from '@shared/home/layout';
import {
  anchorById,
  anchorPrompt,
  openPoint,
  upgradeAnchors,
  visibleAnchors,
  type UpgradeAnchor,
} from './anchors';

const bps = loadBlueprints();

function view(tier: TierId, beans: number, expansions: string[] = [], filled = true) {
  const bp = bps[tier];
  const rooms = roomsOf(bp, expansions).map((r) => ({
    roomId: r.id,
    floorMat: null,
    wallMat: null,
    // a furnished room has something in it; the test pieces are not real items
    items: filled
      ? [
          {
            uid: `u-${r.id}`,
            itemId: 'desk',
            roomId: r.id,
            x: r.rect.minX + 1,
            z: r.rect.minZ + 1,
            rot: 0,
            variant: null,
          },
        ]
      : [],
  }));
  const layout: HomeLayout = { schema: 2, tier, expansions, rooms, revision: 1 };
  return {
    tier,
    blueprint: bp,
    layout,
    wallet: { beans, stars: 0 },
    expansions: bp.expansionSlots.map((s) => ({
      id: s.id,
      name: s.room?.name ?? `Floor ${s.level}`,
      price: s.price,
      owned: expansions.includes(s.id),
      canAfford: beans >= s.price,
    })),
  };
}

describe('where the anchors are, from the blueprint and the upgrade data', () => {
  it('the next tier has a marker on the front lawn beside the path, never on it', () => {
    const v = view('villa', 99999);
    const a = upgradeAnchors(v).find((x) => x.kind === 'tier')!;
    expect(a.id).toBe('tier:tower');
    expect(a.price).toBe(bps.tower.price);
    expect(a.z).toBeLessThan(6); // in front of the house (the house stands 6 m back)
    expect(a.z).toBeGreaterThan(0);
    expect(Math.abs(a.x - v.blueprint.gate.at.x)).toBeGreaterThanOrEqual(2);
    expect(a.level).toBe(0);
    expect(a.target).toEqual({ kind: 'tier', tier: 'tower' });
  });

  it('there is a tier marker for every tier but the last, and the Castle has none', () => {
    for (const t of TIER_IDS.slice(0, -1)) {
      expect(
        upgradeAnchors(view(t as TierId, 0)).some((a) => a.kind === 'tier'),
        t,
      ).toBe(true);
    }
    expect(upgradeAnchors(view('castle', 0)).some((a) => a.kind === 'tier')).toBe(false);
  });

  it('living in an older house, the lawn marker offers the tier after the newest house, never a house already owned', () => {
    const houses = (['cabin', 'cottage', 'house'] as const).map((t, i) => ({
      tier: t,
      name: bps[t].name,
      current: t === 'cabin',
      newest: i === 2,
    }));
    const a = upgradeAnchors({ ...view('cabin', 99999), houses }).find((x) => x.kind === 'tier');
    expect(a?.target).toEqual({ kind: 'tier', tier: 'villa' });
    // the newest house is the last one: no tier marker at all
    const top = TIER_IDS.map((t, i) => ({
      tier: t,
      name: bps[t].name,
      current: t === 'cabin',
      newest: i === TIER_IDS.length - 1,
    }));
    expect(
      upgradeAnchors({ ...view('cabin', 99999), houses: top }).some((x) => x.kind === 'tier'),
    ).toBe(false);
  });

  it('a room for sale has a marker in the room; an owned room has none', () => {
    const v = view('house', 5000);
    const slot = bps.house.expansionSlots.find((s) => s.room)!;
    const a = upgradeAnchors(v).find((x) => x.id === `room:${slot.id}`)!;
    expect(a.kind).toBe('room');
    expect(a.x).toBeGreaterThanOrEqual(slot.room!.rect.minX);
    expect(a.x).toBeLessThanOrEqual(slot.room!.rect.maxX);
    expect(a.z).toBeGreaterThanOrEqual(slot.room!.rect.minZ);
    expect(a.z).toBeLessThanOrEqual(slot.room!.rect.maxZ);
    expect(a.level).toBe(slot.level);
    expect(a.price).toBe(slot.price);
    const owned = upgradeAnchors(view('house', 5000, [slot.id]));
    expect(owned.some((x) => x.id === `room:${slot.id}`)).toBe(false);
  });

  it('each unfitted Skyscraper floor has a marker on its own level; a fitted floor has none', () => {
    const v = view('skyscraper', 99999);
    const fit = upgradeAnchors(v).filter((a) => a.kind === 'fitout');
    expect(fit.map((a) => a.level).sort()).toEqual([4, 5, 6, 7, 8]);
    expect(fit.every((a) => a.price === 800)).toBe(true);
    const after = upgradeAnchors(view('skyscraper', 99999, ['fitout4']));
    expect(after.filter((a) => a.kind === 'fitout').map((a) => a.level)).not.toContain(4);
  });

  it('a fit-out marker floats in the open part of the floor, clear of the stairs, the landings and the lift', () => {
    for (const a of upgradeAnchors(view('skyscraper', 0)).filter((x) => x.kind === 'fitout')) {
      const box = { minX: a.x - 0.4, maxX: a.x + 0.4, minZ: a.z - 0.4, maxZ: a.z + 0.4 };
      for (const c of bps.skyscraper.connectors)
        for (const r of connectorBlockRects(c, a.level))
          expect(rectsOverlap(box, r), `${a.id} over ${c.id}`).toBe(false);
      const hall = bps.skyscraper.floors.find((f) => f.level === a.level)!.rooms[0]!;
      expect(a.x).toBeGreaterThan(hall.rect.minX);
      expect(a.x).toBeLessThan(hall.rect.maxX);
    }
  });

  it('openPoint falls back to the middle of the floor where nothing is in the way', () => {
    const room = bps.house.floors[0]!.rooms.find((r) => r.id === 'living')!;
    const p = openPoint(room, bps.house, 0);
    expect(p).toEqual({
      x: (room.rect.minX + room.rect.maxX) / 2,
      z: (room.rect.minZ + room.rect.maxZ) / 2,
    });
  });

  it('an empty room gets a "furnish" marker (at most three), a furnished one does not', () => {
    const empty = upgradeAnchors(view('house', 0, [], false)).filter((a) => a.kind === 'decor');
    expect(empty.length).toBeGreaterThan(0);
    expect(empty.length).toBeLessThanOrEqual(3);
    expect(empty.every((a) => a.price === null && a.affordable && a.chip === null)).toBe(true);
    expect(upgradeAnchors(view('house', 0, [], true)).some((a) => a.kind === 'decor')).toBe(false);
    // halls, yards, pools and shell floors never count as a room to furnish
    for (const a of empty) {
      expect(a.target.kind).toBe('decor');
    }
  });
});

describe('what a marker says, and whether it can be afforded', () => {
  it('prompts read like the crosshair prompts: the key comes from the HUD, the text from here', () => {
    expect(anchorPrompt('tier', 'Villa', 5000)).toBe('Upgrade (5,000 Beans)');
    expect(anchorPrompt('fitout', '', 800)).toBe('Fit out floor (800)');
    expect(anchorPrompt('room', 'Sunroom', 800)).toBe('Add the sunroom (800)');
    expect(anchorPrompt('decor', 'Den', null)).toBe('Furnish this room');
    const villa = upgradeAnchors(view('house', 99999)).find((a) => a.kind === 'tier')!;
    expect(villa.prompt).toBe('Upgrade (5,000 Beans)');
    expect(villa.chip).toBe('5,000');
    const fit = upgradeAnchors(view('skyscraper', 99999)).find((a) => a.kind === 'fitout')!;
    expect(fit.prompt).toBe('Fit out floor (800)');
  });

  it('affordable is exactly "the wallet covers the price": bright then, muted otherwise', () => {
    expect(upgradeAnchors(view('house', 5000)).find((a) => a.kind === 'tier')!.affordable).toBe(
      true,
    );
    expect(upgradeAnchors(view('house', 4999)).find((a) => a.kind === 'tier')!.affordable).toBe(
      false,
    );
    const slot = upgradeAnchors(view('house', 800)).find((a) => a.kind === 'room')!;
    expect(slot.affordable).toBe(true);
    expect(upgradeAnchors(view('house', 799)).find((a) => a.kind === 'room')!.affordable).toBe(
      false,
    );
    expect(
      upgradeAnchors(view('house', 0))
        .filter((a) => a.price !== null)
        .every((a) => !a.affordable),
    ).toBe(true);
  });

  it('ids are unique and findable', () => {
    const all = upgradeAnchors(view('skyscraper', 0, [], false));
    expect(new Set(all.map((a) => a.id)).size).toBe(all.length);
    expect(anchorById(all, all[0]!.id)).toBe(all[0]);
    expect(anchorById(all, 'nope')).toBeUndefined();
  });
});

describe('which markers show', () => {
  const all: UpgradeAnchor[] = upgradeAnchors(view('skyscraper', 99999, [], true));
  const decor: UpgradeAnchor = {
    ...all[0]!,
    id: 'decor:x',
    kind: 'decor',
    level: 2,
    target: { kind: 'decor', level: 2, roomId: 'x' },
  };

  it('walking indoors shows the floor you are on, and nothing from the others', () => {
    const on4 = visibleAnchors(all, { mode: 'walk', level: 4, outside: false });
    expect(on4.map((a) => a.id)).toEqual(expect.arrayContaining(['fitout:fitout4']));
    expect(on4.some((a) => a.level !== 4 && a.kind !== 'tier')).toBe(false);
    expect(visibleAnchors([decor], { mode: 'walk', level: 2, outside: false })).toHaveLength(1);
    expect(visibleAnchors([decor], { mode: 'walk', level: 3, outside: false })).toHaveLength(0);
  });

  it('outside, only the marker on the lawn shows; the tier marker shows on the ground floor too', () => {
    const v = upgradeAnchors(view('villa', 99999));
    expect(visibleAnchors(v, { mode: 'walk', level: 0, outside: true }).map((a) => a.kind)).toEqual(
      ['tier'],
    );
    expect(
      visibleAnchors(v, { mode: 'walk', level: 1, outside: false }).some((a) => a.kind === 'tier'),
    ).toBe(false);
    expect(
      visibleAnchors(v, { mode: 'walk', level: 0, outside: false }).some((a) => a.kind === 'tier'),
    ).toBe(true);
  });

  it('the map shows the floor in focus; the closed house shows only the lawn marker', () => {
    expect(visibleAnchors(all, { mode: 'map', focus: 5 }).map((a) => a.id)).toEqual([
      'fitout:fitout5',
    ]);
    // the closed Skyscraper shows only the Estate's marker on the lawn
    expect(visibleAnchors(all, { mode: 'map', focus: 'all' }).map((a) => a.id)).toEqual([
      'tier:estate',
    ]);
    const v = upgradeAnchors(view('villa', 0));
    expect(visibleAnchors(v, { mode: 'map', focus: 'all' }).map((a) => a.kind)).toEqual(['tier']);
    expect(visibleAnchors(v, { mode: 'map', focus: 0 }).some((a) => a.kind === 'tier')).toBe(true);
  });
});
