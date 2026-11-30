import { describe, expect, it } from 'vitest';
import { growthMetres, stepCost } from '@shared/roomStyle/levels';
import { itemOf, priceOf } from '@shared/roomStyle/shop';
import { emptyStyle, type RoomStyle } from '@shared/roomStyle/style';
import { decorSpots } from '../../scene/decorSlots';
import { layoutOffice } from '../../scene/deskLayout';
import {
  confirmCopy,
  decorPurchase,
  groupSpots,
  levelPurchase,
  lockedSpotHint,
  shopView,
  shortBy,
  spotLabels,
  supportMet,
} from './roomStyleModel';

const styleAt = (level: number, extra: Partial<RoomStyle> = {}): RoomStyle => ({
  ...emptyStyle(),
  level,
  ...extra,
});
const spotsFor = (n: number, level: number) => {
  const g = growthMetres(level);
  return decorSpots(layoutOffice(n, { grow: { x: g, z: g } }));
};

describe('the spot list', () => {
  it('names spots by zone and place: the walls counted along each wall, the rest by their own name', () => {
    const spots = spotsFor(2, 6);
    const labels = spotLabels(spots);
    for (const s of spots) expect(labels.get(s.id), s.id).toBeTruthy();
    expect(labels.get('surf.desk-0')).toBe('Desk 1');
    expect(labels.get('rug.lounge')).toBe('Lounge rug');
    expect(labels.get('island.sofa')).toBe('Lounge: sofa');
    expect(labels.get('ne.2')).toBe('Right run: coffee cell');
    expect([...labels.values()].filter((l) => l.startsWith('Right wall')).sort()[0]).toBe(
      'Right wall 1',
    );
    expect(new Set(labels.values()).size).toBe(labels.size); // no two spots share a name
  });

  it('groups only what the level has opened, and shows what stands in each spot', () => {
    const spots = spotsFor(2, 6);
    const style = styleAt(6, {
      decor: { 'ne.3': { item: 'pottedPlant', variant: 'sage' } },
    });
    const groups = groupSpots(spots, style);
    expect(groups.map((g) => g.kind)).toEqual(['wall', 'floor', 'rug', 'surface']);
    const floor = groups.find((g) => g.kind === 'floor')!;
    const held = floor.spots.find((s) => s.id === 'ne.3')!;
    expect(held.heldName).toBe('Potted plant');
    expect(floor.spots.find((s) => s.id === 'sw.3')!.held).toBeNull();
    // at level 2 there are no walls and no floor spots yet (the new metre is for the side doors):
    // rugs and desk tops
    const two = groupSpots(spotsFor(2, 2), styleAt(2));
    expect(two.map((g) => g.kind)).toEqual(['rug', 'surface']);
    // level 4 opens the second metre: the coffee cell and the plant cell (the stool waits for the
    // coffee station)
    const four = groupSpots(spotsFor(2, 4), styleAt(4));
    expect(
      four
        .find((g) => g.kind === 'floor')!
        .spots.map((s) => s.id)
        .sort(),
    ).toEqual(['ne.2', 'sw.2']);
    const station = styleAt(4, {
      decor: { 'ne.2': { item: 'kitchenCounterDressed', variant: null } },
    });
    expect(
      groupSpots(spotsFor(2, 4), station)
        .find((g) => g.kind === 'floor')!
        .spots.map((s) => s.id),
    ).toContain('coffee.stool');
    expect(groupSpots(spotsFor(2, 1), styleAt(1))).toEqual([]);
  });

  it('offers the espresso machine spot only while the coffee station stands under it', () => {
    const spots = spotsFor(2, 4);
    const none = groupSpots(spots, styleAt(4));
    expect(none.flatMap((g) => g.spots).map((s) => s.id)).not.toContain('surf.coffee');
    const station = styleAt(4, {
      decor: { 'ne.2': { item: 'kitchenCounterDressed', variant: null } },
    });
    expect(
      groupSpots(spots, station)
        .flatMap((g) => g.spots)
        .map((s) => s.id),
    ).toContain('surf.coffee');
    const shelf = styleAt(4, { decor: { 'ne.2': { item: 'bookcaseOpenLow', variant: null } } });
    const coffee = spots.find((s) => s.id === 'surf.coffee')!;
    expect(supportMet(coffee, station)).toBe(true);
    expect(supportMet(coffee, shelf)).toBe(false);
    expect(supportMet({ support: null }, shelf)).toBe(true);
  });

  it('offers a group from its anchor out: no lamp, stool, armchair or rug before the piece it belongs with', () => {
    const spots = spotsFor(2, 8);
    const ids = (style: RoomStyle): string[] =>
      groupSpots(spots, style)
        .flatMap((g) => g.spots)
        .map((s) => s.id);
    const bare = ids(styleAt(8));
    for (const id of ['rug.island', 'rug.talk', 'read.chair', 'ne.2']) expect(bare).toContain(id);
    for (const id of [
      'island.table',
      'island.sofa',
      'island.lamp',
      'island.side',
      'island.chair-w',
      'island.pouf',
      'coffee.stool',
      'read.side',
      'talk.table',
      'talk.chair-a',
    ])
      expect(bare, id).not.toContain(id);
    const withRug = ids(
      styleAt(8, { decor: { 'rug.island': { item: 'rugRectangle', variant: null } } }),
    );
    expect(withRug).toContain('island.table');
    expect(withRug).not.toContain('island.sofa'); // a sofa faces a table
    const withTable = ids(
      styleAt(8, {
        decor: {
          'rug.island': { item: 'rugRectangle', variant: null },
          'island.table': { item: 'tableCoffee', variant: null },
        },
      }),
    );
    for (const id of ['island.sofa', 'island.chair-w', 'island.pouf'])
      expect(withTable).toContain(id);
    expect(withTable).not.toContain('island.lamp'); // that one waits for the sofa
    const withSofa = ids(
      styleAt(8, {
        decor: {
          'rug.island': { item: 'rugRectangle', variant: null },
          'island.table': { item: 'tableCoffee', variant: null },
          'island.sofa': { item: 'loungeSofa', variant: null },
        },
      }),
    );
    for (const id of ['island.lamp', 'island.side']) expect(withSofa).toContain(id);
  });

  it('says how many more spots the next level opens', () => {
    const spots = spotsFor(2, 10);
    expect(lockedSpotHint(spots, 2)).toMatch(/^\d+ more spots? open(s)? at Level 3\.$/);
    expect(lockedSpotHint(spots, 10)).toBeNull();
  });
});

