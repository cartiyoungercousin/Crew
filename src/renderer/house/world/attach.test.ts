// The dressing (attach.ts) against the five shipped blueprints, the real catalog and the kit index

import { describe, expect, it } from 'vitest';
import shipped from '../../../../assets/catalog/catalog.json';
import { TIER_IDS, roomsOf, type Blueprint, type TierId } from '@shared/home/blueprint';
import { seatsOf, type CatalogItem } from '@shared/home/catalog';
import { loadBlueprints } from '@shared/home/blueprints';
import type { HomeLayout, PlacedItem } from '@shared/home/layout';
import { fillCover, fillGap, hash100, LIT_SHARE, OPENING_CLEAR } from './attach';
import { hasModule } from './moduleIndex';
import { buildPlan, levelY, type HousePlan, type PlacedModule } from './plan';

const items = shipped.items as unknown as CatalogItem[];
const byId = new Map(items.map((i) => [i.id, i]));
const lookup = (id: string): CatalogItem | undefined => byId.get(id);
const bps = loadBlueprints({
  seatsOf: (id) => seatsOf(lookup(id)),
  knownItem: (id) => byId.has(id),
});

function layoutOf(bp: Blueprint): HomeLayout {
  const placed: PlacedItem[] = bp.starter.map((s) => ({
    uid: s.key,
    itemId: s.itemId,
    roomId: s.roomId,
    x: s.x,
    z: s.z,
    rot: s.rot,
    variant: s.variant ?? null,
  }));
  return {
    schema: 2,
    tier: bp.tier,
    expansions: [],
    revision: 0,
    rooms: roomsOf(bp).map((r) => ({
      roomId: r.id,
      floorMat: null,
      wallMat: null,
      items: placed.filter((i) => i.roomId === r.id),
    })),
  };
}

const plans = new Map<TierId, HousePlan>();
for (const tier of TIER_IDS) {
  const bp = bps[tier] as Blueprint;
  plans.set(tier, buildPlan({ blueprint: bp, layout: layoutOf(bp), catalog: lookup }));
}
const attachments = (tier: TierId): PlacedModule[] =>
  (plans.get(tier) as HousePlan).modules.filter((m) => m.dress !== undefined);
const count = (tier: TierId, id: string): number =>
  attachments(tier).filter((m) => m.id === id).length;

describe('the attachment rules', () => {
  it('fills a gap with 2, 1, 0.5 and 0.25 m pieces, largest first', () => {
    expect(fillGap(3.75).map((p) => p.size)).toEqual([2, 1, 0.5, 0.25]);
    expect(fillGap(1.5).map((p) => [p.size, p.at])).toEqual([
      [1, 0.5],
      [0.5, 1.25],
    ]);
    // a remainder under 1 m is covered by overlapping the last 1 m piece
    expect(fillCover(0, 5).map((p) => p.size)).toEqual([2, 2, 1]);
    expect(fillCover(0, 4.5).map((p) => [p.t, p.size])).toEqual([
      [1, 2],
      [3, 2],
      [4, 1],
    ]);
  });

  it('scatters the lit windows: stable, and about the planned share', () => {
    expect(hash100(1, 12.5, 6)).toBe(hash100(1, 12.5, 6));
    let lit = 0;
    let n = 0;
    for (let level = 0; level < 12; level++)
      for (let x = 0; x < 40; x += 2)
        for (const z of [6, 22]) {
          n++;
          if (hash100(level, x + 0.5, z) < LIT_SHARE) lit++;
        }
    expect(lit / n).toBeGreaterThan(0.35);
    expect(lit / n).toBeLessThan(0.55);
  });

  it('has a clear opening for every window module', () => {
    for (const id of ['w100', 'w150', 'w200', 'w300', 'f200', 'f300'])
      expect(OPENING_CLEAR[id]).toBeDefined();
  });
});

