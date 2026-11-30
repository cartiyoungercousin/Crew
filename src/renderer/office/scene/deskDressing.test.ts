import { BoxGeometry } from 'three';
import { describe, expect, it } from 'vitest';
import {
  paintShadeGradient,
  CABLES,
  DESK_TOP_RECT,
  PEN_CUP,
  STICKY_PAD,
  buildCableGeometry,
  type DeskPoint,
} from './deskDressing';
import { SPOT } from './furniture';

const onDesk = (p: DeskPoint, margin = 0): boolean =>
  p.x >= DESK_TOP_RECT.x0 + margin &&
  p.x <= DESK_TOP_RECT.x1 - margin &&
  p.z >= DESK_TOP_RECT.z0 + margin &&
  p.z <= DESK_TOP_RECT.z1 - margin;

describe('desk dressing', () => {
  it('keeps every cable on the desk top', () => {
    for (const path of CABLES) for (const p of path) expect(onDesk(p, 0.02)).toBe(true);
  });

  it('starts each cable at the keyboard or the mouse', () => {
    const near = (a: DeskPoint, b: { x: number; z: number }): boolean =>
      Math.hypot(a.x - b.x, a.z - b.z) < 0.12;
    const starts = CABLES.map((c) => c[0]!);
    expect(starts.some((s) => near(s, SPOT.keyboard))).toBe(true);
    expect(starts.some((s) => near(s, SPOT.mouse))).toBe(true);
  });

  it('puts the pen cup and the sticky pad on the desk and clear of the papers and the hands', () => {
    for (const thing of [PEN_CUP, STICKY_PAD]) {
      expect(onDesk(thing, 0.05)).toBe(true);
      // the keyboard and mouse live at z <= 2.2 + 0.25; the papers (0.22 x 0.3) at SPOT.papers
      expect(thing.z).toBeGreaterThan(2.55);
    }
    expect(Math.abs(STICKY_PAD.x - SPOT.papers.x)).toBeGreaterThan(0.25);
  });

  it('shades a lamp shade with soft vertex colours, once, lighter on the camera side', () => {
    const g = new BoxGeometry(0.1, 0.1, 0.1);
    paintShadeGradient(g);
    const c = g.getAttribute('color');
    expect(c.count).toBe(g.getAttribute('position').count);
    for (let i = 0; i < c.array.length; i++) {
      expect(c.array[i]).toBeGreaterThan(0.6);
      expect(c.array[i]).toBeLessThanOrEqual(1);
    }
    const before = c.array;
    paintShadeGradient(g);
    expect(g.getAttribute('color').array).toBe(before);
    // the +x face (vertices 0..3) is lighter than the -x face (4..7)
    expect(c.array[0]!).toBeGreaterThan(c.array[4 * 3]!);
  });

  it('merges the cables into one geometry with positions and normals', () => {
    const g = buildCableGeometry(0.75);
    expect(g.getAttribute('position').count).toBeGreaterThan(CABLES.length * 18);
    expect(g.getAttribute('normal')).toBeDefined();
    g.dispose();
  });
});
