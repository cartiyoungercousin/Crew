import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Manifest } from '@shared/assets/manifest';
import { PROC_IDS } from '../models';
import { STAGES } from '../theme';
import { CATALOG, validateVignette } from './catalog';
import { RARITIES } from './types';

const root = resolve(import.meta.dirname, '../../../../../..');
const manifest = JSON.parse(readFileSync(join(root, 'assets/manifest.json'), 'utf8')) as Manifest;
const inManifest = new Set(manifest.entries.filter((e) => e.status === 'ok').map((e) => e.id));

const modelIds = [
  ...new Set(
    CATALOG.flatMap((d) => d.actors.flatMap((a) => (Array.isArray(a.model) ? a.model : [a.model]))),
  ),
];
const isPending = (id: string) => !id.startsWith('proc:') && !inManifest.has(id);

describe('the vignette catalog', () => {
  it('has at least 30 vignettes with unique ids', () => {
    expect(CATALOG.length).toBeGreaterThanOrEqual(30);
    expect(new Set(CATALOG.map((d) => d.id)).size).toBe(CATALOG.length);
  });

  it('is valid, every one of them', () => {
    const seen = new Set<string>();
    const problems = CATALOG.flatMap((d) => {
      const found = validateVignette(d, seen);
      seen.add(d.id);
      return found;
    });
    expect(problems).toEqual([]);
  });

  it('uses every rarity and every stage', () => {
    for (const rarity of RARITIES)
      expect(
        CATALOG.some((d) => d.rarity === rarity),
        rarity,
      ).toBe(true);
    for (const stage of STAGES)
      expect(
        CATALOG.some((d) => d.stage === stage),
        stage,
      ).toBe(true);
    expect(CATALOG.filter((d) => d.rarity === 'rare').length).toBeGreaterThanOrEqual(3);
  });

  it('has something to play at every time of day and in every season', () => {
    const play = (preset: string, rarity: string) =>
      CATALOG.filter(
        (d) => d.rarity === rarity && (!d.presets || d.presets.includes(preset as 'day')),
      );
    for (const preset of ['morning', 'day', 'golden', 'night']) {
      expect(play(preset, 'common').length, `${preset} commons`).toBeGreaterThanOrEqual(3);
    }
    for (const season of ['spring', 'autumn', 'winter'] as const) {
      expect(
        CATALOG.some((d) => d.seasons?.includes(season)),
        season,
      ).toBe(true);
    }
  });

  it('keeps the night rare ones to the night and the animals to the day', () => {
    expect(CATALOG.find((d) => d.id === 'fireworks')!.presets).toEqual(['night']);
    expect(CATALOG.find((d) => d.id === 'ufo-cow')!.presets).toEqual(['night']);
    expect(CATALOG.find((d) => d.id === 'giraffe-stroll')!.presets).not.toContain('night');
  });

  it('never uses a state colour as an accent or a warning shape in a particle tint', () => {
    const states = ['#e5484d', '#f5a623', '#3fa7d6', '#3db87a', '#9b7ede'];
    const tints = CATALOG.flatMap((d) =>
      d.beats.flatMap((b) => ('spawn' in b ? (b.spawn.tints ?? []) : [])),
    );
    for (const tint of tints) expect(states).not.toContain(tint.toLowerCase());
  });
});

const MORE = [
  'kite-flyer',
  'dog-walker',
  'cyclist',
  'balloon-kid',
  'food-truck',
  'delivery-drone',
  'balloon-trio',
] as const;
const byId = (id: string) => CATALOG.find((d) => d.id === id)!;
const DAYTIME = ['morning', 'day', 'golden'];