describe('the shop for a spot', () => {
  const spot = (id: string, level = 10) => spotsFor(4, level).find((s) => s.id === id)!;

  it('offers only what fits the spot: no sofa for a desk, no lamp for a wall, no plant for the sofa spot', () => {
    const desk = shopView(spot('surf.desk-0'), styleAt(10), null);
    expect(desk.rows.map((r) => r.item.id)).toContain('lampSquareTable');
    expect(desk.rows.map((r) => r.item.id)).not.toContain('loungeSofa');
    expect(desk.rows.map((r) => r.item.id)).not.toContain('lampRoundFloor');
    expect(desk.rows.map((r) => r.item.id)).not.toContain('plantSmall1');
    const cell = shopView(spot('ne.3'), styleAt(10), null);
    expect(cell.rows.map((r) => r.item.id)).toContain('bookcaseOpen');
    expect(cell.rows.map((r) => r.item.id)).toContain('pottedPlant');
    expect(cell.rows.map((r) => r.item.id)).not.toContain('frameSquare');
    expect(cell.rows.map((r) => r.item.id)).not.toContain('loungeSofa');
    const sofa = shopView(spot('island.sofa'), styleAt(10), null);
    expect(sofa.rows.map((r) => r.item.id).sort()).toEqual(['loungeDesignSofa', 'loungeSofa']);
    expect(shopView(null, styleAt(10), null)).toEqual({ categories: [], rows: [], owned: [] });
  });

  it('never lists an item that is no longer for sale', () => {
    for (const id of ['ne.2', 'ne.3', 'sw.3', 'island.sofa'])
      expect(shopView(spot(id), styleAt(10), null).rows.map((r) => r.item.id)).not.toContain(
        'bookcaseClosedWide',
      );
  });

  it('marks what the level has not opened, and puts what can be bought now first', () => {
    const view = shopView(spot('sw.2', 4), styleAt(4), null);
    const locked = view.rows.filter((r) => r.lockedUntil !== null);
    expect(locked.length).toBeGreaterThan(0);
    expect(view.rows.find((r) => r.item.id === 'pottedPlant')!.lockedUntil).toBeNull();
    expect(view.rows.find((r) => r.item.id === 'bookcaseOpen')!.lockedUntil).toBe(6);
    const firstLocked = view.rows.findIndex((r) => r.lockedUntil !== null);
    expect(view.rows.slice(firstLocked).every((r) => r.lockedUntil !== null)).toBe(true);
    // buyable ones go cheapest first
    const buyable = view.rows.slice(0, firstLocked).map((r) => r.item.price);
    expect([...buyable].sort((a, b) => a - b)).toEqual(buyable);
  });

  it('filters by category and lists only categories that have something for the spot', () => {
    const all = shopView(spot('ne.3'), styleAt(10), null);
    expect(all.categories).toContain('plants');
    expect(all.categories).toContain('shelves');
    expect(all.categories).not.toContain('wall');
    const plants = shopView(spot('ne.3'), styleAt(10), 'plants');
    expect(plants.rows.length).toBeGreaterThan(0);
    expect(plants.rows.every((r) => r.item.category === 'plants')).toBe(true);
  });

  it('lists what the room owns and that fits, with how many', () => {
    const style = styleAt(6, { stash: { 'pottedPlant|sage': 2, 'loungeSofa|': 1, 'ghost|': 3 } });
    const view = shopView(spot('ne.3', 6), style, null);
    expect(view.owned).toEqual([
      expect.objectContaining({ count: 2, variant: 'sage', lookName: 'Sage' }),
    ]);
    expect(view.owned[0]!.item.id).toBe('pottedPlant');
    const lounge = shopView(spot('island.sofa', 6), style, null);
    expect(lounge.owned.map((o) => o.item.id)).toEqual(['loungeSofa']);
    expect(lounge.owned[0]!.lookName).toBe('Original');
  });
});

