import { describe, expect, it } from 'vitest';
import { addDamage, emptyBotWorld, planTrip, type Damage } from '@shared/home/botsDamage';
import {
  BRAIN,
  newBrain,
  pushOutOfRect,
  routeAround,
  standoffFor,
  stepBrain,
  tripItems,
  type Brain,
  type BrainInput,
  type Rect,
} from './botBrain';

const HOUSE: Rect = { minX: 12, maxX: 25, minZ: 6, maxZ: 18 };
const LOT: Rect = { minX: 0, maxX: 40, minZ: 0, maxZ: 48 };

function damageAt(x: number, y: number, z: number, nx: number, nz: number): Damage {
  const r = addDamage(
    emptyBotWorld(),
    {
      houseId: 'pebble',
      kind: 'stencil',
      x,
      y,
      z,
      nx,
      ny: 0,
      nz,
      size: 1,
      stencil: 'star',
      color: 0,
    },
    0,
  );
  if (!r.ok) throw new Error('add');
  return r.damage;
}

function input(over: Partial<BrainInput> = {}): BrainInput {
  return {
    dt: 1 / 30,
    footprint: HOUSE,
    lot: LOT,
    startTrip: null,
    hit: null,
    poke: false,
    ...over,
  };
}

function run(
  b: Brain,
  seconds: number,
  make: (t: number, s: Brain) => Partial<BrainInput> = () => ({}),
): { b: Brain; repaired: string[]; ended: number[]; phases: string[] } {
  let s = b;
  const repaired: string[] = [];
  const ended: number[] = [];
  const phases: string[] = [];
  for (let t = 0; t < seconds; t += 1 / 30) {
    const o = stepBrain(s, input(make(t, s)));
    s = o.state;
    repaired.push(...o.repaired);
    if (o.tripEnded) ended.push(o.tripEnded.beans);
    if (phases[phases.length - 1] !== s.phase) phases.push(s.phase);
  }
  return { b: s, repaired, ended, phases };
}

describe('routes round the house', () => {
  it('goes straight when nothing is in the way', () => {
    expect(routeAround({ x: 2, z: 3 }, { x: 30, z: 3 }, HOUSE)).toEqual([{ x: 30, z: 3 }]);
  });

  it('goes round a corner when the house is in the way, and the legs never cross the house', () => {
    const path = routeAround({ x: 8, z: 12 }, { x: 30, z: 12 }, HOUSE);
    expect(path.length).toBeGreaterThanOrEqual(2);
    expect(path[path.length - 1]).toEqual({ x: 30, z: 12 });
    let prev = { x: 8, z: 12 };
    for (const p of path) {
      // sample along the leg: never strictly inside the footprint
      for (let k = 0; k <= 20; k++) {
        const x = prev.x + ((p.x - prev.x) * k) / 20;
        const z = prev.z + ((p.z - prev.z) * k) / 20;
        const inside =
          x > HOUSE.minX + 1e-3 &&
          x < HOUSE.maxX - 1e-3 &&
          z > HOUSE.minZ + 1e-3 &&
          z < HOUSE.maxZ - 1e-3;
        expect(inside).toBe(false);
      }
      prev = p;
    }
  });

  it('pushes a point out of the house by the shortest way', () => {
    expect(pushOutOfRect({ x: 13, z: 12 }, HOUSE, 0.5).x).toBe(11.5);
    expect(pushOutOfRect({ x: 2, z: 2 }, HOUSE, 0.5)).toEqual({ x: 2, z: 2 });
  });

  it('stands a metre in front of a wall mark, facing it', () => {
    const s = standoffFor({ x: 20, z: 6, nx: 0, ny: 0, nz: -1 });
    expect(s.at).toEqual({ x: 20, z: 5 });
    expect(s.face).toBeCloseTo(0, 6);
    const g = standoffFor({ x: 30, z: 20, nx: 0, ny: 1, nz: 0 });
    expect(g.at.z).toBeLessThan(20);
  });
});