describe('the more-background scenes', () => {
  it('has all seven, valid, with their notes', () => {
    for (const id of MORE) {
      const d = byId(id);
      expect(d, id).toBeDefined();
      expect(validateVignette(d), id).toEqual([]);
      expect(d.note ?? '', id).not.toBe('');
    }
  });

  it('puts them on the lanes that suit them, at the rarity that keeps the background calm', () => {
    expect(byId('kite-flyer')).toMatchObject({ stage: 'path', rarity: 'uncommon' });
    expect(byId('dog-walker')).toMatchObject({ stage: 'path', rarity: 'common' });
    expect(byId('cyclist')).toMatchObject({ stage: 'path', rarity: 'common' });
    expect(byId('balloon-kid')).toMatchObject({ stage: 'path', rarity: 'uncommon' });
    expect(byId('food-truck')).toMatchObject({ stage: 'road', rarity: 'uncommon' });
    expect(byId('delivery-drone')).toMatchObject({ stage: 'sky', rarity: 'uncommon' });
    // three balloons at once is the rare one
    expect(byId('balloon-trio')).toMatchObject({ stage: 'sky', rarity: 'rare' });
  });

  it('plays the ground scenes by day only (the drone and the food truck also by night, with their lights)', () => {
    for (const id of ['kite-flyer', 'dog-walker', 'cyclist', 'balloon-kid', 'balloon-trio'])
      expect(byId(id).presets, id).toEqual(DAYTIME);
    expect(byId('delivery-drone').presets).toContain('night');
    expect(byId('delivery-drone').actors[0]!.lights?.length).toBeGreaterThan(0);
    expect(byId('food-truck').presets).not.toContain('morning');
  });

  it('keeps the big ones big (one at a time) and the weather-shy ones dry', () => {
    expect(byId('food-truck').big).toBe(true);
    expect(byId('balloon-trio').big).toBe(true);
    for (const id of ['kite-flyer', 'cyclist', 'balloon-kid', 'balloon-trio'])
      expect(byId(id).dry, id).toBe(true);
    // the old rare crowd-pleasers took the same flags
    for (const id of [
      'circus-tent',
      'ferris-wheel',
      'whale-breach',
      'fire-engine-rush',
      'train-bridge',
      'ufo-cow',
    ])
      expect(byId(id).big, id).toBe(true);
    for (const id of ['fireworks', 'hot-air-balloon', 'lanterns'])
      expect(byId(id).dry, id).toBe(true);
  });

  it('uses the Blender actors that were waiting, and the new built-in models', () => {
    const models = (id: string) =>
      byId(id).actors.flatMap((a) => (Array.isArray(a.model) ? a.model : [a.model]));
    expect(models('dog-walker')).toEqual(['environment/vignettes/dog-walker/dog-walker']);
    expect(models('balloon-kid')).toEqual(['environment/vignettes/balloon-kid/balloon-kid']);
    expect(models('food-truck')).toContain('environment/vignettes/van-delivery/van-delivery');
    expect(models('kite-flyer')).toContain('proc:kite');
    expect(models('delivery-drone')).toContain('proc:drone');
    expect(models('cyclist').every((m) => m.startsWith('proc:cyclist'))).toBe(true);
    for (const id of MORE)
      for (const m of models(id)) expect(isPending(m), `${id}: ${m}`).toBe(false);
  });

  it('shares every position beat between the kite flyer and the kite, so the string stays on the hand', () => {
    const d = byId('kite-flyer');
    const moves = (actor: string) =>
      d.beats
        .filter((b) => 'actor' in b && b.actor === actor && ('set' in b || 'to' in b))
        .map((b) => JSON.stringify({ ...b, actor: '' }));
    expect(moves('kite')).toEqual(moves('flyer'));
    expect(moves('kite').length).toBeGreaterThan(2);
  });

  it('queues the food truck customers behind it in world units, and every one is served and leaves', () => {
    const d = byId('food-truck');
    const customers = d.actors.filter((a) => a.id.startsWith('q'));
    expect(customers).toHaveLength(3);
    const truckEnd = d.beats
      .filter((b) => 'actor' in b && b.actor === 'truck' && 'to' in b)
      .at(-1)!;
    for (const a of customers) {
      const beats = d.beats.filter((b) => 'actor' in b && b.actor === a.id);
      expect(
        beats.some((b) => 'to' in b && b.to.along !== undefined),
        a.id,
      ).toBe(true);
      expect(
        beats.some((b) => 'clip' in b && b.clip?.name === 'cheer'),
        a.id,
      ).toBe(true);
      // they are gone (shrunk away) before the truck pulls out
      const gone = beats.filter((b) => 'to' in b && b.to.s !== undefined).at(-1)!;
      expect(gone.at + 1, a.id).toBeLessThanOrEqual(truckEnd.at + 1);
    }
  });

  it('has the celebrations: fireworks by night and confetti by day, started by events only', () => {
    const fireworks = byId('fireworks-celebration');
    const confetti = byId('confetti-sky');
    expect(fireworks).toMatchObject({ event: 'celebrate', stage: 'sky', presets: ['night'] });
    expect(confetti).toMatchObject({ event: 'celebrate', stage: 'sky' });
    expect(confetti.presets).toEqual(DAYTIME);
    expect(validateVignette(fireworks)).toEqual([]);
    expect(validateVignette(confetti)).toEqual([]);
    // together they cover every time of day, so a celebration always has something to play
    for (const p of ['morning', 'day', 'golden', 'night'])
      expect(
        CATALOG.some((d) => d.event === 'celebrate' && d.presets?.includes(p as 'day')),
        p,
      ).toBe(true);
    // only those two are events
    expect(
      CATALOG.filter((d) => d.event)
        .map((d) => d.id)
        .sort(),
    ).toEqual(['confetti-sky', 'fireworks-celebration']);
    // a show is a handful of bursts, not a screen full of sparks
    const sparks = (d: typeof fireworks) =>
      d.beats.reduce((n, b) => n + ('spawn' in b ? b.spawn.n : 0), 0);
    expect(sparks(fireworks)).toBeLessThan(900);
  });

  it('rejects a celebration that is not in the sky or is a dry scene', () => {
    const bad = validateVignette({ ...byId('confetti-sky'), stage: 'road' });
    expect(bad.join()).toContain('plays in the sky');
    expect(validateVignette({ ...byId('confetti-sky'), dry: true }).join()).toContain('dry');
  });
});

