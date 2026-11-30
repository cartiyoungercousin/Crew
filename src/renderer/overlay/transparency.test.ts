import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

// The desk-mode window is transparent

const here = __dirname;
const read = (p: string) => readFileSync(p, 'utf8');
const css = read(join(here, 'styles.css')).replace(/\/\*[\s\S]*?\*\//g, '');

function sources(dir: string): { name: string; code: string }[] {
  return readdirSync(dir).flatMap((n) => {
    const full = join(dir, n);
    if (statSync(full).isDirectory()) return sources(full);
    return /\.(ts|tsx)$/.test(n) && !n.endsWith('.test.ts')
      ? [{ name: relative(here, full).split(sep).join('/'), code: read(full) }]
      : [];
  });
}

describe('the overlay window stays transparent', () => {
  it('forces a transparent page, root and stage, whatever the shared theme sets or the import order is', () => {
    const rule = css.match(/html,\s*body,\s*#root,([^{]*)\{([^}]*)\}/);
    expect(rule, 'the transparency rule').not.toBeNull();
    expect(rule![1]).toMatch(/\.strip-canvas/);
    expect(rule![2]).toMatch(/background:\s*transparent\s*!important/);
  });

  it('the shared base sets a page colour on body, which is exactly why the rule above is not optional', () => {
    const base = read(join(here, '..', 'shared', 'theme', 'base.css'));
    expect(base).toMatch(/body\s*\{[^}]*background:\s*var\(--c-app-bg\)/);
  });

  it('no overlay rule paints a background on the page-level containers', () => {
    for (const m of css.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
      const selector = m[1]!.trim();
      if (
        !/^(html|body|#root|\.overlay-root|\.stage|\.strip-host|\.strip-canvas|\.dm-labels)(,|$)/.test(
          selector,
        )
      )
        continue;
      expect(m[2], selector).not.toMatch(/background(-color|-image)?:\s*(?!transparent)/);
    }
  });

  it('the WebGL canvas clears to alpha 0, keeps its pixels for dirty-rect drawing, and desk mode never asks for an opaque clear colour', () => {
    const stage = read(join(here, 'scene', 'BuddyStage.ts'));
    expect(stage).toMatch(/alpha:\s*true/);
    expect(stage).toMatch(/setClearColor\(0x000000,\s*0\)/);
    expect(stage).toMatch(/preserveDrawingBuffer:\s*true/);
    expect(stage).not.toMatch(/scene\.background\s*=|setClearColor\(0x[0-9a-f]{6},\s*1\)/i);
    // only the developer gallery (opened with ?gallery) may pass a clear colour
    for (const f of sources(here)) {
      if (f.name === 'gallery.ts' || f.name === 'scene/BuddyStage.ts') continue;
      expect(f.code, f.name).not.toMatch(/clearColor\s*:/);
    }
  });

  it('labels sit in a click-through layer, on a translucent chip at most', () => {
    expect(css).toMatch(/\.dm-labels\s*\{[^}]*pointer-events:\s*none/);
    // (the aesthetics pass gave a label a small smoked-glass chip so it reads over a white desktop
    expect(css).toMatch(/\.buddy-label\s*\{[^}]*background:\s*(none|color-mix\([^;]*transparent\))/);
    expect(css).toMatch(/\.buddy-label\s*\{[^}]*pointer-events:\s*none/);
  });

  it('mounts no backdrop, sky, room or office scene', () => {
    for (const f of sources(here)) {
      expect(f.code, f.name).not.toMatch(/Backdrop|SkyDome|createRoom|OfficeScene|RoomShell/);
    }
  });
});
