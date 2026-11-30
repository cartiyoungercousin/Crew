import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { AGENT_COLORS } from '@shared/agent';
import {
  ACCENT_LIST,
  CSS_VARS,
  DURATIONS,
  SEMANTIC_OF,
  SEMANTIC_STATES,
  SPACING,
  STATE_COLORS,
  semanticState,
} from './tokens';

const here = dirname(fileURLToPath(import.meta.url));
const cssText = readFileSync(join(here, 'tokens.css'), 'utf8');

const norm = (value: string) => value.replace(/\s+/g, ' ').trim().toLowerCase();

/** Custom property declarations inside the first block that follows `selector {` */
function declarations(source: string, selector: string): Map<string, string> {
  const at = source.indexOf(`${selector} {`);
  if (at < 0) throw new Error(`no ${selector} block in tokens.css`);
  let depth = 0;
  let end = at;
  for (let i = source.indexOf('{', at); i < source.length; i++) {
    if (source[i] === '{') depth++;
    if (source[i] === '}' && --depth === 0) {
      end = i;
      break;
    }
  }
  const body = source.slice(source.indexOf('{', at) + 1, end).replace(/\/\*[\s\S]*?\*\//g, '');
  const out = new Map<string, string>();
  for (const match of body.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/g)) {
    out.set(match[1]!, norm(match[2]!));
  }
  return out;
}

describe('tokens.css and tokens.ts agree', () => {
  const css = declarations(cssText, ':root');

  it('declare exactly the same custom properties', () => {
    const ts = new Set(Object.keys(CSS_VARS));
    const missingInTs = [...css.keys()].filter((k) => !ts.has(k));
    const missingInCss = [...ts].filter((k) => !css.has(k));
    expect(missingInTs, 'in tokens.css but not in tokens.ts').toEqual([]);
    expect(missingInCss, 'in tokens.ts but not in tokens.css').toEqual([]);
  });

  it('give every property the same value', () => {
    const different = Object.entries(CSS_VARS)
      .filter(([name, value]) => css.get(name) !== norm(value))
      .map(([name, value]) => `${name}: ts "${value}" vs css "${css.get(name)}"`);
    expect(different).toEqual([]);
  });

  it('keeps AGENT_COLORS (src/shared/agent.ts) equal to the eight accents', () => {
    expect([...AGENT_COLORS].map(norm)).toEqual(ACCENT_LIST.map(norm));
    expect(AGENT_COLORS).toHaveLength(8);
  });

  it('reduces motion the same way for the OS setting and the "on" setting', () => {
    const media = cssText.slice(cssText.indexOf('@media (prefers-reduced-motion: reduce)'));
    const system = declarations(media, ":root:not([data-reduced-motion='off'])");
    const forced = declarations(cssText, ":root[data-reduced-motion='on']");
    expect([...forced.keys()].length).toBeGreaterThan(5);
    expect(system).toEqual(forced);
    // every duration token collapses, none is left behind
    const durations = [...css.keys()].filter((k) => k.startsWith('--dur-'));
    for (const name of durations) expect(forced.get(name), name).toBe('1ms');
  });
});

describe('token values follow the art direction', () => {
  it('spacing is the 4/8 scale', () => {
    expect(SPACING).toEqual([4, 8, 12, 16, 24, 32, 48]);
  });

  it('durations ascend and match the CSS', () => {
    expect(DURATIONS).toEqual({
      press: 80,
      fast: 120,
      base: 180,
      slow: 250,
      character: 320,
      camera: 600,
    });
  });

  it('maps every visual state to one of six semantic states', () => {
    expect(SEMANTIC_STATES).toHaveLength(6);
    for (const state of Object.values(SEMANTIC_OF)) expect(SEMANTIC_STATES).toContain(state);
    expect(semanticState('editing')).toBe('working');
    expect(semanticState('needs_approval')).toBe('waiting');
    expect(semanticState('something-new')).toBe('idle');
  });
});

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

