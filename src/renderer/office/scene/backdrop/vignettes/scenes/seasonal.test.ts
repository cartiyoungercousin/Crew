import { describe, expect, it } from 'vitest';
import { CATALOG, validateVignette } from '../catalog';
import { footprintOf } from '../../zones';
import { SPRITES } from '../../sprites';
import { SEASONAL_SCENES } from './seasonal';

describe('the seasonal sky moments', () => {
  it('are in the catalog, valid, and with unique ids', () => {
    expect(SEASONAL_SCENES.length).toBeGreaterThanOrEqual(4);
    const ids = new Set(CATALOG.map((d) => d.id));
    expect(ids.size).toBe(CATALOG.length);
    for (const def of SEASONAL_SCENES) {
      expect(ids.has(def.id), def.id).toBe(true);
      expect(validateVignette(def), def.id).toEqual([]);
    }
  });

  it('only throw particles in the sky, and every particle sprite exists', () => {
    for (const def of SEASONAL_SCENES) {
      expect(def.stage, def.id).toBe('sky');
      expect(def.actors, def.id).toEqual([]);
      const spawns = def.beats.filter((b) => 'spawn' in b);
      expect(spawns.length, def.id).toBeGreaterThan(0);
      for (const b of spawns)
        if ('spawn' in b)
          expect(SPRITES[b.spawn.sprite], `${def.id} ${b.spawn.sprite}`).toBeDefined();
      // the last emitter has finished and its sprites have lived out their time before the scene
      // ends or soon after
      const end = Math.max(...spawns.map((b) => ('spawn' in b ? b.at + (b.spawn.dur ?? 0) : 0)));
      expect(end, def.id).toBeLessThanOrEqual(def.duration);
    }
  });

  it('declare their footprint: the sky lane, nothing on the ground', () => {
    for (const def of SEASONAL_SCENES) {
      const stages = footprintOf(def).map((box) => box.stage);
      expect(stages, def.id).toEqual(['sky']);
    }
  });

  it('keep to their season and their time of day', () => {
    const byId = new Map(SEASONAL_SCENES.map((d) => [d.id, d]));
    expect(byId.get('leaf-whirl')?.seasons).toEqual(['autumn']);
    expect(byId.get('frost-sparkle')?.seasons).toEqual(['winter']);
    expect(byId.get('morning-motes')?.presets).toEqual(['morning']);
    expect(byId.get('bubble-drift')?.seasons).toEqual(['spring', 'summer']);
    // a scene that needs a dry sky says so (it waits out a rain or snow day)
    for (const id of ['bubble-drift', 'leaf-whirl', 'morning-motes'])
      expect(byId.get(id)?.dry, id).toBe(true);
  });
});
