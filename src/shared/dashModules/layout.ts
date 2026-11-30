// How wide each panel is

import type { ModulePanelId } from './prefs';

export const GRID_COLUMNS = 12;

export const WIDE_SPAN: Readonly<Record<ModulePanelId, number>> = {
  overview: 12,
  fleet: 7,
  needs: 5,
  throughput: 7,
  tokens: 5,
  window: 4,
  waiting: 4,
  approvals: 4,
  duration: 4,
  quality: 4,
  cache: 4,
  tools: 4,
  parallel: 4,
  engines: 4,
  cost: 4,
  heatmap: 4,
  projects: 8,
  queue: 4,
  deliverables: 6,
  recent: 12,
};

export const MEDIUM_SPAN: Readonly<Record<ModulePanelId, number>> = {
  overview: 12,
  fleet: 12,
  needs: 6,
  throughput: 12,
  tokens: 6,
  window: 6,
  waiting: 6,
  approvals: 6,
  duration: 6,
  quality: 6,
  cache: 6,
  tools: 6,
  parallel: 6,
  engines: 6,
  cost: 6,
  heatmap: 6,
  projects: 12,
  queue: 6,
  deliverables: 6,
  recent: 12,
};

export type SpanTier = 'wide' | 'medium';

export function packSpans(
  ids: readonly ModulePanelId[],
  wide: readonly ModulePanelId[],
  tier: SpanTier,
): Map<ModulePanelId, number> {
  const table = tier === 'wide' ? WIDE_SPAN : MEDIUM_SPAN;
  const out = new Map<ModulePanelId, number>();
  let row: ModulePanelId[] = [];
  let used = 0;
  const close = () => {
    if (row.length === 0) return;
    let spare = GRID_COLUMNS - used;
    for (let i = 0; spare > 0; i = (i + 1) % row.length, spare--) {
      const id = row[i]!;
      out.set(id, out.get(id)! + 1);
    }
    row = [];
    used = 0;
  };
  for (const id of ids) {
    const span = wide.includes(id) ? GRID_COLUMNS : table[id];
    if (used + span > GRID_COLUMNS) close();
    row.push(id);
    out.set(id, span);
    used += span;
  }
  close();
  return out;
}
