// Moving back into a house: the yard comes back as the user left it.

import { describe, expect, it } from 'vitest';
import { STARTER_TIER } from '@shared/home/blueprint';
import type { PlacedItem } from '@shared/home/layout';
import { arrangementKey } from './houses';
import { getKvJson, listItemRows, setItemPlacement, setKvJson } from '../storage/home';
import { makeHome, realCatalog, type HomeRig } from './testKit';

const placed = (rig: HomeRig): PlacedItem[] =>
  rig.home.getHome().layout.rooms.flatMap((r) => r.items);
const at = (rig: HomeRig, uid: string): string => {
  const it = placed(rig).find((i) => i.uid === uid);
  return it ? `${it.roomId}:${it.x},${it.z},${it.rot}` : 'inventory';
};

// A cottage with two lamp posts stood 2 m apart in the front yard (the yard rules want 4 m between
// them).
function crowded(): { rig: HomeRig; a: string; b: string } {
  const rig = makeHome({
    agents: ['a'],
    starterTier: STARTER_TIER,
    catalog: realCatalog(),
    beans: 900_000,
  });
  expect(rig.home.upgradeTier('cottage')).toMatchObject({ ok: true });
  for (let i = 0; i < 2; i++)
    expect(rig.home.buyItem({ itemId: 'lampPost' })).toMatchObject({ ok: true });
  const lamps = listItemRows(rig.db).filter((r) => r.itemId === 'lampPost');
  const [a, b] = [lamps[lamps.length - 2]!.uid, lamps[lamps.length - 1]!.uid];
  const put = (uid: string, x: number): void =>
    setItemPlacement(rig.db, uid, {
      roomId: 'frontyard',
      x,
      z: 4.5,
      rot: 0,
      mountY: null,
      onUid: null,
    });
  put(a, 20);
  put(b, 22);
  return { rig, a, b };
}

describe('moving back into a house', () => {
  it('keeps every piece of the yard where the owner left it', () => {
    const { rig, a, b } = crowded();
    const left = [at(rig, a), at(rig, b)];
    expect(left).not.toContain('inventory');
    expect(rig.home.moveHouse('cabin')).toMatchObject({ ok: true });
    const back = rig.home.moveHouse('cottage');
    expect(back).toMatchObject({ ok: true, stored: 0 });
    expect([at(rig, a), at(rig, b)]).toEqual(left);
  });

  it('an arrangement kept by older yard rules is tidied, once, and the owner is told what went to storage', () => {
    const { rig, a, b } = crowded();
    expect(rig.home.moveHouse('cabin')).toMatchObject({ ok: true });
    const key = arrangementKey('cottage');
    const saved = getKvJson<Record<string, unknown>>(rig.db, key, {});
    const { yard: _yard, ...older } = saved;
    setKvJson(rig.db, key, older);
    const back = rig.home.moveHouse('cottage');
    expect(back).toMatchObject({ ok: true });
    // the second lamp could not stay 2 m from the first
    expect([at(rig, a), at(rig, b)].join()).not.toBe(
      ['frontyard:20,4.5,0', 'frontyard:22,4.5,0'].join(),
    );
    const tidied = [at(rig, a), at(rig, b)];
    expect(rig.home.moveHouse('cabin')).toMatchObject({ ok: true });
    expect(rig.home.moveHouse('cottage')).toMatchObject({ ok: true, stored: 0 });
    expect([at(rig, a), at(rig, b)]).toEqual(tidied);
  });
});
