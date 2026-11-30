import { describe, expect, it } from 'vitest';
import { levelsOf, TIER_IDS, type TierId } from '@shared/home/blueprint';
import { loadBlueprints } from '@shared/home/blueprints';
import { catalogItems } from '@shared/home/fixtures';
import type { HomeLayout, PlacedItem } from '@shared/home/layout';
import { migrateLayout } from '@shared/home/migrate';
import {
  CAMERA_SECONDS,
  MAX_RISE_TOTAL,
  TIER_TAGLINES,
  describeAdditions,
  easeInOut,
  easeOut,
  previewUpgrade,
  sequenceState,
  upgradeNote,
  upgradeSequence,
  upgradeToastTitle,
} from './upgradePlan';

const bps = loadBlueprints();
const lookup = (id: string) => catalogItems.find((i) => i.id === id);

function cottageLayout(extra: PlacedItem[] = []): HomeLayout {
  const bp = bps.cottage;
  const rooms = bp.floors[0]!.rooms.map((r) => ({
    roomId: r.id,
    floorMat: null,
    wallMat: null,
    items: [] as PlacedItem[],
  }));
  bp.starter.forEach((s, i) => {
    const room = rooms.find((r) => r.roomId === s.roomId);
    if (room && lookup(s.itemId))
      room.items.push({
        uid: `s${i}`,
        itemId: s.itemId,
        roomId: s.roomId,
        x: s.x,
        z: s.z,
        rot: s.rot,
        variant: null,
      });
  });
  for (const it of extra) rooms.find((r) => r.roomId === it.roomId)?.items.push(it);
  return { schema: 2, tier: 'cottage', expansions: [], revision: 1, rooms };
}

const view = (beans: number, layout = cottageLayout()) => ({
  tier: 'cottage' as TierId,
  blueprint: bps.cottage,
  layout,
  wallet: { beans, stars: 0 },
});

