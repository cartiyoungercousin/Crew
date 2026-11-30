import { describe, expect, it } from 'vitest';
import { WINDOW_WIDTH, WINDOW_Y0, WINDOW_Y1 } from '../wallTrim';
import {
  GlassSheen,
  SHEEN_SIZE,
  sheenGeometry,
  sheenIntensity,
  sheenPixels,
  sheenShift,
} from './glassSheen';

describe('the glass sheen', () => {
  it('is two soft slanted streaks, clear of the frame', () => {
    // somewhere on a streak it is bright, between and beside them it is clear
    let peak = 0;
    for (let u = 0; u <= 1; u += 0.02) peak = Math.max(peak, sheenIntensity(u, 0.5));
    expect(peak).toBeGreaterThan(0.5);
    expect(sheenIntensity(0.05, 0.1)).toBeLessThan(0.05);
    // the edges fade to nothing
    for (let t = 0; t <= 1; t += 0.1) {
      expect(sheenIntensity(0, t)).toBe(0);
      expect(sheenIntensity(1, t)).toBe(0);
      expect(sheenIntensity(t, 0)).toBe(0);
    }
    // slanted: the bright line moves left as it goes up
    const peakAt = (v: number): number => {
      let best = 0;
      let at = 0;
      for (let u = 0.2; u <= 0.75; u += 0.005) {
        const k = sheenIntensity(u, v);
        if (k > best) {
          best = k;
          at = u;
        }
      }
      return at;
    };
    expect(peakAt(0.7)).toBeLessThan(peakAt(0.3));
  });

  it('computes the same texels every time, white with the streaks in the alpha', () => {
    const a = sheenPixels(16);
    expect(a).toEqual(sheenPixels(16));
    expect(a.length).toBe(16 * 16 * 4);
    for (let i = 0; i < a.length; i += 4) expect(a[i]).toBe(255);
    expect(sheenPixels().length).toBe(SHEEN_SIZE * SHEEN_SIZE * 4);
  });

  it('puts one quad over each pane, the neighbours shifted apart', () => {
    expect(sheenGeometry([])).toBeNull();
    const g = sheenGeometry([2, 4.5, 7]);
    if (!g) throw new Error('no geometry');
    g.computeBoundingBox();
    const box = g.boundingBox;
    if (!box) throw new Error('no box');
    expect(box.min.y).toBeCloseTo(WINDOW_Y0, 5);
    expect(box.max.y).toBeCloseTo(WINDOW_Y1, 5);
    expect(box.min.z).toBeCloseTo(2 - WINDOW_WIDTH / 2, 5);
    expect(box.max.z).toBeCloseTo(7 + WINDOW_WIDTH / 2, 5);
    // just inside the wall's face, in front of the glass
    expect(box.max.x).toBeLessThan(0);
    expect(box.min.x).toBeGreaterThan(-0.03);
    expect(sheenShift(0)).not.toBe(sheenShift(1));
    expect(sheenShift(1)).not.toBe(sheenShift(2));
    g.dispose();
  });

  it('warms with the lamps and frees its geometry, material and texture', () => {
    const s = new GlassSheen([3, 6]);
    const mesh = s.mesh;
    if (!mesh) throw new Error('no mesh');
    const mat = mesh.material as import('three').MeshBasicMaterial;
    const day = mat.color.clone();
    s.setLamp(1);
    expect(mat.color.equals(day)).toBe(false);
    expect(mat.color.r).toBeGreaterThan(mat.color.b);
    const freed: string[] = [];
    mesh.geometry.addEventListener('dispose', () => freed.push('geometry'));
    mat.addEventListener('dispose', () => freed.push('material'));
    mat.map?.addEventListener('dispose', () => freed.push('map'));
    s.dispose();
    expect(freed.sort()).toEqual(['geometry', 'map', 'material']);
    expect(new GlassSheen([]).mesh).toBeNull();
  });
});
