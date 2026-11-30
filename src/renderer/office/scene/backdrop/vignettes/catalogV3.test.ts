// The scenes of the "background animation" pass (scenes/*.ts)
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Manifest } from '@shared/assets/manifest';
import { PROC_IDS } from '../models';
import { SEASONS } from '../motion';
import { PRESETS, STAGES } from '../theme';
import { actorExtent } from '../zones';
import { actorDataOf } from './actorData';
import { CATALOG, validateVignette } from './catalog';
import { enrich } from './enrich';
import { CODE_SCENES } from './scenes';
import { VignetteScheduler, eligible } from './scheduler';
import type { VignetteDef } from './types';

const root = resolve(import.meta.dirname, '../../../../../..');
const manifest = JSON.parse(readFileSync(join(root, 'assets/manifest.json'), 'utf8')) as Manifest;
const inManifest = new Set(manifest.entries.filter((e) => e.status === 'ok').map((e) => e.id));

const BEFORE = 43;
const byId = (id: string) => CATALOG.find((d) => d.id === id)!;
const models = (d: VignetteDef) => d.actors.flatMap((a) => (Array.isArray(a.model) ? a.model : [a.model]));

describe('the catalog after the background animation pass', () => {
  it('is more than twice as big, and the new scenes are code (scenes/*.ts) with unique ids', () => {
    expect(CODE_SCENES.length).toBeGreaterThanOrEqual(50);
    expect(CATALOG.length).toBe(BEFORE + CODE_SCENES.length);
    expect(CATALOG.length).toBeGreaterThanOrEqual(2 * BEFORE);
    expect(new Set(CATALOG.map((d) => d.id)).size).toBe(CATALOG.length);
  });

  it('has every new scene valid, with a note', () => {
    const seen = new Set<string>();
    for (const d of CODE_SCENES) {
      const def = byId(d.id);
      expect(validateVignette(def, seen), d.id).toEqual([]);
      seen.add(d.id);
      expect(def.note ?? '', d.id).not.toBe('');
    }
  });

  it('spreads the new scenes over every zone, every time of day and every season', () => {
    for (const stage of STAGES)
      expect(CODE_SCENES.filter((d) => d.stage === stage).length, stage).toBeGreaterThanOrEqual(4);
    for (const preset of PRESETS) {
      const some = CODE_SCENES.filter((d) => !d.presets || d.presets.includes(preset));
      expect(some.length, preset).toBeGreaterThanOrEqual(15);
    }
    for (const season of SEASONS) {
      expect(CODE_SCENES.filter((d) => d.seasons?.includes(season)).length, season).toBeGreaterThanOrEqual(3);
    }
    // a treat now and then in each rarity
    for (const rarity of ['common', 'uncommon', 'rare'] as const)
      expect(CODE_SCENES.filter((d) => d.rarity === rarity).length, rarity).toBeGreaterThanOrEqual(5);
  });

  it('only uses models that exist: built-in primitives that are defined, Blender and Kenney models in the manifest', () => {
    for (const d of CODE_SCENES) {
      for (const m of models(d)) {
        if (m.startsWith('proc:')) expect(PROC_IDS, `${d.id}: ${m}`).toContain(m);
        else expect(inManifest.has(m), `${d.id}: ${m}`).toBe(true);
      }
      for (const a of d.actors) expect(actorExtent(a), `${d.id}/${a.id}`).not.toBeNull();
    }
  });

  it('names a variant that the model has, and clips it has', () => {
    for (const d of CODE_SCENES) {
      for (const a of d.actors) {
        const data = typeof a.model === 'string' ? actorDataOf(a.model) : null;
        if (a.variant && data) expect(data.variants.map((v) => v.id), `${d.id}/${a.id}`).toContain(a.variant);
      }
      for (const b of d.beats) {
        if (!('clip' in b) || !b.clip) continue;
        const a = d.actors.find((x) => x.id === b.actor)!;
        const data = typeof a.model === 'string' ? actorDataOf(a.model) : null;
        if (data) expect(Object.keys(data.clips), `${d.id}/${a.id}`).toContain(b.clip.name);
      }
    }
  });

  it('keeps the lights of a Blender model to the model (it glows by itself)', () => {
    for (const d of CODE_SCENES)
      for (const a of d.actors) {
        const data = typeof a.model === 'string' ? actorDataOf(a.model) : null;
        if (data && data.lit.length > 0) expect(a.lights ?? [], `${d.id}/${a.id}`).toEqual([]);
      }
  });
});