describe('the upgrade preview', () => {
  it('shows the price and the balance after, and whether it can be afforded', () => {
    const p = previewUpgrade(view(2000), 'house', lookup);
    expect(p).toMatchObject({
      tier: 'house',
      name: 'Family House',
      price: 1500,
      balance: 2000,
      after: 500,
      shortBy: 0,
      canAfford: true,
      isNext: true,
    });
    const poor = previewUpgrade(view(1200), 'house', lookup);
    expect(poor).toMatchObject({ canAfford: false, shortBy: 300, after: 0 });
  });

  it('only the next tier is buyable', () => {
    expect(previewUpgrade(view(99999), 'villa', lookup).isNext).toBe(false);
    expect(previewUpgrade(view(99999), 'house', lookup).isNext).toBe(true);
  });

  it('says what the next tier adds', () => {
    const house = previewUpgrade(view(9999), 'house', lookup);
    expect(house.floorsNow).toBe(1);
    expect(house.floorsAfter).toBe(2);
    expect(house.adds.join(' | ')).toMatch(/2 floors above ground/);
    const villa = describeAdditions(bps.house, bps.villa);
    expect(villa.join(' | ')).toMatch(/basement/i);
    expect(villa.join(' | ')).toMatch(/pool/i);
    expect(villa.join(' | ')).toMatch(/garage/i);
    expect(describeAdditions(bps.villa, bps.tower).join(' | ')).toMatch(/elevator/i);
    expect(describeAdditions(bps.tower, bps.skyscraper).join(' | ')).toMatch(
      /empty floors you can fit out \(800 Beans each\)/,
    );
    // the new ends of the ladder
    const cottage = describeAdditions(bps.cabin, bps.cottage).join(' | ');
    expect(cottage).toMatch(/home office/i);
    expect(cottage).toMatch(/den/i);
    const estate = describeAdditions(bps.skyscraper, bps.estate).join(' | ');
    expect(estate).toMatch(/4-car garage/);
    expect(estate).toMatch(/New rooms: .*and \d+ more/);
  });

  it('every tier has a one-line description for the panel, and the preview carries it', () => {
    for (const t of TIER_IDS) expect(TIER_TAGLINES[t].length, t).toBeGreaterThan(30);
    expect(previewUpgrade(view(9999), 'house', lookup).tagline).toBe(TIER_TAGLINES.house);
    expect(TIER_TAGLINES.estate).toMatch(/helipad/);
    expect(TIER_TAGLINES.estate).toMatch(/four-car garage/);
  });

  it('the furniture count is exactly what the real migration does', () => {
    const layout = cottageLayout();
    const total = layout.rooms.reduce((n, r) => n + r.items.length, 0);
    const moved = migrateLayout(layout, bps.cottage, bps.house, lookup);
    const p = previewUpgrade(view(9999, layout), 'house', lookup);
    expect(p.toInventory).toBe(moved.inventory.length);
    expect(p.kept).toBe(total - moved.inventory.length);
    expect(p.kept + p.toInventory).toBe(total);
    expect(p.carryOver).toMatch(
      total === p.kept ? /All \d+ items? stay/ : /go to your inventory, not sold/,
    );
  });

  it('names items that no longer fit', () => {
    // an item in a room that does not exist in the next tier cannot move, so it goes to the
    // inventory
    const stray: PlacedItem = {
      uid: 'stray',
      itemId: 'loungeSofa',
      roomId: 'gone-room',
      x: 1,
      z: 1,
      rot: 0,
      variant: null,
    };
    const layout = cottageLayout();
    layout.rooms.push({ roomId: 'gone-room', floorMat: null, wallMat: null, items: [stray] });
    const p = previewUpgrade(view(9999, layout), 'house', lookup);
    expect(p.toInventory).toBeGreaterThanOrEqual(1);
    expect(p.toInventoryNames.length).toBeGreaterThanOrEqual(1);
  });

  it('every tier previews from the one below it without throwing', () => {
    for (let i = 1; i < TIER_IDS.length; i++) {
      const from = TIER_IDS[i - 1] as TierId;
      const to = TIER_IDS[i] as TierId;
      const p = previewUpgrade(
        {
          tier: from,
          blueprint: bps[from],
          layout: {
            schema: 2,
            tier: from,
            expansions: [],
            revision: 1,
            rooms: bps[from].floors
              .flatMap((f) => f.rooms)
              .map((r) => ({ roomId: r.id, floorMat: null, wallMat: null, items: [] })),
          },
          wallet: { beans: 0, stars: 0 },
        },
        to,
        lookup,
      );
      expect(p.price).toBe(bps[to].price);
      expect(p.adds.length).toBeGreaterThan(0);
    }
  });

  it('the receipt note says how many items went to the inventory and how many gifts came', () => {
    expect(upgradeNote(0, 0)).toBe('Everything stayed where you put it.');
    expect(upgradeNote(1, 0)).toBe(
      '1 item went to your inventory because it did not fit the new plan.',
    );
    expect(upgradeNote(12, 5)).toBe(
      '12 items went to your inventory because they did not fit the new plan. 5 free pieces came with the new rooms.',
    );
    expect(upgradeNote(0, 1)).toBe('1 free piece came with the new rooms.');
    expect(upgradeToastTitle('villa')).toBe('Upgraded to Villa');
    expect(upgradeToastTitle('house')).toBe('Upgraded to Family House');
  });
});

