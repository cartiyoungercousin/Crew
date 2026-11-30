// Guard: the Professional bar fits a 1280-wide window

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const css = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'pro.css'), 'utf8');

/** The body of the first `@media (max-width: <px>px) { ... }` block */
function block(px: number): string {
  const start = css.indexOf(`@media (max-width: ${px}px)`);
  expect(start, `a @media (max-width: ${px}px) step in pro.css`).toBeGreaterThan(-1);
  let depth = 0;
  for (let i = css.indexOf('{', start); i < css.length; i++) {
    if (css[i] === '{') depth++;
    if (css[i] === '}' && --depth === 0) return css.slice(css.indexOf('{', start) + 1, i);
  }
  throw new Error('unbalanced media block');
}

describe('the Professional bar on a narrow window', () => {
  it('tightens its buttons and drops the shortcut hint before a 1280px window', () => {
    const step = block(1560);
    expect(step).toMatch(/\.pro-bar button\.pro-nav[\s\S]*padding-inline/);
    expect(step).toMatch(/\.pro-find kbd[\s\S]*display:\s*none/);
  });

  it('hides the lamp words by 1420px without taking their names away from screen readers', () => {
    const step = block(1420);
    expect(step).toMatch(/\.pro-lamp-label/);
    expect(step).not.toMatch(/display:\s*none/);
    expect(step).toMatch(/clip-path/);
  });

  it('has a last, tighter step for small windows', () => {
    expect(block(1240)).toMatch(/padding-inline:\s*var\(--sp-1\)/);
  });
});

describe('what the bar says and does', () => {
  const bar = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'ProBar.tsx'), 'utf8');

  it('"Open the agent that has waited longest" opens that one, not the first one in desk order', () => {
    expect(bar).toContain('Open the agent that has waited longest for you');
    expect(bar).toContain('nextNeeds(needing)');
    expect(bar).toContain('onOpenNeedsYou(longest)');
  });

  it('Escape in an open menu is used up there: the panel under it stays', () => {
    expect(bar).toMatch(/e\.preventDefault\(\);\s*close\(\);/);
    expect(bar).toContain("window.addEventListener('keydown', onKey, true)");
  });
});
