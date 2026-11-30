import { describe, expect, it } from 'vitest';
import {
  CURSOR_AVOID_PX,
  HANGOUT_MARGIN,
  HANGOUT_SEPARATION,
  HEAT_BUCKET_PX,
  HEAT_WINDOW_MS,
  HeatMap,
  nearCursor,
  pickHangout,
} from './hangout';

const W = 1920;
const noHeat = (): number[] => new Array<number>(Math.ceil(W / HEAT_BUCKET_PX)).fill(0);

describe('pickHangout', () => {
  it('favours the corners and ends of the strip when nothing else matters', () => {
    const x = pickHangout(W, [], null, noHeat());
    expect(Math.min(x, W - x)).toBeLessThanOrEqual(HANGOUT_MARGIN + 12);
  });

  it('stays inside the margins', () => {
    for (const cursor of [null, 0, 400, 960, 1500, W]) {
      for (const occ of [[], [HANGOUT_MARGIN], [W - HANGOUT_MARGIN]]) {
        const x = pickHangout(W, occ, cursor, noHeat());
        expect(x).toBeGreaterThanOrEqual(HANGOUT_MARGIN);
        expect(x).toBeLessThanOrEqual(W - HANGOUT_MARGIN);
      }
    }
  });

  it('never lands within the avoid distance of the cursor, wherever the cursor is', () => {
    for (let cursor = 0; cursor <= W; cursor += 37) {
      const x = pickHangout(W, [], cursor, noHeat());
      expect(nearCursor(x, cursor), `cursor ${cursor} -> ${x}`).toBe(false);
    }
  });

  it('moves away from a cursor that sits on the preferred corner', () => {
    const free = pickHangout(W, [], null, noHeat());
    const x = pickHangout(W, [], free, noHeat());
    expect(Math.abs(x - free)).toBeGreaterThanOrEqual(CURSOR_AVOID_PX);
  });

  it('keeps its distance from the minis already hanging out, and uses both ends first', () => {
    const taken: number[] = [];
    for (let i = 0; i < 6; i++) {
      const x = pickHangout(W, taken, null, noHeat());
      for (const o of taken)
        expect(Math.abs(x - o), `pick ${i}`).toBeGreaterThanOrEqual(HANGOUT_SEPARATION);
      taken.push(x);
    }
    expect(Math.min(...taken)).toBeLessThanOrEqual(HANGOUT_MARGIN + 12);
    expect(Math.max(...taken)).toBeGreaterThanOrEqual(W - HANGOUT_MARGIN - 12);
  });

  it('avoids hot zones: a spot the owner has been working at loses to a cold one', () => {
    const heat = noHeat();
    // the whole left end is hot
    for (let i = 0; i < 20; i++) heat[i] = 1;
    const x = pickHangout(W, [], null, heat);
    expect(x).toBeGreaterThan(20 * HEAT_BUCKET_PX - 1);
    expect(W - x).toBeLessThanOrEqual(HANGOUT_MARGIN + 12);
  });

  it('with the cursor in the middle, still tucks into a corner', () => {
    const x = pickHangout(W, [], W / 2, noHeat());
    expect(Math.min(x, W - x)).toBeLessThanOrEqual(HANGOUT_MARGIN + 12);
  });

  it('returns a valid spot on a strip too narrow for everything', () => {
    const x = pickHangout(150, [60, 90], 75, [0, 0, 0, 0, 0, 0, 0]);
    expect(x).toBeGreaterThanOrEqual(HANGOUT_MARGIN);
    expect(x).toBeLessThanOrEqual(150 - HANGOUT_MARGIN);
  });

  it('uses the injected random only to break near ties (same inputs, same spot band)', () => {
    let a = 0.2;
    const random = () => (a = (a * 9301 + 49297) % 233280) / 233280;
    const x = pickHangout(W, [], null, noHeat(), { random });
    expect(Math.min(x, W - x)).toBeLessThanOrEqual(HANGOUT_MARGIN + 60);
  });
});

describe('nearCursor', () => {
  it('is false without a cursor and true inside the radius', () => {
    expect(nearCursor(100, null)).toBe(false);
    expect(nearCursor(100, 100 + CURSOR_AVOID_PX - 1)).toBe(true);
    expect(nearCursor(100, 100 + CURSOR_AVOID_PX + 1)).toBe(false);
  });
});

describe('HeatMap', () => {
  it('is hot where the pointer dwelt and cold elsewhere', () => {
    const map = new HeatMap(W);
    for (let t = 0; t < 3000; t += 100) map.add(500, t, 0.1);
    const heat = map.snapshot(3000);
    expect(heat[Math.floor(500 / HEAT_BUCKET_PX)]).toBeGreaterThan(0.5);
    expect(heat[Math.floor(1500 / HEAT_BUCKET_PX)]).toBe(0);
  });

  it('forgets after about 30 seconds', () => {
    const map = new HeatMap(W);
    for (let t = 0; t < 3000; t += 100) map.add(500, t, 0.1);
    const at = (ms: number) => map.snapshot(ms)[Math.floor(500 / HEAT_BUCKET_PX)]!;
    const fresh = at(3000);
    const half = at(3000 + HEAT_WINDOW_MS / 2);
    const gone = at(3000 + HEAT_WINDOW_MS + 1);
    expect(half).toBeLessThan(fresh);
    expect(half).toBeGreaterThan(0);
    expect(gone).toBe(0);
  });

  it('spreads a little into the neighbouring buckets and stays within 0..1', () => {
    const map = new HeatMap(W);
    for (let t = 0; t < 20000; t += 50) map.add(480, t, 0.05);
    const heat = map.snapshot(20000);
    const b = Math.floor(480 / HEAT_BUCKET_PX);
    expect(heat[b - 1]).toBeGreaterThan(0);
    for (const h of heat) {
      expect(h).toBeGreaterThanOrEqual(0);
      expect(h).toBeLessThanOrEqual(1);
    }
  });

  it('feeds pickHangout: the mini stays out of the stretch the owner just used', () => {
    const map = new HeatMap(W);
    for (let t = 0; t < 8000; t += 100) map.add(W - 60, t, 0.1); // the right corner is busy
    const heat = map.snapshot(8000);
    const x = pickHangout(W, [], null, heat);
    expect(x).toBeLessThan(W / 2);
  });
});
