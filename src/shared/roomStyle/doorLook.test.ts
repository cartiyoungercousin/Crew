import { describe, expect, it } from 'vitest';
import { ROOM_THEMES } from './themes';
import {
  contrast,
  doorLook,
  fromHsl,
  luminance,
  mixHex,
  parseHex,
  toHex,
  toHsl,
  wallColourOf,
} from './doorLook';

const WALLS = ['x0', 'z0'] as const;

describe('colour maths', () => {
  it('round-trips hex and HSL', () => {
    expect(toHex(parseHex('#12ab9f'))).toBe('#12AB9F');
    expect(parseHex('nonsense')).toEqual([0, 0, 0]);
    for (const hex of ['#E3BE94', '#5E7A66', '#33405E', '#FFFFFF', '#000000']) {
      const [h, s, l] = toHsl(hex);
      const back = parseHex(fromHsl(h, s, l));
      const was = parseHex(hex);
      for (let i = 0; i < 3; i++)
        expect(Math.abs((back[i] as number) - (was[i] as number))).toBeLessThanOrEqual(1);
    }
  });

  it('measures contrast the WCAG way', () => {
    expect(contrast('#000000', '#FFFFFF')).toBeCloseTo(21, 0);
    expect(contrast('#777777', '#777777')).toBeCloseTo(1, 5);
    expect(luminance('#FFFFFF')).toBeCloseTo(1, 5);
    expect(luminance('#000000')).toBeCloseTo(0, 5);
    expect(mixHex('#000000', '#FFFFFF', 0.5)).toBe('#808080');
  });
});

describe('the door look of every room theme, on both walls', () => {
  for (const theme of ROOM_THEMES) {
    for (const wall of WALLS) {
      it(`${theme.id} / ${wall}: the leaf stands out from the wall, the sign reads, the handle shows`, () => {
        const look = doorLook(theme, wall);
        const wallColour = wallColourOf(theme, wall);
        expect(contrast(look.leaf, wallColour), 'leaf on wall').toBeGreaterThanOrEqual(1.8);
        expect(contrast(look.leaf, theme.trim), 'leaf in its casing').toBeGreaterThanOrEqual(1.5);
        expect(contrast(look.ink, look.plate), 'letters on the plate').toBeGreaterThanOrEqual(7);
        expect(contrast(look.plate, wallColour), 'plate on wall').toBeGreaterThanOrEqual(1.8);
        expect(contrast(look.handle, look.leaf), 'handle on leaf').toBeGreaterThanOrEqual(1.5);
        expect(contrast(look.inset, look.leaf), 'panels on leaf').toBeGreaterThan(1.05);
        expect(luminance(look.leafHover)).toBeGreaterThan(luminance(look.leaf));
        expect(look.plateEdge).toBe(theme.trim);
      });
    }
  }

  it('takes the frame from the theme and nothing else from its name (a new theme works with no entry here)', () => {
    const custom = {
      ...(ROOM_THEMES[0] as (typeof ROOM_THEMES)[number]),
      id: 'starter' as const,
      wallA: { color: '#2D5A3D', pattern: 'none' as const, accent: '#2D5A3D' },
      wallB: { color: '#F4F0E4', pattern: 'none' as const, accent: '#F4F0E4' },
      wainscot: '#8A5A2B',
      trim: '#EFE6CF',
    };
    for (const wall of WALLS) {
      const look = doorLook(custom, wall);
      expect(contrast(look.leaf, wallColourOf(custom, wall))).toBeGreaterThanOrEqual(1.8);
      expect(contrast(look.ink, look.plate)).toBeGreaterThanOrEqual(7);
    }
    // a dark wall gets a pale plate, a light wall a dark one
    expect(luminance(doorLook(custom, 'x0').plate)).toBeGreaterThan(0.5);
    expect(luminance(doorLook(custom, 'z0').plate)).toBeLessThan(0.1);
  });

  it('does not change for the same theme (the same look every time)', () => {
    for (const theme of ROOM_THEMES)
      for (const wall of WALLS) expect(doorLook(theme, wall)).toEqual(doorLook(theme, wall));
  });
});