describe('gating: time of day, season, weather and quality', () => {
  const ctx = (over: Partial<Parameters<typeof eligible>[1]> = {}) => ({ preset: 'day' as const, season: 'summer' as const, ...over });

  it('plays the night scenes only at night and the day scenes only by day', () => {
    for (const id of ['bats', 'meteor-shower', 'lantern-walk', 'camp-night', 'moonlit-sail', 'lantern-boats', 'train-night', 'runway-lights-night', 'night-bus', 'blimp-night', 'balloon-glow']) {
      expect(byId(id).presets, id).toEqual(['night']);
      expect(eligible(byId(id), ctx({ preset: 'day', season: 'autumn' })), id).toBe(false);
    }
    for (const id of ['butterflies', 'city-bus', 'juggler-show', 'kayaks', 'swans', 'courier-bike'])
      expect(eligible(byId(id), ctx({ preset: 'night', season: 'summer' })), id).toBe(false);
  });

  it('plays the seasonal scenes only in their season', () => {
    const expected: Record<string, string[]> = {
      'geese-v': ['spring', 'autumn'],
      'blossom-gust': ['spring'],
      'leaf-gust': ['autumn'],
      'snow-gust': ['winter'],
      'leaf-pile-jump': ['autumn'],
      'snow-kids': ['winter'],
      'snow-plough': ['winter'],
      'train-snow': ['winter'],
      'lanterns-festival': ['autumn', 'winter'],
    };
    for (const [id, seasons] of Object.entries(expected)) {
      expect(byId(id).seasons, id).toEqual(seasons);
      for (const season of SEASONS) {
        const preset = byId(id).presets?.[0] ?? 'day';
        expect(eligible(byId(id), { preset, season }), `${id} in ${season}`).toBe(seasons.includes(season));
      }
    }
  });

  it('plays a wet scene only while its weather is on, and a dry one never then', () => {
    const wet = CODE_SCENES.filter((d) => d.wet);
    expect(wet.map((d) => d.id).sort()).toEqual(['puddle-kid', 'rain-commute', 'rain-ducks', 'umbrella-walkers']);
    for (const d of wet) {
      const preset = d.presets?.[0] ?? 'day';
      expect(eligible(d, { preset, season: 'summer' }), `${d.id} dry day`).toBe(false);
      expect(eligible(d, { preset, season: 'summer', weather: true, weatherKind: 'rain' }), `${d.id} rain`).toBe(true);
      expect(eligible(d, { preset, season: 'winter', weather: true, weatherKind: 'snow' }), `${d.id} snow`).toBe(d.wet === 'any');
    }
    for (const d of CODE_SCENES.filter((x) => x.dry)) {
      const preset = d.presets?.[0] ?? 'day';
      const season = d.seasons?.[0] ?? 'summer';
      expect(eligible(d, { preset, season, weather: true, weatherKind: 'rain' }), `${d.id} in rain`).toBe(false);
    }
  });

  it('starts nothing while the quality ladder has paused the background, and no wet scene on a dry day', () => {
    const s = new VignetteScheduler(CATALOG, 3);
    for (let t = 0; t < 1200; t += 1) {
      const started = s.tick(1, { allowed: false, preset: 'day', season: 'summer', day: 1 });
      expect(started).toEqual([]);
    }
    const dry = new VignetteScheduler(CATALOG, 4);
    const seen = new Set<string>();
    for (let t = 0; t < 3 * 3600; t += 1)
      for (const r of dry.tick(1, { allowed: true, preset: 'day', season: 'spring', day: 1, weather: false, weatherKind: null })) seen.add(r.def.id);
    for (const d of CATALOG.filter((x) => x.wet)) expect(seen.has(d.id), d.id).toBe(false);
    expect(seen.size).toBeGreaterThan(15);
  });

  it('plays the new scenes too (a few hours of every time of day and season)', () => {
    const seen = new Set<string>();
    for (const preset of PRESETS)
      for (const season of SEASONS) {
        const s = new VignetteScheduler(CATALOG, 11 + seen.size);
        for (let t = 0; t < 2 * 3600; t += 1)
          for (const r of s.tick(1, { allowed: true, preset, season, day: t, weather: false, weatherKind: null })) seen.add(r.def.id);
      }
    // everything that is not wet, a rare or an event has been seen at least once
    const missing = CODE_SCENES.filter((d) => !d.wet && d.rarity !== 'rare' && !d.event && !seen.has(d.id)).map((d) => d.id);
    expect(missing).toEqual([]);
  });
});

describe('small details every scene gets (enrich.ts)', () => {
  const car = (extra: Partial<VignetteDef> = {}): VignetteDef => ({
    id: 't',
    rarity: 'common',
    stage: 'road',
    duration: 20,
    actors: [{ id: 'c', model: 'environment/vignettes/cars/sedan' }],
    beats: [],
    ...extra,
  });

  it('gives a car a little exhaust, and a boat or a duck rings on the water', () => {
    const c = enrich(car());
    expect(c.beats.some((b) => 'spawn' in b && b.spawn.sprite === 'puff' && b.spawn.from.actor === 'c')).toBe(true);
    const w = enrich({ ...car(), stage: 'pond', actors: [{ id: 'd', model: 'proc:duck' }] });
    expect(w.beats.some((b) => 'spawn' in b && b.spawn.sprite === 'ripple' && b.spawn.from.actor === 'd')).toBe(true);
  });

  it('leaves a scene that already has smoke or rings alone, and never touches people or flyers', () => {
    const smoky = car({
      beats: [{ at: 0, spawn: { sprite: 'puff', n: 3, from: { actor: 'c' }, life: [1, 2] } }],
    });
    expect(enrich(smoky)).toBe(smoky);
    const walker = enrich(car({ stage: 'path', actors: [{ id: 'p', model: 'environment/vignettes/person/person' }] }));
    expect(walker.beats).toEqual([]);
    expect(enrich(car({ stage: 'sky', actors: [{ id: 'b', model: 'proc:bird' }] })).beats).toEqual([]);
  });

  it('is applied to the whole catalog, in the span of the scene, with a handful of puffs only', () => {
    const bus = byId('night-bus');
    // it had its own smoke: not doubled
    expect(bus.beats.filter((b) => 'spawn' in b && b.spawn.sprite === 'puff').length).toBe(1);
    const sedan = byId('convoy-trio');
    const puffs = sedan.beats.filter((b) => 'spawn' in b && b.spawn.sprite === 'puff');
    expect(puffs.length).toBe(3);
    for (const b of puffs) {
      if (!('spawn' in b)) continue;
      expect(b.spawn.n).toBeLessThan(20);
      expect(b.spawn.alpha ?? 1).toBeLessThanOrEqual(0.3);
      expect(b.at + (b.spawn.dur ?? 0)).toBeLessThanOrEqual(sedan.duration);
    }
  });
});
