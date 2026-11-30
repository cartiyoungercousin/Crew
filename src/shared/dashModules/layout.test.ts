import { describe, expect, it } from 'vitest';
import { GRID_COLUMNS, MEDIUM_SPAN, WIDE_SPAN, packSpans } from './layout';
import { MODULE_PANELS, type ModulePanelId } from './prefs';

const rowsOf = (ids: ModulePanelId[], spans: Map<ModulePanelId, number>): number[][] => {
  const rows: number[][] = [];
  let row: number[] = [];
  let used = 0;
  for (const id of ids) {
    const s = spans.get(id)!;
    if (used + s > GRID_COLUMNS) {
      rows.push(row);
      row = [];
      used = 0;
    }
    row.push(s);
    used += s;
  }
  if (row.length > 0) rows.push(row);
  return rows;
};

describe('packSpans', () => {
  it('has a span for every panel, never wider than the grid', () => {
    for (const id of MODULE_PANELS) {
      expect(WIDE_SPAN[id]).toBeGreaterThan(0);
      expect(WIDE_SPAN[id]).toBeLessThanOrEqual(GRID_COLUMNS);
      expect(MEDIUM_SPAN[id]).toBeLessThanOrEqual(GRID_COLUMNS);
    }
  });

  it('fills every row exactly, for any set of panels in any order, on both tiers', () => {
    const shuffled = [...MODULE_PANELS].reverse();
    for (const tier of ['wide', 'medium'] as const) {
      for (const ids of [
        [...MODULE_PANELS],
        shuffled,
        MODULE_PANELS.slice(2, 7),
        ['queue' as const],
        [],
      ]) {
        const spans = packSpans(ids, [], tier);
        expect(spans.size).toBe(ids.length);
        for (const row of rowsOf(ids, spans))
          expect(row.reduce((a, b) => a + b, 0)).toBe(GRID_COLUMNS);
      }
    }
  });

  it('lays the default page out as the design says', () => {
    const spans = packSpans([...MODULE_PANELS], [], 'wide');
    expect(rowsOf([...MODULE_PANELS], spans)).toEqual([
      [12],
      [7, 5],
      [7, 5],
      [4, 4, 4],
      [4, 4, 4],
      [4, 4, 4],
      [6, 6],
      [8, 4],
      [12],
      [12],
    ]);
  });

  it('shares a short row out between its panels: a lone panel takes the row, a pair splits it', () => {
    expect(packSpans(['duration'], [], 'wide').get('duration')).toBe(12);
    const pair = packSpans(['quality', 'heatmap'], [], 'wide');
    expect([pair.get('quality'), pair.get('heatmap')]).toEqual([6, 6]);
    // 7 + 4 leaves one column: the first panel takes it
    const odd = packSpans(['throughput', 'duration'], [], 'wide');
    expect([odd.get('throughput'), odd.get('duration')]).toEqual([8, 4]);
  });

  it('closes the hole a left-out panel would leave: with no tokens, the throughput row is throughput and duration', () => {
    const ids: ModulePanelId[] = ['throughput', 'duration', 'quality', 'heatmap'];
    const spans = packSpans(ids, [], 'wide');
    expect(rowsOf(ids, spans)).toEqual([
      [8, 4],
      [6, 6],
    ]);
  });

  it('gives a panel the owner made wide a row of its own', () => {
    const ids: ModulePanelId[] = ['fleet', 'needs', 'throughput'];
    const spans = packSpans(ids, ['needs'], 'wide');
    expect(rowsOf(ids, spans)).toEqual([[12], [12], [12]]);
  });

  it('pairs the rest on the medium page and gives the long panels the whole row', () => {
    const ids: ModulePanelId[] = [
      'overview',
      'fleet',
      'needs',
      'tokens',
      'duration',
      'quality',
      'heatmap',
    ];
    expect(rowsOf(ids, packSpans(ids, [], 'medium'))).toEqual([[12], [12], [6, 6], [6, 6], [12]]);
  });
});