describe('every tier', () => {
  for (const tier of TIER_IDS) {
    const bp = bps[tier] as Blueprint;
    it(`${tier}: every attachment is a module the kit has, at a finite place, tagged for the dressing layer`, () => {
      const list = attachments(tier);
      expect(list.length).toBeGreaterThan(20);
      for (const m of list) {
        expect(m.key).not.toBeNull();
        expect(hasModule(m.key as string), m.key as string).toBe(true);
        expect(Number.isFinite(m.x + m.y + m.z)).toBe(true);
        expect(m.cls).toBe('attach');
      }
    });

    it(`${tier}: a curtain on every exterior window and a pendant over every room that is big enough`, () => {
      const plan = plans.get(tier) as HousePlan;
      const windows = plan.modules.filter((m) => m.cls === 'window' && m.cut?.exterior);
      const curtains = attachments(tier).filter((m) => /^curtain/.test(m.id));
      let rooms = 0;
      for (const level of plan.levels)
        for (const r of roomsOf(bp, [], level)) {
          if (['yard', 'pool', 'terrace'].includes(r.kind)) continue;
          if (r.rect.maxX - r.rect.minX >= 2.5 && r.rect.maxZ - r.rect.minZ >= 2.5) rooms++;
        }
      if (tier === 'castle') {
        // the castle's lancets have no curtains and its rooms no pendants
        expect(curtains.length).toBe(0);
        expect(attachments(tier).filter((m) => /^pendant/.test(m.id)).length).toBe(0);
        expect(plan.lights.filter((l) => l.kind === 'pendant').length).toBe(0);
        expect(plan.lights.filter((l) => l.kind === 'chandelier').length).toBeGreaterThanOrEqual(
          rooms,
        );
        return;
      }
      expect(curtains.length).toBe(windows.length);
      for (const c of curtains) expect(c.dress).toBe('interior');
      expect(attachments(tier).filter((m) => /^pendant/.test(m.id)).length).toBe(rooms);
      expect(plan.lights.filter((l) => l.kind === 'pendant').length).toBe(rooms);
    });

    if (tier !== 'castle')
      it(`${tier}: the kitchen's lamp hangs over its table`, () => {
        const plan = plans.get(tier) as HousePlan;
        const table = plan.items.find((i) => i.roomKind === 'kitchen' && i.cat.id === 'tableCross');
        if (!table) return;
        const near = plan.lights
          .filter((l) => l.kind === 'pendant' && l.level === table.level)
          .map((l) => Math.hypot(l.x - table.x, l.z - table.z));
        expect(Math.min(...near)).toBeLessThan(0.01);
      });

    it(`${tier}: about ${LIT_SHARE} % of the windows get a mask, fitted to their opening`, () => {
      const plan = plans.get(tier) as HousePlan;
      const windows = plan.modules.filter(
        (m) => m.cls === 'window' && m.cut?.exterior && m.level >= 0,
      );
      const masks = attachments(tier).filter((m) => m.dress === 'mask');
      expect(masks.length).toBeGreaterThan(0);
      expect(masks.length / windows.length).toBeGreaterThan(0.25);
      expect(masks.length / windows.length).toBeLessThan(0.65);
      for (const m of masks) {
        expect(m.scale?.x).toBeGreaterThan(0.7);
        expect(m.when).toBe('fullOnly');
      }
    });

    it(`${tier}: plinths round the ground floor, except under a door`, () => {
      const plinths = attachments(tier).filter((m) => /^plinth\d/.test(m.id));
      if (tier === 'tower') expect(plinths.length).toBe(0);
      else {
        expect(plinths.length).toBeGreaterThan(10);
        for (const p of plinths) expect(p.level).toBe(0);
      }
    });
  }
});