describe('the vignette models', () => {
  it('has the Kenney cars in the manifest and on disk', () => {
    const cars = modelIds.filter((id) => id.startsWith('environment/vignettes/cars/'));
    expect(cars.length).toBeGreaterThanOrEqual(8);
    for (const id of cars) {
      expect(inManifest.has(id), id).toBe(true);
      const entry = manifest.entries.find((e) => e.id === id)!;
      expect(existsSync(join(root, 'assets', entry.path)), entry.path).toBe(true);
      expect(entry.license).toBe('CC0-1.0');
    }
    // the cars read Textures/colormap.png next to them
    expect(existsSync(join(root, 'assets/environment/vignettes/cars/Textures/colormap.png'))).toBe(
      true,
    );
    expect(inManifest.has('environment/vignettes/cars/Textures/colormap')).toBe(true);
  });

  it('knows every built-in primitive a vignette names', () => {
    for (const id of modelIds.filter((m) => m.startsWith('proc:')))
      expect(PROC_IDS, id).toContain(id);
  });

  it('names the Blender models by manifest id under environment/vignettes/<name>/<name>', () => {
    const blender = modelIds.filter((m) => /^environment\/vignettes\/[a-z-]+\/[a-z-]+$/.test(m));
    const own = blender.filter((m) => !m.includes('/cars/'));
    expect(own.length).toBeGreaterThanOrEqual(16);
    for (const id of own) expect(id).toMatch(/^environment\/vignettes\/([a-z-]+)\/\1$/);
  });

  it('no model is pending any more: every vignette has what it needs and can be scheduled', () => {
    expect(modelIds.filter(isPending)).toEqual([]);
    const now = CATALOG.filter((d) =>
      d.actors.every((a) =>
        (Array.isArray(a.model) ? a.model : [a.model]).some((m) => !isPending(m)),
      ),
    );
    expect(now.length).toBe(CATALOG.length);
    expect(CATALOG.length).toBeGreaterThanOrEqual(34);
    for (const d of CATALOG) expect(d.note ?? '', d.id).not.toContain('NEEDS ASSET');
  });
});
