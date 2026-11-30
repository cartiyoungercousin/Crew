import { describe, expect, it } from 'vitest';
import { SEASONS } from '../../office/scene/backdrop/motion';
import { lifeAmounts } from '../../office/scene/backdrop/life';
import {
  PLATE,
  PLATE_MARGIN,
  SEASON_LOOKS,
  dayAmount,
  driftMotion,
  insideAny,
  nightAmount,
  outdoorsPlan,
  rectPoint,
} from './outdoorsPlan';
import { WORLD } from './Terrain';

const plan = outdoorsPlan();

describe('the horizon', () => {
  it('is the same every time', () => {
    expect(outdoorsPlan()).toEqual(plan);
  });

  it('matches the plate the street stands on', () => {
    expect(PLATE).toEqual(WORLD);
  });

  it('keeps every tree off the plate, close enough to keep its colours', () => {
    expect(plan.trees.length).toBeGreaterThan(100);
    for (const t of plan.trees) {
      const outside =
        t.x < PLATE.minX - PLATE_MARGIN + 1e-6 ||
        t.x > PLATE.maxX + PLATE_MARGIN - 1e-6 ||
        t.z < PLATE.minZ - PLATE_MARGIN + 1e-6 ||
        t.z > PLATE.maxZ + PLATE_MARGIN - 1e-6;
      expect(outside, `${t.x},${t.z}`).toBe(true);
      const dx = Math.max(PLATE.minX - t.x, 0, t.x - PLATE.maxX);
      const dz = Math.max(PLATE.minZ - t.z, 0, t.z - PLATE.maxZ);
      expect(Math.hypot(dx, dz)).toBeLessThan(50);
    }
  });

  it('puts the hills far out and the clouds high', () => {
    for (const h of plan.hills) expect(Math.hypot(h.x - 82, h.z)).toBeGreaterThan(200);
    for (const c of plan.clouds) expect(c.y).toBeGreaterThan(60);
  });

  it('walks round a rectangle', () => {
    const r = { minX: 0, maxX: 10, minZ: 0, maxZ: 10 };
    expect(rectPoint(r, 0, 0)).toEqual({ x: 0, z: 0 });
    expect(rectPoint(r, 0, 0.25)).toEqual({ x: 10, z: 0 });
    expect(rectPoint(r, 0, 0.5)).toEqual({ x: 10, z: 10 });
    expect(rectPoint(r, 2, 0)).toEqual({ x: -2, z: -2 });
  });
});

describe('the wind stays outside', () => {
  const rooms = [
    { minX: 0, maxX: 4, minZ: 0, maxZ: 5, minY: 0, maxY: 3.2 },
    { minX: 0, maxX: 4, minZ: 0, maxZ: 5, minY: -3.2, maxY: 0 },
  ];
  it('finds what is in a room, the basement included', () => {
    expect(insideAny(rooms, 2, 1.5, 2)).toBe(true);
    expect(insideAny(rooms, 2, -0.2, 2)).toBe(true);
  });
  it('leaves the garden and the roof terrace alone', () => {
    expect(insideAny(rooms, 5, 1.5, 2)).toBe(false);
    expect(insideAny(rooms, 2, 3.4, 2)).toBe(false);
    expect(insideAny([], 2, 1.5, 2)).toBe(false);
  });
});

describe('the seasons', () => {
  it('has a look for every season of the office backdrop', () => {
    for (const s of SEASONS) {
      const look = SEASON_LOOKS[s];
      expect(look.hills).toHaveLength(2);
      expect(look.round.length).toBeGreaterThan(1);
      expect(look.cone.length).toBeGreaterThan(0);
    }
  });

  it('follows the backdrop’s creatures: butterflies where it has them, none in winter', () => {
    for (const s of SEASONS) {
      const backdrop = lifeAmounts(0, s, 0).butterfly;
      expect(SEASON_LOOKS[s].butterflies, s).toBe(backdrop);
    }
    expect(SEASON_LOOKS.winter.fireflies).toBe(0);
    expect(SEASON_LOOKS.winter.drift?.kind).toBe('snow');
    expect(SEASON_LOOKS.autumn.drift?.kind).toBe('leaf');
    expect(SEASON_LOOKS.spring.drift?.kind).toBe('petal');
  });

  it('lets snow fall slower than leaves and seeds float', () => {
    expect(driftMotion('seed').fall).toBeLessThan(driftMotion('snow').fall);
    expect(driftMotion('snow').fall).toBeLessThan(driftMotion('leaf').fall);
  });

  it('sends the creatures of the day home before dark, and the fireflies out only when it is dark', () => {
    expect(dayAmount(0)).toBe(1);
    expect(dayAmount(1)).toBe(0);
    expect(nightAmount(0)).toBe(0);
    expect(nightAmount(0.2)).toBe(0);
    expect(nightAmount(1)).toBe(1);
  });
});
