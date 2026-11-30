import { describe, expect, it } from 'vitest';
import shipped from '../../../../assets/catalog/catalog.json';
import type { CatalogItem } from '@shared/home/catalog';
import {
  lampIsOn,
  lampKindOf,
  lampLightHeight,
  lampLights,
  lampSpot,
  lampSwitch,
  resetLampSwitches,
  setLampSwitch,
  type LampLight,
} from './catalogLamps';

const ITEMS = shipped.items as unknown as CatalogItem[];
const cat = (id: string) => {
  const c = ITEMS.find((i) => i.id === id);
  if (!c) throw new Error(`no catalog item ${id}`);
  return c;
};

describe('which catalog items are lamps', () => {
  it('every bought lamp is one, by where it stands', () => {
    expect(lampKindOf(cat('lampRoundFloor'))).toBe('floor');
    expect(lampKindOf(cat('lampSquareFloor'))).toBe('floor');
    expect(lampKindOf(cat('arcLamp'))).toBe('floor');
    expect(lampKindOf(cat('lampRoundTable'))).toBe('table');
    expect(lampKindOf(cat('lampSquareTable'))).toBe('table');
    expect(lampKindOf(cat('lampWall'))).toBe('wall');
    expect(lampKindOf(cat('lampPost'))).toBe('post');
  });

  it('other lights (strings, pool lights) and furniture are not', () => {
    expect(lampKindOf(cat('festoonPosts'))).toBeNull();
    expect(lampKindOf(cat('poolLights'))).toBeNull();
    for (const i of ITEMS.filter((x) => x.category !== 'light')) expect(lampKindOf(i)).toBeNull();
  });

  it('no light-category lamp in the catalog is missed', () => {
    const lights = ITEMS.filter((i) => i.category === 'light' && /lamp/i.test(i.id));
    for (const l of lights) expect(lampKindOf(l), l.id).not.toBeNull();
  });
});

describe('where the light hangs', () => {
  it('floor lamps and posts: a little under the top', () => {
    expect(lampLightHeight('floor', 1.6)).toBeCloseTo(1.3);
    expect(lampLightHeight('post', 3.28)).toBeCloseTo(2.98);
  });
  it('table lamps: just under the top, above the surface', () => {
    expect(lampLightHeight('table', 0.45)).toBeCloseTo(0.35);
  });
  it('wall lamps: at the mount', () => {
    expect(lampLightHeight('wall', 0.16)).toBe(0);
  });
});

describe('where the glow sits on the shade', () => {
  const box = (x0: number, y0: number, x1: number, y1: number) => ({
    min: { x: x0, y: y0, z: -0.1 },
    max: { x: x1, y: y1, z: 0.1 },
  });
  it('without bounds the catalog height decides, and the arc lamp is out at its dome', () => {
    expect(lampSpot('floor', 1.6, 'x', null)).toMatchObject({ x: 0, light: 1.3 });
    expect(lampSpot('floor', 2, 'arcLamp', null).x).toBeCloseTo(0.45);
  });
  it('a small bulb (the arc lamp, a post lantern) is lit from just under itself', () => {
    const s = lampSpot('floor', 2, 'arcLamp', box(0.4, 1.51, 0.5, 1.61));
    expect(s.x).toBeCloseTo(0.45);
    expect(s.halo).toBeCloseTo(1.56);
    expect(s.light).toBeLessThan(1.51);
    const post = lampSpot('post', 3.28, 'lampPost', box(0.11, 2.84, 0.31, 3.1));
    expect(post.light).toBeLessThan(2.84);
    expect(post.halo).toBeGreaterThan(2.84);
  });
  it('a tall shade is lit in its upper part, inside its bounds', () => {
    const s = lampSpot('floor', 1.6, 'lampSquareFloor', box(-0.11, 0.26, 0.11, 1.6));
    expect(s.halo).toBeCloseTo(1.45);
    expect(s.light).toBeCloseTo(1.3);
  });
  it('a wall lamp is lit at its own middle', () => {
    expect(lampSpot('wall', 0.16, 'lampWall', box(-0.2, 0, 0.2, 0.16))).toMatchObject({
      light: 0.08,
      halo: 0.08,
    });
  });
});

describe('on and off', () => {
  it('no switch follows the night', () => {
    expect(lampIsOn(null, 0.1)).toBe(false);
    expect(lampIsOn(null, 0.9)).toBe(true);
    expect(lampIsOn(undefined, 0.9)).toBe(true);
  });
  it('the owner switch overrides the night', () => {
    expect(lampIsOn(true, 0)).toBe(true);
    expect(lampIsOn(false, 1)).toBe(false);
  });
  it('switches are kept per item', () => {
    resetLampSwitches();
    expect(lampSwitch('a')).toBeNull();
    setLampSwitch('a', true);
    setLampSwitch('b', false);
    expect(lampSwitch('a')).toBe(true);
    expect(lampSwitch('b')).toBe(false);
    expect(lampSwitch('c')).toBeNull();
    resetLampSwitches();
  });
});

describe('the lights that reach the rig', () => {
  const l = (uid: string, over: Partial<LampLight> = {}): LampLight => ({
    uid,
    x: 0,
    y: 1,
    z: 0,
    level: 0,
    on: true,
    outdoor: false,
    ...over,
  });
  it('off lamps are left out', () => {
    const out = lampLights([l('a'), l('b', { on: false }), l('c')]);
    expect(out.map((x) => x.uid)).toEqual(['a', 'c']);
  });
  it('indoors, only this floor and its neighbours; outside, only the posts', () => {
    const lamps = [
      l('f0'),
      l('f1', { level: 1 }),
      l('f3', { level: 3 }),
      l('p', { outdoor: true }),
    ];
    expect(lampLights(lamps, { level: 0 }).map((x) => x.uid)).toEqual(['f0', 'f1', 'p']);
    expect(lampLights(lamps, { level: 0, outside: true }).map((x) => x.uid)).toEqual(['p']);
  });
});
