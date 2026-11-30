import { describe, expect, it } from 'vitest';
import {
  deriveStash,
  effectiveStyle,
  normalizeAccount,
  purchaseRows,
  reconcileAccount,
  countOf,
  type AccountStyle,
} from './account';
import {
  ASPIRATIONAL_FACTOR,
  DECOR_PRICE_FACTOR,
  decorPrice,
  levelPrice,
  tidy,
} from './pricing';
import { LEVEL_DESIGN_TOTALS, LEVEL_TOTALS } from './levels';
import { OFFICE_ITEMS, authoredPrice } from './shop';
import { emptyStyle } from './style';

const room = (level: number, decor = {}, stash = {}) => ({ level, decor, stash });

describe('the account record', () => {
  it('reads defensively: bad levels, unknown pieces and bad counts are dropped', () => {
    expect(normalizeAccount(null)).toEqual({ level: 1, owned: {} });
    expect(normalizeAccount('x')).toEqual({ level: 1, owned: {} });
    const a = normalizeAccount({
      level: 7,
      owned: { 'fiddleFig|sage': 2, 'ghost|': 1, 'books|': 0, 'floorCushions|': 'many', 'rugRunner|': 500 },
    });
    expect(a.level).toBe(7);
    expect(a.owned).toEqual({ 'fiddleFig|sage': 2, 'rugRunner|': 99 });
    expect(normalizeAccount({ level: 99 }).level).toBe(1);
  });

  it('derives a room’s storage from what is owned minus what stands in it', () => {
    const owned = { 'pottedPlant|': 2, 'books|': 1, 'fiddleFig|sage': 1 };
    const decor = { 'ne.3': { item: 'pottedPlant', variant: null } };
    expect(deriveStash(owned, decor)).toEqual({ 'pottedPlant|': 1, 'books|': 1, 'fiddleFig|sage': 1 });
    // two standing, two owned: none left; more standing than owned never goes negative
    expect(
      deriveStash(owned, {
        'ne.3': { item: 'pottedPlant', variant: null },
        'sw.2': { item: 'pottedPlant', variant: null },
        'ne.4': { item: 'pottedPlant', variant: null },
      }),
    ).toEqual({ 'books|': 1, 'fiddleFig|sage': 1 });
  });

  it('shows a room at the account’s level with its own arrangement and picks', () => {
    const account: AccountStyle = { level: 9, owned: { 'books|': 1 } };
    const mine = { ...emptyStyle(), level: 2, view: 'sea' as const, theme: 'studio' as const };
    const e = effectiveStyle(account, mine);
    expect(e).toMatchObject({ level: 9, view: 'sea', theme: 'studio', stash: { 'books|': 1 } });
  });
});

describe('reconciling the account with what exists', () => {
  it('takes the highest level of any room and the biggest room’s worth of each look', () => {
    const next = reconcileAccount({ level: 1, owned: {} }, [
      room(10, { 'ne.3': { item: 'fiddleFig', variant: 'sage' } }, { 'books|': 1 }),
      room(1, { 'ne.3': { item: 'fiddleFig', variant: 'sage' } }),
      room(3, { a: { item: 'pottedPlant', variant: null }, b: { item: 'pottedPlant', variant: null } }),
    ]);
    expect(next.level).toBe(10);
    expect(next.owned).toEqual({ 'fiddleFig|sage': 1, 'books|': 1, 'pottedPlant|': 2 });
  });

  it('only raises: it never lowers a level or a count, and gives the same account back when nothing is new', () => {
    const account: AccountStyle = { level: 8, owned: { 'books|': 3 } };
    expect(reconcileAccount(account, [room(2, {}, { 'books|': 1 })])).toBe(account);
    expect(reconcileAccount(account, [])).toBe(account);
    const raised = reconcileAccount(account, [room(9, {}, { 'books|': 4 })]);
    expect(raised).toEqual({ level: 9, owned: { 'books|': 4 } });
    expect(reconcileAccount(raised, [room(9, {}, { 'books|': 4 })])).toBe(raised);
  });

  it('floors the pieces by the ledger and the level by its level rows, ignoring the house shop’s rows', () => {
    const rows = purchaseRows([
      { sourceKey: 'purchase:room-decor-r1-a', sourceIds: ['r1', 'pottedPlant'] },
      { sourceKey: 'purchase:room-decor-r1-b', sourceIds: ['r1', 'pottedPlant'] },
      { sourceKey: 'purchase:room-decor-r2-c', sourceIds: ['r2', 'pottedPlant'] },
      { sourceKey: 'purchase:room-level-r1-6', sourceIds: ['r1', 'level-6'] },
      { sourceKey: 'purchase:account-level-8', sourceIds: ['account', 'level-8'] },
      { sourceKey: 'purchase:house-buy-1', sourceIds: ['x', 'pottedPlant'] },
    ]);
    expect(rows).toHaveLength(5);
    const next = reconcileAccount({ level: 1, owned: {} }, [], rows);
    expect(next.level).toBe(8);
    // two bought for r1, one for r2: the most for one room is two
    expect(next.owned).toEqual({ 'pottedPlant|': 2 });
    // a record that already holds them (in a look the ledger does not know) is enough
    expect(
      reconcileAccount({ level: 1, owned: {} }, [room(1, {}, { 'pottedPlant|sage': 2 })], rows).owned,
    ).toEqual({ 'pottedPlant|sage': 2 });
  });

  it('counts decor and storage together', () => {
    expect(
      countOf({ a: { item: 'books', variant: null } }, { 'books|': 2, 'fiddleFig|sage': 1 }),
    ).toEqual({ 'books|': 3, 'fiddleFig|sage': 1 });
  });
});

describe('pricing', () => {
  it('scales the level curve by one factor and keeps its shape', () => {
    expect(levelPrice(100_000)).toBe(250_000);
    LEVEL_DESIGN_TOTALS.forEach((n, i) => expect(LEVEL_TOTALS[i]).toBe(levelPrice(n)));
  });

  it('rounds to figures that read as chosen', () => {
    expect(tidy(62.5)).toBe(65);
    expect(tidy(112.5)).toBe(110);
    expect(tidy(1008)).toBe(1000);
    expect(tidy(2048)).toBe(2050);
    expect(tidy(1)).toBe(5);
  });

  it('prices every piece of the shop from its design price, the proud ones higher still, and the rest 2.5 times', () => {
    for (const item of OFFICE_ITEMS) {
      const design = authoredPrice(item.id) as number;
      expect(item.price).toBe(decorPrice(design));
      expect(Number.isInteger(item.price)).toBe(true);
      expect(item.price % 5).toBe(0);
    }
    expect(decorPrice(40)).toBe(100);
    expect(decorPrice(40)).toBeCloseTo(40 * DECOR_PRICE_FACTOR, -1);
    expect(decorPrice(700) / 700).toBeGreaterThan(ASPIRATIONAL_FACTOR - 0.1);
    expect(decorPrice(700) / 700).toBeGreaterThan(decorPrice(200) / 200);
  });
});
