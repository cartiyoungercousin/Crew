// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { ALL_THEMES } from '@shared/roomStyle/themes';
import { paintFloor } from './floorSurfaces';
import { fingerprint, meanRgb, seamRatio, type Pixels } from './pixels';
import { surfacesFor, WALL_H } from './surfaceStyles';
import { PANEL_HEIGHT, paintPanelling, paintWall } from './wallSurfaces';

const MAX_PIXELS = 600_000;

const floors = ALL_THEMES.map((t) => [t.id, surfacesFor(t)] as const).filter(
  ([, s]) => s.floor !== 'kit' && s.floor !== 'boards',
);

function sane(p: Pixels): void {
  expect(p.w).toBeGreaterThan(0);
  expect(p.h).toBeGreaterThan(0);
  expect(p.w * p.h).toBeLessThanOrEqual(MAX_PIXELS);
  expect(p.data.length).toBe(p.w * p.h * 4);
  // opaque, and neither black nor white nor a single flat colour
  let min = 255;
  let max = 0;
  for (let i = 0; i < p.data.length; i += 4) {
    expect(p.data[i + 3]).toBe(255);
    const l = p.data[i]! + p.data[i + 1]! + p.data[i + 2]!;
    if (l < min) min = l;
    if (l > max) max = l;
  }
  const mean = meanRgb(p);
  const mid = (mean[0] + mean[1] + mean[2]) / 3;
  expect(mid).toBeGreaterThan(25);
  expect(mid).toBeLessThan(245);
  expect(max - min).toBeGreaterThan(18);
}

describe('floor textures', () => {
  for (const [id, s] of floors) {
    if (s.floor === 'kit' || s.floor === 'boards') continue;
    const spec = s.floor;
    it(`${id}: the same bytes every time, a believable tone, and no seam where it repeats`, () => {
      const a = paintFloor(spec, id);
      const b = paintFloor(spec, id);
      expect(fingerprint(a)).toBe(fingerprint(b));
      sane(a);
      expect(a.w).toBe(a.h);
      // the tile repeats both ways: the wrap must not be rougher than the inside of the tile
      expect(seamRatio(a, 'x')).toBeLessThan(1.5);
      expect(seamRatio(a, 'y')).toBeLessThan(1.5);
    });
  }

  it('every floor of a theme that draws its own is different from the others', () => {
    const prints = floors.map(([id, s]) =>
      s.floor === 'kit' || s.floor === 'boards' ? '' : fingerprint(paintFloor(s.floor, id)),
    );
    expect(new Set(prints).size).toBe(prints.length);
  });

  it('a different seed draws a different floor', () => {
    const s = surfacesFor(ALL_THEMES.find((t) => t.id === 'studio')!);
    if (s.floor === 'kit' || s.floor === 'boards') throw new Error('studio draws its own floor');
    expect(fingerprint(paintFloor(s.floor, 'a'))).not.toBe(fingerprint(paintFloor(s.floor, 'b')));
  });
});

describe('wall textures', () => {
  for (const theme of ALL_THEMES) {
    const s = surfacesFor(theme);
    for (const which of ['wallA', 'wallB'] as const) {
      const spec = s[which];
      if (spec === 'canvas') continue;
      it(`${theme.id} ${which} (${spec.kind}): deterministic, sized in metres, and it repeats along the wall without a seam`, () => {
        const a = paintWall(spec, which);
        const b = paintWall(spec, which);
        expect(fingerprint(a.pixels)).toBe(fingerprint(b.pixels));
        sane(a.pixels);
        expect(a.tileW).toBeGreaterThan(0.3);
        expect(a.tileW).toBeLessThan(8);
        expect(a.tileH).toBeGreaterThan(0.3);
        expect(a.tileH).toBeLessThanOrEqual(WALL_H + 1e-6);
        // metres per pixel is about the same both ways (no stretched pattern)
        expect(a.pixels.w / a.tileW / (a.pixels.h / a.tileH)).toBeCloseTo(1, 1);
        // it is repeated along the wall
        expect(seamRatio(a.pixels, 'x')).toBeLessThan(1.5);
        if (a.tileH < WALL_H - 0.01) expect(seamRatio(a.pixels, 'y')).toBeLessThan(1.5);
      });
    }
  }

  it('a wall of books, slats and fluted panels spans the wall from floor to top', () => {
    for (const kind of ['books', 'slats', 'fluted'] as const) {
      const t = paintWall(
        { kind, color: '#5B3E2B', accent: '#8A6244', extra: '#C9A24B', height: WALL_H },
        'x',
      );
      expect(t.tileH).toBeCloseTo(WALL_H, 1);
    }
  });
});

describe('panelling textures', () => {
  for (const theme of ALL_THEMES) {
    const spec = surfacesFor(theme).panelling;
    if (!spec || spec === 'none') continue;
    it(`${theme.id} (${spec.kind}): the height of the panelling, deterministic`, () => {
      const a = paintPanelling(spec, theme.id);
      const b = paintPanelling(spec, theme.id);
      expect(fingerprint(a.pixels)).toBe(fingerprint(b.pixels));
      sane(a.pixels);
      expect(a.tileH).toBeCloseTo(PANEL_HEIGHT, 6);
      expect(seamRatio(a.pixels, 'x')).toBeLessThan(1.5);
    });
  }
});

describe('the surfaces of every theme', () => {
  it('names a surface for each theme, with colours the generators can read', () => {
    for (const theme of ALL_THEMES) {
      const s = surfacesFor(theme);
      for (const spec of [s.floor, s.wallA, s.wallB, s.panelling]) {
        if (!spec || typeof spec === 'string') continue;
        expect(spec.color).toMatch(/^#[0-9a-fA-F]{6}$/);
        expect(spec.accent).toMatch(/^#[0-9a-fA-F]{6}$/);
      }
    }
  });

  it('keeps the Starter room as plain plaster on the kit floor, so Level 1 stays the room it was', () => {
    const s = surfacesFor(ALL_THEMES.find((t) => t.id === 'starter')!);
    expect(s.floor).toBe('kit');
    expect(s.panelling).toBeNull();
    expect(typeof s.wallA === 'string' ? '' : s.wallA.kind).toBe('plaster');
  });

  it('leaves the Treehouse its own canvas walls and boards', () => {
    const s = surfacesFor(ALL_THEMES.find((t) => t.id === 'treehouse')!);
    expect(s.floor).toBe('boards');
    expect(s.wallA).toBe('canvas');
    expect(s.wallB).toBe('canvas');
  });
});
