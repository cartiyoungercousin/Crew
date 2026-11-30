import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { PRO_LOOK } from '@shared/uiMode';

// The Professional palette (pro.tokens.css)

const here = dirname(fileURLToPath(import.meta.url));
const css = readFileSync(join(here, 'pro.tokens.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

// The custom properties declared in the first block whose selector list contains `selector`
// exactly.
function block(selector: string): Map<string, string> {
  const out = new Map<string, string>();
  const re = /([^{}]+)\{([^{}]*)\}/g;
  for (const m of css.matchAll(re)) {
    const selectors = m[1]!.split(',').map((s) => s.trim());
    if (!selectors.includes(selector)) continue;
    for (const d of m[2]!.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/g))
      out.set(d[1]!, d[2]!.trim().toLowerCase());
  }
  return out;
}

const dark = block(":root[data-mode='pro'][data-theme='dark']");
const light = block(":root[data-mode='pro'][data-theme='light']");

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

for (const [name, scheme] of [
  ['dark', dark],
  ['light', light],
] as const) {
  const v = (token: string): string => {
    const value = scheme.get(token);
    if (!value || !value.startsWith('#'))
      throw new Error(`${name}: ${token} is not a plain colour (${value})`);
    return value;
  };
  describe(`Professional ${name} scheme`, () => {
    it('reads body and secondary text on every surface (4.5:1)', () => {
      for (const surface of ['--c-app-bg', '--c-panel', '--c-raised', '--c-sunken']) {
        expect(contrast(v('--c-text'), v(surface)), `text on ${surface}`).toBeGreaterThanOrEqual(
          4.5,
        );
        expect(
          contrast(v('--c-text-2'), v(surface)),
          `text-2 on ${surface}`,
        ).toBeGreaterThanOrEqual(4.5);
      }
    });

    it('reads the faint text on the panel (4.5:1) and on the sunken field (4.5:1)', () => {
      expect(contrast(v('--c-text-3'), v('--c-panel'))).toBeGreaterThanOrEqual(4.5);
      expect(contrast(v('--c-text-3'), v('--c-sunken'))).toBeGreaterThanOrEqual(4.5);
    });

    it('draws the borders of controls at 3:1 against the panel (WCAG 1.4.11)', () => {
      expect(contrast(v('--c-line-strong'), v('--c-panel'))).toBeGreaterThanOrEqual(3);
      expect(contrast(v('--c-line-strong'), v('--c-sunken'))).toBeGreaterThanOrEqual(3);
    });

    it('the keyboard focus ring is obvious (3:1 on every surface)', () => {
      for (const surface of ['--c-app-bg', '--c-panel', '--c-raised', '--c-sunken'])
        expect(contrast(v('--c-focus'), v(surface)), surface).toBeGreaterThanOrEqual(3);
    });

    it('button labels read on their fills (4.5:1)', () => {
      const pairs: [string, string][] = [
        ['--c-primary-text', '--c-primary'],
        ['--c-primary-text', '--c-primary-hover'],
        ['--c-allow-text', '--c-allow'],
        ['--c-allow-text', '--c-allow-hover'],
        ['--c-danger-text', '--c-danger'],
        ['--c-danger-text', '--c-danger-hover'],
        ['--pro-signal-text', '--pro-signal'],
      ];
      for (const [text, fill] of pairs)
        expect(contrast(v(text), v(fill)), `${text} on ${fill}`).toBeGreaterThanOrEqual(4.5);
    });

    it('each state: its deep colour reads on its tint (4.5:1), its ink on its solid (4.5:1), its solid on the panel (3:1)', () => {
      for (const state of ['working', 'thinking', 'waiting', 'error', 'done', 'idle']) {
        expect(
          contrast(v(`--st-${state}-deep`), v(`--st-${state}-tint`)),
          `${state} deep on tint`,
        ).toBeGreaterThanOrEqual(4.5);
        expect(
          contrast(v(`--st-${state}-ink`), v(`--st-${state}`)),
          `${state} ink on solid`,
        ).toBeGreaterThanOrEqual(4.5);
        expect(
          contrast(v(`--st-${state}`), v('--c-panel')),
          `${state} on panel`,
        ).toBeGreaterThanOrEqual(3);
      }
    });

    it('declares the chart series, and no purple among the signal colours', () => {
      for (const token of [
        '--ch-1',
        '--ch-2',
        '--ch-3',
        '--ch-4',
        '--ch-5',
        '--ch-ok',
        '--ch-warn',
        '--ch-fail',
      ])
        expect(scheme.get(token), token).toMatch(/^#[0-9a-f]{6}$/);
      for (const token of [
        '--st-working',
        '--st-thinking',
        '--st-waiting',
        '--st-error',
        '--st-done',
        '--st-idle',
        '--pro-signal',
      ]) {
        const n = Number.parseInt(v(token).slice(1), 16);
        const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
        // purple and violet are blue and red both high with green low
        expect(b > g + 40 && r > g + 25, `${token} ${v(token)} is purple`).toBe(false);
      }
    });
  });
}

describe('the two schemes', () => {
  it('declare the same token names', () => {
    expect([...dark.keys()].sort()).toEqual([...light.keys()].sort());
  });

  it('use no gradient, glow or blur anywhere in the token file', () => {
    expect(css).not.toMatch(/gradient|blur\(|backdrop-filter|drop-shadow/);
  });

  it('the first frame colours main paints match the page (--c-app-bg and --c-panel)', () => {
    expect(PRO_LOOK.dark.app).toBe(dark.get('--c-app-bg'));
    expect(PRO_LOOK.dark.panel).toBe(dark.get('--c-panel'));
    expect(PRO_LOOK.light.app).toBe(light.get('--c-app-bg'));
    expect(PRO_LOOK.light.panel).toBe(light.get('--c-panel'));
  });
});

describe('type and shape', () => {
  const shared = block(":root[data-mode='pro']");

  it('sets the UI face to Bahnschrift and the code face to Cascadia Mono, with system fallbacks and no web fonts', () => {
    expect(shared.get('--font-ui')).toMatch(/^bahnschrift,/);
    expect(shared.get('--font-mono')).toMatch(/^'cascadia mono',/);
    for (const stack of [shared.get('--font-ui')!, shared.get('--font-mono')!]) {
      expect(stack).toMatch(/(sans-serif|monospace)$/);
      expect(stack).not.toMatch(/inter|geist|figtree|jetbrains/);
    }
  });

  it('has square corners (0 to 2px) and no soft shadow', () => {
    for (const token of [
      '--radius-sm',
      '--radius-md',
      '--radius-lg',
      '--radius-xl',
      '--radius-pill',
      '--radius-bubble',
    ])
      expect(Number.parseInt(shared.get(token)!, 10), token).toBeLessThanOrEqual(2);
    for (const token of ['--shadow-sm', '--shadow-md', '--shadow-lg', '--shadow-bubble']) {
      const value = shared.get(token)!;
      expect(value === 'none' || /^0 0 0 1px /.test(value), `${token}: ${value}`).toBe(true);
    }
  });

  it('uses tabular figures, and thin line glyphs', () => {
    expect(css).toMatch(/font-variant-numeric:\s*tabular-nums/);
    expect(Number.parseFloat(shared.get('--icon-stroke')!)).toBeLessThanOrEqual(1.5);
  });
});
