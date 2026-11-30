import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { CSS_VARS } from './tokens';

// The Modules view's chart colours and its dark appearance (tokens.css `[data-scheme='dark']`)

const here = dirname(fileURLToPath(import.meta.url));
const css = readFileSync(join(here, 'tokens.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

/** The custom properties of the first `selector { ... }` block */
function block(selector: string): Map<string, string> {
  const at = css.indexOf(`${selector} {`);
  if (at < 0) throw new Error(`no ${selector} block`);
  const open = css.indexOf('{', at);
  const end = css.indexOf('}', open);
  const out = new Map<string, string>();
  for (const m of css.slice(open + 1, end).matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/g)) {
    out.set(m[1]!, m[2]!.replace(/\s+/g, ' ').trim().toLowerCase());
  }
  return out;
}

const light = new Map(Object.entries(CSS_VARS));
const dark = block("[data-scheme='dark']");
const inDark = (name: string): string => dark.get(name) ?? light.get(name)!;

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
function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

const SERIES = [
  '--ch-1',
  '--ch-2',
  '--ch-3',
  '--ch-4',
  '--ch-5',
  '--ch-ok',
  '--ch-warn',
  '--ch-fail',
];
const PLAIN = ['--ch-other', '--ch-cache', '--ch-stop'];
const SURFACES = ['--c-panel', '--c-raised', '--c-sunken'];
const STATES = ['working', 'thinking', 'waiting', 'error', 'done', 'idle'];

describe('the dark scope', () => {
  it('only re-declares tokens the light set has (no token born in the dark)', () => {
    expect(dark.size).toBeGreaterThan(20);
    for (const name of dark.keys()) expect(light.has(name), name).toBe(true);
  });

  it('re-declares every surface, every text colour and every chart colour', () => {
    for (const name of [
      '--c-app-bg',
      '--c-panel',
      '--c-raised',
      '--c-sunken',
      '--c-border',
      '--c-text',
      '--c-text-2',
      '--c-text-3',
      '--c-hairline',
      ...SERIES,
      ...PLAIN,
      '--ch-heat',
    ])
      expect(dark.has(name), name).toBe(true);
    for (const s of STATES) {
      expect(dark.has(`--st-${s}-tint`), `${s} tint`).toBe(true);
      expect(dark.has(`--st-${s}-deep`), `${s} deep`).toBe(true);
    }
  });
});

describe.each([
  ['light', (n: string) => light.get(n)!],
  ['dark', inDark],
] as const)('the %s scheme', (_scheme, token) => {
  it('reads body, secondary and tertiary text on every surface (4.5:1)', () => {
    for (const surface of [...SURFACES, '--c-app-bg']) {
      for (const text of ['--c-text', '--c-text-2', '--c-text-3'])
        expect(
          contrast(token(text), token(surface)),
          `${text} on ${surface}`,
        ).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('keeps secondary text ahead of tertiary text on the panel (the hierarchy survives the contrast fix)', () => {
    expect(contrast(token('--c-text-2'), token('--c-panel'))).toBeGreaterThan(
      contrast(token('--c-text-3'), token('--c-panel')),
    );
  });

  it('draws the edge of an input, a checkbox and a switch at 3:1 against every surface (WCAG non-text contrast)', () => {
    for (const surface of [...SURFACES, '--c-app-bg'])
      expect(
        contrast(token('--c-control-edge'), token(surface)),
        `control edge on ${surface}`,
      ).toBeGreaterThanOrEqual(3);
  });

  it('draws the keyboard focus ring at 3:1 against every surface (WCAG 2.2 non-text contrast)', () => {
    for (const surface of [...SURFACES, '--c-app-bg'])
      expect(
        contrast(token('--c-focus'), token(surface)),
        `focus on ${surface}`,
      ).toBeGreaterThanOrEqual(3);
  });

  it('reads each state’s deep colour on its tint (4.5:1)', () => {
    for (const s of STATES) {
      expect(contrast(token(`--st-${s}-deep`), token(`--st-${s}-tint`)), s).toBeGreaterThanOrEqual(
        4.5,
      );
    }
  });

  it('keeps every chart series apart from the panel and the raised surface (3:1)', () => {
    for (const name of [...SERIES, ...PLAIN, '--ch-heat']) {
      for (const surface of ['--c-panel', '--c-raised']) {
        expect(
          contrast(token(name), token(surface)),
          `${name} on ${surface}`,
        ).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it('gives every series a colour of its own', () => {
    const colours = SERIES.map((n) => token(n));
    expect(new Set(colours).size).toBe(colours.length);
  });
});