describe('purchases and their confirm', () => {
  it('prices a level by its step and has none at the top', () => {
    expect(levelPurchase('r', 1)).toEqual({
      kind: 'level',
      roomId: 'r',
      toLevel: 2,
      price: stepCost(2),
    });
    expect(levelPurchase('r', 9)).toEqual({
      kind: 'level',
      roomId: 'r',
      toLevel: 10,
      price: stepCost(10),
    });
    expect(levelPurchase('r', 10)).toBeNull();
  });

  it('prices decor with the premium finish included', () => {
    const lamp = itemOf('lampRoundFloor')!;
    expect(decorPurchase('r', 'read.side', 'Reading corner', lamp, null).price).toBe(
      priceOf(lamp, null),
    );
    expect(decorPurchase('r', 'read.side', 'Reading corner', lamp, 'brass').price).toBe(
      priceOf(lamp, 'brass'),
    );
    expect(priceOf(lamp, 'brass')).toBeGreaterThan(priceOf(lamp, null));
  });

  it('counts the Beans short', () => {
    expect(shortBy(100, 90)).toBe(0);
    expect(shortBy(40, 90)).toBe(50);
  });

  it('says what, where, the price and the balance after, in plain words, without listing what a level holds', () => {
    const fmt = (n: number): string => n.toLocaleString('en-US');
    const step = stepCost(4);
    const level = confirmCopy(levelPurchase('r', 3)!, 50000);
    expect(level.title).toBe('Level up to Level 4?');
    // the level is the user's: the confirm says every room gets it
    expect(level.lines).toEqual([
      'Every room moves up to Level 4.',
      `It costs ${fmt(step)} Beans. You will have ${fmt(50000 - step)} left.`,
    ]);
    expect(level.confirm).toBe(`Level up · ${fmt(step)}`);
    const sofa = priceOf(itemOf('loungeSofa')!, 'sage');
    const decor = confirmCopy(
      decorPurchase('r', 'island.sofa', 'Lounge: sofa', itemOf('loungeSofa')!, 'sage'),
      5000,
    );
    expect(decor.title).toBe('Buy Sofa (Sage)?');
    // what is bought is owned for every room; this room gets it now
    expect(decor.lines[0]).toContain('every room');
    expect(decor.lines[0]).toContain('Lounge: sofa');
    expect(decor.lines[1]).toBe(`It costs ${fmt(sofa)} Beans. You will have ${fmt(5000 - sofa)} left.`);
    expect(decor.confirm).toBe(`Buy · ${fmt(sofa)}`);
    expect(confirmCopy(decorPurchase('r', 'x', 'Desk 1', itemOf('books')!, null), 5).title).toBe(
      'Buy Books?',
    );
  });
});
