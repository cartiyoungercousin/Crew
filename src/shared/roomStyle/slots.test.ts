import { describe, expect, it } from 'vitest';
import { OFFICE_ITEMS } from './shop';
import {
  ITEM_ROLES,
  MAX_DESK_SLOTS,
  MAX_SILL_WINDOWS,
  SILL_SPOTS_PER_WINDOW,
  TOP_SPOTS,
  WALL_SLOT_COUNT,
  ZONE_SPOTS,
  allSlotIds,
  isLegacySlot,
  isSlotId,
  openSlots,
  plantBudget,
  plantSpotCount,
  slotInfo,
  zoneLevel,
  zoneSpot,
} from './slots';

describe('the static slot table', () => {
  it('knows every slot id it lists, once', () => {
    const ids = allSlotIds();
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(slotInfo(id), id).not.toBeNull();
    expect(ids).toHaveLength(
      WALL_SLOT_COUNT * 2 +
        ZONE_SPOTS.length +
        4 +
        MAX_DESK_SLOTS +
        3 +
        TOP_SPOTS.length +
        MAX_SILL_WINDOWS * SILL_SPOTS_PER_WINDOW,
    );
  });

  it('refuses anything that is not a slot, and knows the ids of the old grid layout as legacy', () => {
    for (const bad of [
      '',
      'wall',
      'wall.z-80',
      'wall.q-1',
      'ne.0',
      'ne.6',
      'ne.1',
      'sw.1',
      'rug.big',
      'surf.desk-12',
      'surf.desk-',
      '../x',
      'a'.repeat(40),
      // the old grid layout
      'corner.e1-0',
      'corner.s5-5',
      'lounge.s0',
      'lounge.e1',
      'rug.e0',
      'rug.s0',
    ])
      expect(slotInfo(bad), bad).toBeNull();
    for (const legacy of [
      'corner.e1-0',
      'corner.s5-5',
      'lounge.s0',
      'lounge.e1',
      'rug.e0',
      'rug.s0',
      'ne.1',
      'sw.1',
    ])
      expect(isLegacySlot(legacy), legacy).toBe(true);
    for (const now of ['ne.2', 'island.sofa', 'rug.lounge', 'wall.z-3', 'surf.desk-0'])
      expect(isLegacySlot(now), now).toBe(false);
    expect(isSlotId(7)).toBe(false);
    expect(isSlotId('rug.lounge')).toBe(true);
    expect(isSlotId('island.sofa')).toBe(true);
  });

  it('opens a floor spot exactly when the room has grown the floor it needs (two levels per metre)', () => {
    const at = (id: string): number => slotInfo(id)!.minLevel;
    expect([2, 3, 4, 5].map((k) => at(`ne.${k}`))).toEqual([4, 6, 8, 10]);
    expect([2, 3, 4, 5].map((k) => at(`sw.${k}`))).toEqual([4, 6, 8, 10]);
    expect(at('read.chair')).toBe(6);
    expect(at('coffee.stool')).toBe(4);
    expect(at('island.sofa')).toBe(6);
    expect(at('island.table')).toBe(6);
    expect(at('island.chair-e')).toBe(8);
    expect(at('plaza.corner')).toBe(10);
    for (const z of ZONE_SPOTS) {
      expect(zoneLevel(z), z.id).toBeGreaterThanOrEqual(2);
      expect(zoneLevel(z), z.id).toBeLessThanOrEqual(10);
    }
  });

  it('opens wall spots at level 3, the island rug with the island, desks and the other rugs at 2', () => {
    expect(slotInfo('wall.z-0')!.minLevel).toBe(3);
    expect(slotInfo('wall.x-79')!.minLevel).toBe(3);
    expect(slotInfo('rug.island')!.minLevel).toBe(6);
    expect(slotInfo('rug.lounge')!.minLevel).toBe(2);
    expect(slotInfo('rug.door')!.minLevel).toBe(2);
    expect(slotInfo('surf.desk-3')!.minLevel).toBe(2);
    expect(slotInfo('surf.coffee')!.minLevel).toBe(4);
  });

  it('says what each spot takes, and every spot takes something the shop sells', () => {
    const sold = new Set(OFFICE_ITEMS.filter((i) => !i.retired).map((i) => i.role));
    for (const id of allSlotIds()) {
      const info = slotInfo(id)!;
      expect(info.accepts.length, id).toBeGreaterThan(0);
      for (const role of info.accepts) {
        expect(ITEM_ROLES, `${id} accepts an unknown role`).toContain(role);
        expect(sold.has(role), `${id}: nothing sells a ${role}`).toBe(true);
      }
    }
  });

  it('keeps plants a strict budget: two at Level 2, rising slowly to six at Level 10', () => {
    expect([2, 3, 4, 5, 6, 7, 8, 9, 10].map(plantBudget)).toEqual([2, 2, 3, 3, 4, 4, 5, 5, 6]);
    expect(plantBudget(1)).toBe(0);
    const ids = allSlotIds();
    for (let level = 1; level <= 10; level++)
      expect(plantSpotCount(ids, level), `Level ${level}`).toBeLessThanOrEqual(plantBudget(level));
    // and the budget is nearly used: a room is not left without its few plants (one short at most)
    for (const level of [2, 4, 6, 8, 10])
      expect(plantSpotCount(ids, level), `Level ${level}`).toBeGreaterThanOrEqual(
        plantBudget(level) - 1,
      );
  });

  it('puts lamps and furniture only where they belong', () => {
    expect(slotInfo('ne.2')!.accepts).toEqual(expect.arrayContaining(['coffee', 'storage']));
    expect(slotInfo('island.sofa')!.accepts).toEqual(['sofa']);
    expect(slotInfo('island.table')!.accepts).toEqual(['table']);
    expect(slotInfo('rug.island')!.accepts).toEqual(['rug']);
    expect(slotInfo('rug.door')!.accepts).toEqual(['mat']);
    // a desk takes desk things only: no plant on every desk
    for (let k = 0; k < MAX_DESK_SLOTS; k++)
      expect(slotInfo(`surf.desk-${k}`)!.accepts).toEqual(['deskware', 'desktoy']);
    // hooks hang by the door only
    expect(slotInfo('wall.z-3')!.accepts).toContain('hooks');
    expect(slotInfo('wall.z-30')!.accepts).not.toContain('hooks');
    expect(slotInfo('wall.x-3')!.accepts).not.toContain('hooks');
  });

  it('says which seat faces which spot, and the focus is a spot that exists', () => {
    for (const z of ZONE_SPOTS)
      if (z.focus) expect(zoneSpot(z.focus), `${z.id} -> ${z.focus}`).not.toBeNull();
    expect(zoneSpot('island.sofa')!.focus).toBe('island.table');
    expect(zoneSpot('island.chair-w')!.focus).toBe('island.table');
  });

  it('dresses a group from its anchor out: a lamp, a stool or a rug never stands before the piece it belongs with', () => {
    const needing = allSlotIds().filter((id) => slotInfo(id)!.support !== null);
    expect(needing).toEqual(
      expect.arrayContaining([
        'island.lamp',
        'island.side',
        'island.pouf',
        'coffee.stool',
        'read.side',
        'island.table',
        'island.sofa',
        'talk.table',
        'talk.chair-a',
        'surf.coffee',
      ]),
    );
    for (const id of needing) {
      const info = slotInfo(id)!;
      const anchor = slotInfo(info.support!.slot);
      expect(anchor, `${id} needs a spot that exists`).not.toBeNull();
      // the anchor opens no later, and does not itself wait for the one that waits for it
      expect(anchor!.minLevel, id).toBeLessThanOrEqual(info.minLevel);
      expect(anchor!.support?.slot, id).not.toBe(id);
      if (info.support!.role) expect(anchor!.accepts, id).toContain(info.support!.role);
    }
    expect(slotInfo('island.lamp')!.support).toEqual({ slot: 'island.sofa', role: null, y: 0 });
    expect(slotInfo('island.table')!.support).toEqual({ slot: 'rug.island', role: null, y: 0 });
    expect(slotInfo('island.sofa')!.support).toEqual({ slot: 'island.table', role: null, y: 0 });
    // the anchors of a group depend on nothing: its rug, the reading chair, the coffee cell
    for (const id of ['rug.island', 'rug.talk', 'read.chair', 'ne.2', 'rug.lounge'])
      expect(slotInfo(id)!.support, id).toBeNull();
  });

  it('puts the support of a surface spot among the slots', () => {
    const coffee = slotInfo('surf.coffee')!;
    expect(coffee.support).toEqual({ slot: 'ne.2', role: 'coffee', y: 1.11 });
    expect(slotInfo(coffee.support!.slot)!.accepts).toContain('coffee');
  });

  it('lists the slots a level has opened among the ones a layout offers', () => {
    const offered = ['ne.2', 'ne.3', 'wall.z-1', 'island.sofa', 'surf.desk-0', 'nope'];
    expect(openSlots(offered, 1)).toEqual([]);
    expect(openSlots(offered, 2)).toEqual(['surf.desk-0']);
    expect(openSlots(offered, 4)).toEqual(['ne.2', 'wall.z-1', 'surf.desk-0']);
    expect(openSlots(offered, 6)).toContain('island.sofa');
  });
});