describe('the tiers own pieces', () => {
  it('the Cottage has shutters, two flower boxes on the street side, a chimney, downspouts and a porch', () => {
    expect(count('cottage', 'shutters200')).toBe(8);
    expect(count('cottage', 'flowerBox200')).toBe(2);
    expect(count('cottage', 'chimney')).toBe(1);
    expect(count('cottage', 'downspout')).toBe(4);
    for (const id of [
      'porchFloor200',
      'porchSteps200',
      'porchLantern',
      'doormat',
      'plantPotA',
      'plantPotB',
      'houseNumber',
    ])
      expect(count('cottage', id), id).toBeGreaterThan(0);
    const porch = (plans.get('cottage') as HousePlan).porch;
    expect(porch).not.toBeNull();
    expect(porch?.x1 as number).toBeGreaterThan((porch?.x0 as number) + 3.9);
    // the deck is in front of the wall (the street is toward -z)
    expect(porch?.zFront as number).toBeLessThan(porch?.zWall as number);
  });

  it('the Family House has its hip roof (no gable), dormers, a bay, a porch with a swing and a door surround', () => {
    const plan = plans.get('house') as HousePlan;
    expect(plan.modules.some((m) => m.roof && /^roofBay|^gableEnd/.test(m.id))).toBe(false);
    for (const id of [
      'hipEnd12',
      'hipRidge12',
      'dormer120',
      'chimney',
      'bay300',
      'bayBase300',
      'bayRoof300',
      'porchSwing',
      'doorSurround',
      'plinthCorner',
    ])
      expect(count('house', id), id).toBeGreaterThan(0);
    expect(count('house', 'dormer120')).toBe(2);
    expect(plan.porch).not.toBeNull();
    // flower boxes on the ground floor only, shutters on every floor
    expect(
      attachments('house')
        .filter((m) => /^flowerBox/.test(m.id))
        .every((m) => m.level === 0),
    ).toBe(true);
    expect(attachments('house').some((m) => /^shutters/.test(m.id) && m.level === 1)).toBe(true);
  });

  it('the Villa has the entrance, brise-soleil, timber cladding, roof gear and a pergola on the terrace', () => {
    for (const id of [
      'entrySurround',
      'entryStoop200',
      'planterWall200',
      'canopy200',
      'briseF300',
      'roofGravel200',
      'skylight',
      'roofHatch',
      'acUnit',
      'solarArray',
      'pergola',
      'terracePlanter200',
      'sconce',
    ])
      expect(count('villa', id), id).toBeGreaterThan(0);
    // the pavers run from the front path to the drive, evenly spaced
    const pavers = attachments('villa')
      .filter((m) => m.id === 'stepPaver')
      .map((m) => m.x)
      .sort((a, b) => a - b);
    expect(pavers.length).toBeGreaterThan(6);
    for (const [i, x] of pavers.entries())
      if (i > 0)
        expect(x - (pavers[i - 1] as number)).toBeCloseTo(
          (pavers[1] as number) - (pavers[0] as number),
          5,
        );
    expect(count('villa', 'skylight')).toBe(2);
    // cladding only on the cinema's outside walls (level 1)
    const clad = attachments('villa').filter((m) => /^clad/.test(m.id));
    expect(clad.length).toBeGreaterThan(3);
    for (const c of clad) expect(c.level).toBe(1);
    // the roof gear stands on the membrane
    const y = levelY(1) + 3.2;
    for (const m of attachments('villa').filter((q) => q.id === 'acUnit' || q.id === 'solarArray'))
      expect(m.y).toBeCloseTo(y, 6);
  });

  it('the Tower has a podium, a ledge, a cornice, balconies, a fire escape and rooftop gear', () => {
    for (const id of [
      'podiumW150',
      'portal200',
      'stoop200',
      'awning200',
      'podiumCorner',
      'ledge200',
      'ledgeCorner',
      'ledgePlanter200',
      'cornice200',
      'corniceCorner',
      'juliet150',
      'flowerBox150',
      'pilaster',
      'fireEscapeA',
      'fireEscapeB',
      'fireLadder',
      'ghostSign',
      'bulkhead',
      'waterTower',
      'hotTub',
      'greenhouse',
      'lights600',
      'planter200',
      'lanternPorch',
    ])
      expect(count('tower', id), id).toBeGreaterThan(0);
    expect(count('tower', 'shopfront400')).toBe(1);
    // one fire escape landing per storey above the podium
    expect(count('tower', 'fireEscapeA') + count('tower', 'fireEscapeB')).toBe(4);
  });

  it('the Skyscraper has the A-A-B balconies, ledges, a lobby, the setback terrace and the crown', () => {
    for (const id of [
      'balcony200',
      'windowBox200',
      'ledge200',
      'ledgeCorner',
      'plinthCorner',
      'awning300',
      'planterBox100',
      'stoop300',
      'lobbyPortal',
      'canopyLobby200',
      'sconce',
      'cornerSign',
      'aframe',
      'bikeRack200',
      'terrace200',
      'terraceCorner',
      'marquee',
      'crownGarden',
      'roofTree',
      'antenna',
    ])
      expect(count('skyscraper', id), id).toBeGreaterThan(0);
    expect(count('skyscraper', 'canopyLobby200')).toBe(3);
    expect(count('skyscraper', 'roofTree')).toBe(3);
    expect(count('skyscraper', 'marquee')).toBe(1);
    // the A-A-B rhythm: roughly one balcony for every three bays
    const balconies = count('skyscraper', 'balcony200');
    const boxes = count('skyscraper', 'windowBox200');
    expect(balconies).toBeGreaterThan(10);
    expect(boxes).toBeGreaterThan(10);
    // the setback ring is on level 9's floor line
    for (const t of attachments('skyscraper').filter((m) => m.id === 'terrace200'))
      expect(t.y).toBeCloseTo(levelY(9), 6);
  });
});
