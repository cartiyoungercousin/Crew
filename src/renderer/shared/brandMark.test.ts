import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { drawCrewMark, MARK_COLORS } from './brandMark';

const root = resolve(__dirname, '..', '..', '..');
const svg = (name: string): string => readFileSync(join(root, 'build', name), 'utf8').toLowerCase();

function recorder() {
  const numbers: number[] = [];
  const fills: string[] = [];
  const rects: { w: number; h: number }[] = [];
  let gradients = 0;
  const base: Record<string, unknown> = {
    save: () => undefined,
    restore: () => undefined,
    beginPath: () => undefined,
    closePath: () => undefined,
    clip: () => undefined,
    fill: () => undefined,
    stroke: () => undefined,
    createLinearGradient: () => (gradients++, { addColorStop: () => undefined }),
    createRadialGradient: () => (gradients++, { addColorStop: () => undefined }),
  };
  for (const name of ['moveTo', 'lineTo', 'arcTo', 'arc', 'fillRect'])
    base[name] = (...args: unknown[]) => {
      for (const a of args) if (typeof a === 'number') numbers.push(a);
      if (name === 'fillRect') rects.push({ w: Number(args[2]), h: Number(args[3]) });
    };
  const ctx = new Proxy(base, {
    get: (t, k: string) => (k in t ? t[k] : undefined),
    set: (t, k: string, v) => {
      if ((k === 'fillStyle' || k === 'strokeStyle') && typeof v === 'string') fills.push(v);
      t[k] = v;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, numbers, fills, rects, gradients: () => gradients };
}

describe('the in-app Crew mark', () => {
  it('draws inside its square, with finite numbers, and scales with the size', () => {
    for (const s of [40, 64, 128]) {
      const { ctx, numbers } = recorder();
      drawCrewMark(ctx, 100, 50, s);
      expect(numbers.length).toBeGreaterThan(20);
      for (const n of numbers) expect(Number.isFinite(n)).toBe(true);
      // nothing is placed far outside the square that starts at (100, 50)
      expect(Math.max(...numbers)).toBeLessThanOrEqual(100 + s + s);
      expect(Math.min(...numbers)).toBeGreaterThanOrEqual(-Math.PI);
    }
  });

  it('uses the colours of the small icon: the same hex values are in build/icon-small.svg', () => {
    const small = svg('icon-small.svg');
    for (const [name, value] of Object.entries(MARK_COLORS)) {
      expect(small, `${name} ${value}`).toContain(value);
    }
  });

  it('is flat: only solid colours, no gradients, and it paints with the icon colours', () => {
    const { ctx, fills, gradients } = recorder();
    drawCrewMark(ctx, 0, 0, 64);
    expect(gradients()).toBe(0);
    for (const f of fills) expect(f).toMatch(/^#[0-9a-f]{6}$/);
    for (const c of [MARK_COLORS.ink, MARK_COLORS.cream, MARK_COLORS.terracotta, MARK_COLORS.steam])
      expect(fills).toContain(c);
  });

  it('is just the mug: no tile, no table, no shadow (nothing fills most of the square)', () => {
    const s = 64;
    const { ctx, rects } = recorder();
    drawCrewMark(ctx, 0, 0, s);
    expect(rects.length).toBeGreaterThan(0);
    for (const r of rects) expect(r.w * r.h).toBeLessThan(0.35 * s * s);
  });

  it('the icon art itself has no gradient, blur, filter or noise (hard-edged flat shapes only)', () => {
    for (const name of ['icon.svg', 'icon-small.svg']) {
      const art = svg(name);
      for (const banned of [
        'lineargradient',
        'radialgradient',
        'filter',
        'feturbulence',
        'blur',
        'opacity',
      ])
        expect(art, `${name} uses ${banned}`).not.toContain(banned);
    }
  });
});
