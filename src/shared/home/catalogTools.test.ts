import { describe, expect, it } from 'vitest';
import {
  hexToLinear,
  resolveDefMaterials,
  rotateFootprint,
  snapKenney,
  snapUp,
  type SnapTables,
} from './catalogTools';

const tables: SnapTables = {
  kenneyTokens: { wood: '#D9A877', carpet: '#8FA9C4', plant: '#8CC98A' },
  snapExtra: ['#5FA873', '#E3BE94'],
};

describe('rotateFootprint', () => {
  it('keeps the footprint for yaw 0 and swaps the sides for a quarter turn', () => {
    expect(rotateFootprint({ w: 1.8, d: 0.9 }, 0)).toEqual({ w: 1.8, d: 0.9 });
    expect(rotateFootprint({ w: 1.8, d: 0.9 }, Math.PI / 2)).toEqual({ w: 0.9, d: 1.8 });
    expect(rotateFootprint({ w: 1.8, d: 0.9 }, Math.PI)).toEqual({ w: 1.8, d: 0.9 });
  });
  it('turns the centre offset with the footprint', () => {
    const r = rotateFootprint({ w: 2, d: 1, dz: 0.5 }, Math.PI / 2);
    expect(r.w).toBeCloseTo(1);
    expect(r.d).toBeCloseTo(2);
    expect(r.dx).toBeCloseTo(0.5);
    expect(r.dz).toBeUndefined();
  });
});

describe('snapUp', () => {
  it('snaps to the 0.25 grid with a 6 cm tolerance', () => {
    expect(snapUp(0.9)).toBe(1);
    expect(snapUp(1.8)).toBe(1.75);
    expect(snapUp(1.81)).toBe(1.75);
    expect(snapUp(1.82)).toBe(2);
    expect(snapUp(0.05)).toBe(0.25);
  });
});

describe('snapKenney / resolveDefMaterials', () => {
  it('uses the named token, else the nearest palette colour', () => {
    expect(snapKenney('wood', hexToLinear('#FF0000'), tables)).toBe('#D9A877');
    // a pure dark green is nearest to the dark leaf token
    expect(snapKenney('mystery', hexToLinear('#2F7F55'), tables)).toBe('#5FA873');
  });
  it('overrides first, then pack map, then keeps custom names, then snaps', () => {
    const out = resolveDefMaterials({
      flat: {
        wood: '#E49B64',
        leafsGreen: '#29C9AB',
        felt: '#3E9A78',
        carpet: '#F06E5A',
        pillowX: '#112233',
      },
      custom: new Set(['felt']),
      overrides: { carpet: '#f6c9b8' },
      packMap: { leafsGreen: '#8CC98A' },
      tables,
    });
    expect(out.carpet).toBe('#F6C9B8');
    expect(out.leafsGreen).toBe('#8CC98A');
    expect(out.felt).toBe('#3E9A78');
    expect(out.wood).toBe('#D9A877');
    expect(typeof out.pillowX).toBe('string');
  });
});