describe('contrast', () => {
  it('body and secondary text read on panels (4.5:1)', () => {
    for (const bg of [CSS_VARS['--c-panel']!, CSS_VARS['--c-raised']!, CSS_VARS['--c-sunken']!]) {
      expect(contrast(CSS_VARS['--c-text']!, bg)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(CSS_VARS['--c-text-2']!, bg)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('each state’s deep colour reads on its tint (4.5:1)', () => {
    for (const s of SEMANTIC_STATES) {
      expect(contrast(STATE_COLORS[s].deep, STATE_COLORS[s].tint), s).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('ink reads on every accent (3:1, large or bold text)', () => {
    for (const accent of ACCENT_LIST)
      expect(contrast(CSS_VARS['--c-ink']!, accent), accent).toBeGreaterThanOrEqual(3);
  });

  it('button labels read on their fills, resting and hovered (4.5:1)', () => {
    const v = CSS_VARS;
    const pairs: [string, string][] = [
      ['--c-primary-text', '--c-primary'],
      ['--c-primary-text', '--c-primary-hover'],
      ['--c-primary-text', '--c-allow'],
      ['--c-primary-text', '--c-allow-hover'],
      ['--c-danger-text', '--c-danger'],
      ['--c-danger-text', '--c-danger-hover'],
    ];
    for (const [text, fill] of pairs) {
      expect(contrast(v[text]!, v[fill]!), `${text} on ${fill}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('each badge glyph is visible on its badge (2.5:1)', () => {
    for (const s of SEMANTIC_STATES) {
      expect(contrast(STATE_COLORS[s].ink, STATE_COLORS[s].solid), s).toBeGreaterThanOrEqual(2.5);
    }
  });
});

function cssFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...cssFiles(path));
    else if (name.endsWith('.css')) out.push(path);
  }
  return out;
}

const rendererDir = join(here, '..', '..');
const stylesheets = cssFiles(rendererDir).filter((f) => !f.endsWith('tokens.css'));

describe('stylesheets use tokens, not one-off values', () => {
  it('finds the stylesheets', () => {
    expect(stylesheets.length).toBeGreaterThan(3);
  });

  for (const file of stylesheets) {
    const name = relative(rendererDir, file).replace(/\\/g, '/');
    const source = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

    it(`${name}: no colour literals`, () => {
      expect(source.match(/#[0-9a-fA-F]{3,8}\b|\b(?:rgb|rgba|hsl|hsla)\(/g) ?? []).toEqual([]);
    });
    it(`${name}: fonts come from tokens`, () => {
      const bad = [...source.matchAll(/font-family\s*:\s*([^;]+);/g)].filter(
        (m) => !m[1]!.trim().startsWith('var('),
      );
      expect(bad.map((m) => m[0])).toEqual([]);
      expect(source.match(/font-size\s*:\s*[\d.]+px/g) ?? []).toEqual([]);
    });
    it(`${name}: radii come from tokens`, () => {
      const bad = [...source.matchAll(/border-radius\s*:\s*([^;]+);/g)].filter((m) =>
        /\d+px/.test(m[1]!.replace(/var\([^)]*\)/g, '')),
      );
      expect(bad.map((m) => m[0])).toEqual([]);
    });
    it(`${name}: durations come from tokens`, () => {
      const bad = [...source.matchAll(/(?:transition|animation)[a-z-]*\s*:\s*([^;]+);/g)].filter(
        (m) =>
          /(?<![\w-])[\d.]+m?s\b/.test(
            m[1]!.replace(/var\([^)]*\)/g, '').replace(/calc\([^;]*?\)/g, ''),
          ),
      );
      expect(bad.map((m) => m[0])).toEqual([]);
    });
  }
});

describe('typography', () => {
  const ALLOWED_WEIGHTS = [400, 500, 600, 650, 700];

  it('sets the UI font to Figtree and the code font to JetBrains Mono', () => {
    expect(CSS_VARS['--font-ui']!.startsWith("'Figtree Variable'")).toBe(true);
    expect(CSS_VARS['--font-mono']!.startsWith("'JetBrains Mono Variable'")).toBe(true);
  });

  it('gives every type token one of the five weights', () => {
    const types = Object.entries(CSS_VARS).filter(([name]) => name.startsWith('--type-'));
    expect(types.length).toBeGreaterThanOrEqual(10);
    for (const [name, value] of types) {
      expect(ALLOWED_WEIGHTS, name).toContain(Number(value.split(' ')[0]));
    }
  });

  it('keeps stylesheets to those weights and to sentence case (no caps labels)', () => {
    for (const file of stylesheets) {
      const name = relative(rendererDir, file).replace(/\\/g, '/');
      const source = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
      for (const m of source.matchAll(/font-weight\s*:\s*(\d+)/g)) {
        expect(ALLOWED_WEIGHTS, `${name}: font-weight ${m[1]}`).toContain(Number(m[1]));
      }
      for (const m of source.matchAll(/font\s*:\s*(\d{3})\s/g)) {
        expect(ALLOWED_WEIGHTS, `${name}: font ${m[1]}`).toContain(Number(m[1]));
      }
      expect(source.match(/text-transform\s*:\s*uppercase/g) ?? [], name).toEqual([]);
    }
  });
});
