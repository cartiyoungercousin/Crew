import { describe, expect, it } from 'vitest';
import {
  HEIGHT_RANGE,
  baseScaleOf,
  factorOf,
  fileLabel,
  foundLine,
  formatBytes,
  formatTriangles,
  kindOfDef,
  percent,
  scaleFor,
  summaryLine,
  wornBy,
} from './customCharacterText';
import { shrunkFormat, shrunkSize } from '../character/custom/shrinkTextures';

describe('the words of the Add character dialog', () => {
  it('writes sizes and counts the way a person would', () => {
    expect(formatBytes(820 * 1024)).toBe('820 KB');
    expect(formatBytes(1.4 * 1048576)).toBe('1.4 MB');
    expect(formatBytes(34 * 1048576)).toBe('34 MB');
    expect(formatTriangles(31_400)).toBe('31 k triangles');
    expect(formatTriangles(820)).toBe('820 triangles');
    expect(summaryLine('humanoid', 31_400, 1.4 * 1048576)).toBe('Person · 31 k triangles · 1.4 MB');
    expect(summaryLine('animal', 4000, 300_000)).toBe('Animal · 4 k triangles · 293 KB');
    expect(summaryLine('vrm', 60_000, 20 * 1048576)).toContain('VRM character');
  });

  it('says what was found without internal names', () => {
    expect(foundLine({ kind: 'vrm', method: 'vrm', unmapped: [], vrmVersion: '0' })).toBe(
      'Skeleton read from the VRM 0.x file.',
    );
    expect(
      foundLine({
        kind: 'humanoid',
        method: 'names',
        unmapped: ['hair', 'twist'],
        vrmVersion: null,
      }),
    ).toBe('Body found from bone names. 2 extra bones (hair, clothes, helpers) stay still.');
    expect(foundLine({ kind: 'animal', method: 'shape', unmapped: ['x'], vrmVersion: null })).toBe(
      'Head and four legs found from bone names and the shape of the skeleton. 1 extra bone (hair, clothes, helpers) stays still.',
    );
  });

  it('keeps the height slider inside its range, per kind of character', () => {
    const person = { rig: 'universal' as const, scale: 1.2 };
    const animal = { rig: 'quadruped' as const, scale: 0.5 };
    expect(baseScaleOf(person)).toBe(1);
    expect(baseScaleOf(animal)).toBe(0.5);
    expect(factorOf(person)).toBeCloseTo(1.2);
    expect(factorOf(animal)).toBe(1);
    expect(factorOf({ rig: 'vrm', scale: 3 })).toBe(HEIGHT_RANGE.max);
    expect(factorOf({ rig: 'vrm', scale: 0.31 })).toBe(HEIGHT_RANGE.min);
    expect(scaleFor(animal, 1.2)).toBe(0.6);
    expect(scaleFor(person, 0.6)).toBe(0.6);
    // the whole slider stays inside what a definition allows (0.3 to 3)
    for (const rig of ['vrm', 'universal', 'quadruped'] as const) {
      for (const f of [HEIGHT_RANGE.min, HEIGHT_RANGE.max]) {
        const s = scaleFor({ rig }, f);
        expect(s).toBeGreaterThanOrEqual(0.3);
        expect(s).toBeLessThanOrEqual(3);
      }
    }
    expect(percent(1.256)).toBe('126%');
  });

  it('names the kind from the rig, and who wears a character', () => {
    expect(kindOfDef({ rig: 'vrm' })).toBe('vrm');
    expect(kindOfDef({ rig: 'universal' })).toBe('humanoid');
    expect(kindOfDef({ rig: 'quadruped' })).toBe('animal');
    expect(wornBy([])).toBe('');
    expect(wornBy(['Atlas'])).toBe('Atlas');
    expect(wornBy(['Atlas', 'you'])).toBe('Atlas and you');
    expect(wornBy(['Atlas', 'Scout', 'Pixel', 'Mika'])).toBe('Atlas, Scout and 2 more');
    expect(fileLabel('C:\\Users\\me\\Downloads\\My Model.glb')).toBe('My Model.glb');
    expect(fileLabel(`/tmp/${'x'.repeat(80)}.glb`).length).toBe(46);
  });
});

describe('shrinking textures', () => {
  it('keeps the proportions and never enlarges', () => {
    expect(shrunkSize(4096, 4096, 2048)).toEqual({ width: 2048, height: 2048 });
    expect(shrunkSize(8192, 2048, 2048)).toEqual({ width: 2048, height: 512 });
    expect(shrunkSize(1000, 500, 2048)).toEqual({ width: 1000, height: 500 });
    expect(shrunkSize(4096, 3, 2048)).toEqual({ width: 2048, height: 2 });
  });

  it('keeps transparency, and turns photographs into JPEG', () => {
    expect(shrunkFormat({ mime: 'image/png', alpha: true })).toBe('image/png');
    expect(shrunkFormat({ mime: 'image/jpeg', alpha: false })).toBe('image/jpeg');
    expect(shrunkFormat({ mime: 'image/webp', alpha: true })).toBe('image/png');
    expect(shrunkFormat({ mime: 'image/webp', alpha: false })).toBe('image/jpeg');
  });
});