describe('a repair trip', () => {
  it('walks out after the wait, repairs the damage and walks home with a note', () => {
    const d = damageAt(20, 1.5, 6, 0, -1);
    const trip = tripItems(planTrip([d]));
    const b0 = newBrain({ x: 28.2, z: 9.4, yaw: 90 });
    const r = run(b0, 40, (t) => (t < 0.05 ? { startTrip: trip } : {}));
    expect(r.phases).toEqual(['goto', 'repair', 'return', 'activity']);
    expect(r.repaired).toEqual([d.id]);
    expect(r.ended).toEqual([10]);
    expect(r.b.x).toBeCloseTo(28.2, 1);
    expect(r.b.z).toBeCloseTo(9.4, 1);
  });

  it('a hole takes longer than a stencil, and a trip of several is paid for once', () => {
    const list = [
      damageAt(20, 1.5, 6, 0, -1),
      damageAt(21, 1.5, 6, 0, -1),
      damageAt(22, 1.5, 6, 0, -1),
    ];
    const trip = tripItems(planTrip(list));
    const r = run(newBrain({ x: 20, z: 3, yaw: 0 }), 80, (t) =>
      t < 0.05 ? { startTrip: trip } : {},
    );
    expect(r.repaired).toHaveLength(3);
    expect(r.ended).toEqual([30]);
    expect(BRAIN.holeSeconds).toBeGreaterThan(BRAIN.repairSeconds);
  });

  it('never walks through the house on the way', () => {
    const d = damageAt(26.5, 1.5, 12, 1, 0); // the far side
    const trip = tripItems(planTrip([d]));
    let s = newBrain({ x: 8, z: 12, yaw: 90 });
    let started = false;
    for (let t = 0; t < 60; t += 1 / 30) {
      const o = stepBrain(s, input(started ? {} : { startTrip: trip }));
      started = true;
      s = o.state;
      const inside =
        s.x > HOUSE.minX + 0.05 &&
        s.x < HOUSE.maxX - 0.05 &&
        s.z > HOUSE.minZ + 0.05 &&
        s.z < HOUSE.maxZ - 0.05;
      expect(inside).toBe(false);
    }
  });
});

describe('a blast and a splash', () => {
  it('a hard hit knocks a resident over, who lies there a moment and gets up', () => {
    const b0 = newBrain({ x: 10, z: 10, yaw: 0 });
    const r = run(b0, 6, (t) => (t < 0.05 ? { hit: { dx: 1, dz: 0, mag: 8 } } : {}));
    expect(r.phases[0]).toBe('tumble');
    expect(r.phases).toContain('down');
    expect(r.phases).toContain('getup');
    expect(r.phases[r.phases.length - 1]).toBe('activity');
    expect(r.b.fallen).toBe(0);
    expect(r.b.say?.text ?? 'Whoa!').toBe('Whoa!');
  });

  it('lies flat while down and is thrown away from the blast', () => {
    let s = newBrain({ x: 10, z: 10, yaw: 0 });
    s = stepBrain(s, input({ hit: { dx: 1, dz: 0, mag: 9 } })).state;
    let maxFallen = 0;
    for (let t = 0; t < 1.6; t += 1 / 30) {
      s = stepBrain(s, input()).state;
      maxFallen = Math.max(maxFallen, s.fallen);
    }
    expect(maxFallen).toBe(1);
    expect(s.x).toBeGreaterThan(10.3);
  });

  it('a gentle hit or a splash only gets a "Hey!"', () => {
    let s = newBrain({ x: 10, z: 10, yaw: 0 });
    s = stepBrain(s, input({ poke: true })).state;
    expect(s.say?.text).toBe('Hey!');
    expect(s.phase).toBe('activity');
    s = stepBrain(
      newBrain({ x: 10, z: 10, yaw: 0 }),
      input({ hit: { dx: 1, dz: 0, mag: 1 } }),
    ).state;
    expect(s.phase).toBe('activity');
    // it fades, and does not repeat at once
    for (let t = 0; t < BRAIN.saySeconds + 0.2; t += 1 / 30)
      s = stepBrain(s, input({ poke: true })).state;
    expect(s.say?.text ?? null).toBe(null);
  });

  it('a repairer who is knocked over carries on with the trip afterwards', () => {
    const d = damageAt(20, 1.5, 6, 0, -1);
    const trip = tripItems(planTrip([d]));
    let s = newBrain({ x: 20, z: 3, yaw: 0 });
    let repaired: string[] = [];
    for (let t = 0; t < 40; t += 1 / 30) {
      const hit = t > 0.4 && t < 0.45 ? { dx: 1, dz: 0, mag: 7 } : null;
      const o = stepBrain(s, input({ startTrip: t < 0.05 ? trip : null, hit }));
      s = o.state;
      repaired = [...repaired, ...o.repaired];
    }
    expect(repaired).toEqual([d.id]);
    expect(s.phase).toBe('activity');
  });
});
