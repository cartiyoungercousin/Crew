import { describe, expect, it } from 'vitest';
import shipped from '../../../../assets/catalog/catalog.json';
import { TIER_IDS } from '@shared/home/blueprint';
import { seatsOf, type CatalogItem } from '@shared/home/catalog';
import { loadBlueprints } from '@shared/home/blueprints';
import { ElevatorRig } from './Connectors';
import type { ModuleLibrary } from './ModuleLibrary';
import { levelY } from './plan';

const items = shipped.items as unknown as CatalogItem[];
const byId = new Map(items.map((i) => [i.id, i]));
const bps = loadBlueprints({
  seatsOf: (id) => seatsOf(byId.get(id)),
  knownItem: (id) => byId.has(id),
});
const noKit = { get: () => null } as unknown as ModuleLibrary;

const lifts = TIER_IDS.flatMap((t) =>
  bps[t].connectors.filter((c) => c.kind === 'elevator').map((c) => ({ tier: t, c })),
);

function rigOf(i: number): ElevatorRig {
  const { c } = lifts[i]!;
  return new ElevatorRig(
    c,
    {
      connector: c,
      key: null,
      x: (c.rect.minX + c.rect.maxX) / 2,
      z: (c.rect.minZ + c.rect.maxZ) / 2,
      y: levelY(Math.min(...c.levels)),
    },
    noKit,
    () => null,
  );
}

function check(
  rig: ElevatorRig,
  levels: readonly number[],
  prevY: number,
  prevShut: boolean,
  drawn: (level: number) => boolean,
): void {
  for (const level of levels) {
    const open = rig.doorOpenAt(level);
    if (open > 0) {
      expect(Math.abs(rig.cabY - levelY(level)), `landing ${level} open, car away`).toBeLessThan(
        0.02,
      );
      expect(rig.stoppedAt).toBe(level);
      if (drawn(level)) expect(rig.cabVisible, `landing ${level} open, car not drawn`).toBe(true);
    }
  }
  if (Math.abs(rig.cabY - prevY) > 1e-6)
    expect(prevShut, 'the car moved with a door open').toBe(true);
}

const shutNow = (rig: ElevatorRig, levels: readonly number[]): boolean =>
  rig.doorsOpen === 0 && levels.every((l) => rig.doorOpenAt(l) === 0);

describe('the elevator never opens onto an empty shaft', () => {
  it('there are houses with an elevator', () => {
    expect(lifts.length).toBeGreaterThanOrEqual(3);
  });

  it('a call from every floor of every house brings the car there, doors open only once it has arrived; drawn only the caller floor', () => {
    for (let i = 0; i < lifts.length; i++) {
      const { tier, c } = lifts[i]!;
      const rig = rigOf(i);
      const order = [...c.levels].reverse();
      for (const level of order) {
        const drawn = (l: number): boolean => l === level;
        rig.setLevelVisible(drawn);
        rig.call(level);
        let t = 0;
        let prevY = rig.cabY;
        let prevShut = shutNow(rig, c.levels);
        while (!rig.cabReady(level) && t < 60) {
          rig.update(1 / 30);
          check(rig, c.levels, prevY, prevShut, drawn);
          prevY = rig.cabY;
          prevShut = shutNow(rig, c.levels);
          t += 1 / 30;
        }
        expect(rig.cabReady(level), `${tier} call from ${level}`).toBe(true);
        expect(rig.cabVisible, `${tier}: the car at ${level} is drawn`).toBe(true);
        // and the doors shut again by themselves when nobody uses it
        for (let k = 0; k < 30 * 10; k++) rig.update(1 / 30);
        expect(rig.doorOpenAt(level)).toBe(0);
      }
    }
  });

  it('an agent who changes their mind on the way never leaves the owner shut in with them', () => {
    const { c } = lifts[0]!;
    const levels = [...c.levels];
    const [from, to] = [levels[0]!, levels[levels.length - 1]!];
    // (given up at every moment of the trip: the doors closing, the car between two floors, the
    // doors opening)
    for (let at = 0.1; at < 16; at += 0.35) {
      const rig = rigOf(0);
      const trip = rig.request(from, to);
      for (let t = 0; t < at; t += 1 / 60) {
        if (trip.phase === 'boarding') trip.boarded = true;
        rig.hold = trip.boarded;
        rig.update(1 / 60);
      }
      if (!trip.boarded || trip.phase === 'done') continue;
      rig.cancel(trip);
      rig.hold = true;
      for (let t = 0; t < 20; t += 1 / 60) rig.update(1 / 60);
      expect(rig.cabReady(rig.stoppedAt), `given up after ${at.toFixed(2)} s`).toBe(true);
      expect(rig.doorOpenAt(rig.stoppedAt)).toBe(1);
    }
  });

  it('random calls, rides and the owner driving the car keep every invariant', () => {
    let seed = 7;
    const rand = (): number => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    for (let i = 0; i < lifts.length; i++) {
      const { c } = lifts[i]!;
      const rig = rigOf(i);
      const lv = c.levels;
      const pick = (): number => lv[Math.floor(rand() * lv.length)]!;
      let prevY = rig.cabY;
      let prevShut = shutNow(rig, lv);
      let drawn = (_l: number): boolean => true;
      for (let step = 0; step < 6000; step++) {
        const r = rand();
        if (r < 0.01) rig.call(pick());
        else if (r < 0.02) {
          const trip = rig.request(pick(), pick());
          if (rand() < 0.5) trip.boarded = true;
        } else if (r < 0.025) {
          const v = pick();
          drawn = (l: number): boolean => l === v;
          rig.setLevelVisible(drawn);
        } else if (r < 0.03) rig.hold = !rig.hold;
        rig.update(rand() < 0.05 ? 0.2 : 1 / 60);
        check(rig, lv, prevY, prevShut, drawn);
        // the car is drawn whenever a level it is at or passing is drawn
        const at = rig.cabY / 3.2;
        if (drawn(Math.floor(at + 1e-4)) || drawn(Math.ceil(at - 1e-4)))
          expect(rig.cabVisible, 'the car at a drawn level').toBe(true);
        prevY = rig.cabY;
        prevShut = shutNow(rig, lv);
      }
      // the user's ride: the car is driven between floors; the landing doors open only at a whole
      // floor
      const from = rig.stoppedAt;
      const to = from === lv[0] ? lv[lv.length - 1]! : lv[0]!;
      for (let k = 0; k <= 40; k++) {
        const f = k / 40;
        const doors = k < 5 ? 1 - k / 5 : k > 35 ? (k - 35) / 5 : 0;
        rig.drive(from + (to - from) * Math.min(1, Math.max(0, (k - 5) / 30)), doors);
        rig.update(1 / 60);
        for (const level of lv)
          if (rig.doorOpenAt(level) > 0)
            expect(Math.abs(rig.cabY - levelY(level)), `driven ${f}`).toBeLessThan(0.02);
      }
      rig.release();
      expect(rig.stoppedAt).toBe(to);
    }
  });
});
