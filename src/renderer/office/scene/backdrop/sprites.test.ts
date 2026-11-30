import { describe, expect, it } from 'vitest';
import { CLOUD_TERRACE } from './theme';
import {
  AMBIENT_RECTS,
  SPRITES,
  chooseScale,
  expandTiles,
  fillOf,
  packShelves,
  resolveFill,
  variantsOf,
} from './sprites';
import type { SpriteDef } from './vignettes/types';

describe('packing', () => {
  it('packs items in shelves without overlap', () => {
    const items = [
      { w: 100, h: 40 },
      { w: 60, h: 60 },
      { w: 200, h: 20 },
      { w: 30, h: 30 },
    ];
    const placed = packShelves(items, 256, 2)!;
    expect(placed).toHaveLength(4);
    items.forEach((a, i) => {
      const pa = placed[i]!;
      expect(pa.x + a.w).toBeLessThanOrEqual(256);
      expect(pa.y + a.h).toBeLessThanOrEqual(256);
      items.forEach((b, j) => {
        if (j <= i) return;
        const pb = placed[j]!;
        const overlap =
          pa.x < pb.x + b.w && pb.x < pa.x + a.w && pa.y < pb.y + b.h && pb.y < pa.y + a.h;
        expect(overlap, `${i} vs ${j}`).toBe(false);
      });
    });
  });

  it('says no when it does not fit', () => {
    expect(packShelves([{ w: 300, h: 10 }], 256, 2)).toBeNull();
    expect(
      packShelves(
        Array.from({ length: 40 }, () => ({ w: 100, h: 100 })),
        256,
        2,
      ),
    ).toBeNull();
  });

  it('fits the particle sprites in the 1024 atlas at a high scale', () => {
    const choice = chooseScale(expandTiles(SPRITES), 1024, 2);
    expect(choice).not.toBeNull();
    expect(choice!.scale).toBe(2);
  });
});

describe('the ambient atlas', () => {
  const rects = Object.entries(AMBIENT_RECTS);

  it('keeps every tile inside the 512 x 256 canvas', () => {
    for (const [name, r] of rects) {
      expect(r.x, name).toBeGreaterThanOrEqual(0);
      expect(r.y, name).toBeGreaterThanOrEqual(0);
      expect(r.x + r.w, name).toBeLessThanOrEqual(512);
      expect(r.y + r.h, name).toBeLessThanOrEqual(256);
    }
  });

  it('leaves 4 px between tiles so the mip levels do not bleed one into the next', () => {
    for (let i = 0; i < rects.length; i++) {
      for (let j = i + 1; j < rects.length; j++) {
        const [an, a] = rects[i]!;
        const [bn, b] = rects[j]!;
        const apart =
          a.x + a.w + 4 <= b.x ||
          b.x + b.w + 4 <= a.x ||
          a.y + a.h + 4 <= b.y ||
          b.y + b.h + 4 <= a.y;
        expect(apart, `${an} vs ${bn}`).toBe(true);
      }
    }
  });

  it('has every tile the daytime layer draws', () => {
    const cfg = CLOUD_TERRACE.dayAmbient!;
    const needed = new Set<string>(['bird-0', 'bird-1', ...cfg.clouds.tiles]);
    for (const season of Object.values(cfg.drift.seasons)) needed.add(season.tile);
    for (const name of needed) expect(AMBIENT_RECTS[name], name).toBeDefined();
    // and the night tiles are still where they were
    for (const name of ['star', 'mote', 'blob', 'window'])
      expect(AMBIENT_RECTS[name]).toBeDefined();
  });
});

describe('sprite tiles', () => {
  const sprites: Record<string, SpriteDef> = {
    car: { w: 10, h: 6, shapes: [], variants: { red: { $b: 'coral' }, blue: { $b: 'sky' } } },
    puff: { w: 4, h: 4, shapes: [], mask: true },
  };

  it('expands variants, the plain name being the first variant', () => {
    expect(expandTiles(sprites).map((t) => t.name)).toEqual(['car', 'car:red', 'car:blue', 'puff']);
    expect(expandTiles(sprites)[0]!.variant).toBe('red');
  });

  it('lists the variants of a sprite', () => {
    expect(variantsOf('does-not-exist')).toEqual([]);
  });

  it('resolves fills: names, variant keys, literals', () => {
    expect(resolveFill('ink', undefined)).toBe('#5A4636');
    expect(resolveFill('$b', { $b: 'coral' })).toBe('#F28B82');
    expect(resolveFill('#abcdef', undefined)).toBe('#abcdef');
    expect(resolveFill('#FFFFFF88', undefined)).toBe('#FFFFFF88');
    expect(resolveFill('nonsense', undefined)).toBe('#FF00FF');
  });

  it('finds the fill key of every kind of shape', () => {
    expect(fillOf(['r', 0, 0, 1, 1, 0, 'a'])).toBe('a');
    expect(fillOf(['c', 0, 0, 1, 'b'])).toBe('b');
    expect(fillOf(['e', 0, 0, 1, 1, 'c'])).toBe('c');
    expect(fillOf(['e', 0, 0, 1, 1, 'c', 30])).toBe('c');
    expect(fillOf(['p', [0, 0, 1, 1, 2, 0], 'd'])).toBe('d');
    expect(fillOf(['l', 0, 0, 1, 1, 1, 'e'])).toBe('e');
    expect(fillOf(['a', 0, 0, 1, 0, 90, 1, 'f'])).toBe('f');
    expect(fillOf(['o', 0, 0, 1, 1, 1, 'g'])).toBe('g');
  });

  it('every shipped particle sprite only uses known colours', () => {
    for (const [name, def] of Object.entries(SPRITES)) {
      for (const shape of def.shapes) {
        const fill = fillOf(shape);
        if (fill.startsWith('$') || fill.startsWith('#')) continue;
        expect(resolveFill(fill, undefined), `${name}: ${fill}`).not.toBe('#FF00FF');
      }
    }
  });
});
