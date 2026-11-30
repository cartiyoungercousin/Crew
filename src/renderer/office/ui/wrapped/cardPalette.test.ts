import { describe, expect, it } from 'vitest';
import { CSS_VARS } from '../../../shared/theme/tokens';
import { PALETTES } from './cardPalette';
import { parsePrefs } from './wrappedState';

function luminance(hex: string): number {
  const n = Number.parseInt(hex.slice(1), 16);
  const channel = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return (
    0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255)
  );
}
const contrast = (a: string, b: string): number => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
};

describe('the card palettes', () => {
  it('the light card is champagne metal in the app’s own ink and accents: the same values as tokens.css', () => {
    const light = PALETTES.light;
    expect(light.ink).toBe(CSS_VARS['--c-text']);
    expect(light.ink2).toBe(CSS_VARS['--c-text-2']);
    expect(light.accent).toBe(CSS_VARS['--c-primary']);
    expect(light.output).toBe(CSS_VARS['--accent-butter']);
    expect(light.onAccent).toBe(CSS_VARS['--c-ink']);
  });

  it('the dark card keeps the app’s warm accents', () => {
    expect(PALETTES.dark.output).toBe(CSS_VARS['--accent-butter']);
    expect(PALETTES.dark.ink).toBe(CSS_VARS['--env-wall']);
    expect(PALETTES.dark.onAccent).toBe(CSS_VARS['--c-primary-text']);
  });

  it('text reads on both backgrounds: the hero and numbers at 7:1, the labels at 4.5:1', () => {
    for (const theme of ['light', 'dark'] as const) {
      const p = PALETTES[theme];
      for (const bg of [p.bgFrom, p.bgTo, p.pocketFloor]) {
        expect(contrast(p.ink, bg), `${theme} ink on ${bg}`).toBeGreaterThanOrEqual(7);
        expect(contrast(p.ink2, bg), `${theme} ink2 on ${bg}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('the initial on an agent colour reads (3:1: it is one large bold letter, like the tokens test)', () => {
    const accents = Object.entries(CSS_VARS)
      .filter(([k]) => k.startsWith('--accent-') && k !== '--accent-fallback')
      .map(([, v]) => v);
    expect(accents).toHaveLength(8);
    for (const theme of ['light', 'dark'] as const)
      for (const a of accents)
        expect(contrast(PALETTES[theme].onAccent, a), `${theme} on ${a}`).toBeGreaterThanOrEqual(3);
  });
});

describe('the remembered choices', () => {
  it('read what was saved and fall back for anything unexpected', () => {
    const base = {
      period: 'week',
      theme: 'dark',
      format: 'x',
      hideNames: false,
      card: null,
      seenCards: null,
    };
    expect(
      parsePrefs({
        period: 'month',
        theme: 'light',
        format: 'story',
        hideNames: true,
        card: 'espresso',
        seenCards: ['drip', 'nonsense', 'decaf'],
      }),
    ).toEqual({
      period: 'month',
      theme: 'light',
      format: 'story',
      hideNames: true,
      card: 'espresso',
      seenCards: ['decaf', 'drip'],
    });
    expect(parsePrefs({ ...base, card: 'platinum' }).card).toBeNull();
    expect(parsePrefs(null)).toEqual(base);
    expect(
      parsePrefs({ period: 'year', theme: 'blue', format: 'tiktok', hideNames: 'yes' }),
    ).toEqual(base);
    expect(parsePrefs('nonsense')).toEqual(base);
  });

  it('the two shapes saved before the share sizes map to their nearest new one', () => {
    expect(parsePrefs({ format: 'landscape' }).format).toBe('x');
    expect(parsePrefs({ format: 'portrait' }).format).toBe('post');
    expect(parsePrefs({ format: 'square' }).format).toBe('square');
  });
});
