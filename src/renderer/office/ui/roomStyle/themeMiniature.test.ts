import { describe, expect, it } from 'vitest';
import { ALL_THEMES } from '@shared/roomStyle/themes';
import { MINI_H, MINI_W, themeMiniature, type MiniShape } from './themeMiniature';

const points = (s: MiniShape): [number, number][] => {
  switch (s.t) {
    case 'poly':
      return s.points.split(' ').map((p) => p.split(',').map(Number) as [number, number]);
    case 'ellipse':
      return [[s.cx, s.cy]];
    case 'line':
      return [
        [s.x1, s.y1],
        [s.x2, s.y2],
      ];
    case 'dot':
      return [[s.cx, s.cy]];
  }
};

describe('the picture on a theme card', () => {
  it('draws something for every theme, and keeps all of it inside the box', () => {
    for (const theme of ALL_THEMES) {
      const shapes = themeMiniature(theme);
      expect(shapes.length, theme.id).toBeGreaterThan(12);
      for (const s of shapes)
        for (const [x, y] of points(s)) {
          expect(Number.isFinite(x) && Number.isFinite(y), `${theme.id} ${s.t}`).toBe(true);
          expect(x, `${theme.id} ${s.t} x`).toBeGreaterThanOrEqual(0);
          expect(x, `${theme.id} ${s.t} x`).toBeLessThanOrEqual(MINI_W);
          expect(y, `${theme.id} ${s.t} y`).toBeGreaterThanOrEqual(0);
          expect(y, `${theme.id} ${s.t} y`).toBeLessThanOrEqual(MINI_H);
        }
    }
  });

  it('uses the theme own colours, so the card and the room agree', () => {
    for (const theme of ALL_THEMES) {
      const fills = new Set(
        themeMiniature(theme).flatMap((s) => (s.t === 'line' ? [s.stroke] : [s.fill])),
      );
      for (const c of [
        theme.wallA.color,
        theme.wallB.color,
        theme.floor.color,
        theme.curtain,
        theme.rug.body,
      ])
        expect(fills.has(c), `${theme.id} ${c}`).toBe(true);
    }
  });

  it('makes no two themes look alike', () => {
    const seen = new Set<string>();
    for (const theme of ALL_THEMES) {
      const key = JSON.stringify(themeMiniature(theme));
      expect(seen.has(key), theme.id).toBe(false);
      seen.add(key);
    }
  });

  it('is deterministic', () => {
    const t = ALL_THEMES[3]!;
    expect(themeMiniature(t)).toEqual(themeMiniature(t));
  });
});