describe('the upgrade sequence (pure data)', () => {
  it('raises the floors from the lowest up, one after another', () => {
    const levels = levelsOf(bps.villa);
    const seq = upgradeSequence(levels, false);
    expect(seq.levels.map((l) => l.level)).toEqual([-1, 0, 1]);
    for (let i = 1; i < seq.levels.length; i++) {
      expect(seq.levels[i]!.start).toBeGreaterThan(seq.levels[i - 1]!.start);
    }
    expect(seq.roof.start).toBeGreaterThan(seq.levels[seq.levels.length - 1]!.start);
    expect(seq.furniture.start).toBeGreaterThan(seq.roof.start);
    expect(seq.agentsAt).toBeGreaterThanOrEqual(seq.furniture.start + seq.furniture.duration);
    expect(seq.total).toBeGreaterThan(seq.agentsAt);
    expect(seq.veil).toBeNull();
  });

  it('the Skyscraper (12 levels) stays short: faster stagger, about five seconds', () => {
    const seq = upgradeSequence(levelsOf(bps.skyscraper), false);
    expect(seq.levels).toHaveLength(12);
    expect(seq.total).toBeLessThan(6.5);
    const cottage = upgradeSequence(levelsOf(bps.cottage), false);
    expect(cottage.total).toBeLessThan(seq.total);
    expect(MAX_RISE_TOTAL).toBeLessThan(4);
  });

  it('level progress eases from 0 to 1 and never goes backwards', () => {
    const seq = upgradeSequence([0, 1, 2], false);
    for (const { level, start, duration } of seq.levels) {
      expect(sequenceState(seq, start - 0.01).levels.get(level)).toBe(0);
      expect(sequenceState(seq, start + duration + 0.01).levels.get(level)).toBe(1);
      let prev = 0;
      for (let t = start; t <= start + duration; t += duration / 20) {
        const v = sequenceState(seq, t).levels.get(level)!;
        expect(v).toBeGreaterThanOrEqual(prev);
        prev = v;
      }
    }
  });

  it('the camera, roof and furniture finish; the agents are released last', () => {
    const seq = upgradeSequence([0, 1], false);
    const mid = sequenceState(seq, 0.3);
    expect(mid.camera).toBeGreaterThan(0);
    expect(mid.camera).toBeLessThan(1);
    expect(mid.agents).toBe(false);
    expect(sequenceState(seq, CAMERA_SECONDS + 0.01).camera).toBe(1);
    const end = sequenceState(seq, seq.total);
    expect(end).toMatchObject({
      camera: 1,
      roof: 1,
      furniture: 1,
      agents: true,
      done: true,
      veil: 0,
    });
    expect([...end.levels.values()].every((v) => v === 1)).toBe(true);
    expect(sequenceState(seq, seq.agentsAt - 0.01).agents).toBe(false);
  });

  it('reduced motion is a crossfade: nothing rises, a veil fades out and back over the swap', () => {
    const seq = upgradeSequence([0, 1, 2], true);
    expect(seq.reduced).toBe(true);
    expect(seq.total).toBeLessThanOrEqual(0.6);
    const start = sequenceState(seq, 0);
    expect(start.veil).toBe(0);
    expect(start.swapped).toBe(false);
    const covered = sequenceState(seq, 0.18);
    expect(covered.veil).toBeCloseTo(1, 5);
    expect(covered.swapped).toBe(true);
    expect(sequenceState(seq, 0.34).veil).toBeLessThan(1);
    const end = sequenceState(seq, seq.total);
    expect(end.veil).toBeCloseTo(0, 5);
    expect(end.done).toBe(true);
    expect([...end.levels.values()].every((v) => v === 1)).toBe(true);
    // levels are full height the whole time: nothing animates
    expect([...sequenceState(seq, 0.05).levels.values()].every((v) => v === 1)).toBe(true);
  });

  it('easing is monotonic and clamped', () => {
    for (const f of [easeOut, easeInOut]) {
      expect(f(-1)).toBe(0);
      expect(f(0)).toBe(0);
      expect(f(1)).toBe(1);
      expect(f(2)).toBe(1);
      let prev = 0;
      for (let t = 0; t <= 1; t += 0.05) {
        expect(f(t)).toBeGreaterThanOrEqual(prev);
        prev = f(t);
      }
    }
  });

  it('a house with no levels still has a valid, finite timeline', () => {
    const seq = upgradeSequence([], false);
    expect(Number.isFinite(seq.total)).toBe(true);
    expect(sequenceState(seq, seq.total).done).toBe(true);
  });
});
