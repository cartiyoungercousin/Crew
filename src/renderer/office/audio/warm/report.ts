import { analyzeCue, round, type CueMetrics } from './analysis';
import { renderAll, KIT_SAMPLE_RATE } from './synth';
import type { CueKind } from './recipes';

export interface CueRow {
  event: string;
  kind: CueKind;
  variants: number;
  /** Mean over the variations */
  centroidHz: number;
  above4kPct: number;
  peakDb: number;
  rmsDb: number;
  lufs: number;
  attackMsMin: number;
  durationMsMax: number;
  durationMsMin: number;
  centroidHzMax: number;
  above4kPctMax: number;
  lufsSpread: number;
  peakLimited: boolean;
}

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;

export function measureKit(sr = KIT_SAMPLE_RATE): CueRow[] {
  const byEvent = new Map<string, { kind: CueKind; ms: CueMetrics[]; limited: boolean }>();
  for (const { event, recipe, cue } of renderAll(sr)) {
    const entry = byEvent.get(event) ?? { kind: recipe.kind, ms: [], limited: false };
    entry.ms.push(analyzeCue(cue.samples, sr));
    entry.limited ||= cue.peakLimited;
    byEvent.set(event, entry);
  }
  return [...byEvent.entries()].map(([event, { kind, ms, limited }]) => ({
    event,
    kind,
    variants: ms.length,
    centroidHz: mean(ms.map((m) => m.centroidHz)),
    above4kPct: mean(ms.map((m) => m.above4kPct)),
    peakDb: mean(ms.map((m) => m.peakDb)),
    rmsDb: mean(ms.map((m) => m.rmsDb)),
    lufs: mean(ms.map((m) => m.lufs)),
    attackMsMin: Math.min(...ms.map((m) => m.attackMs)),
    durationMsMax: Math.max(...ms.map((m) => m.durationMs)),
    durationMsMin: Math.min(...ms.map((m) => m.durationMs)),
    centroidHzMax: Math.max(...ms.map((m) => m.centroidHz)),
    above4kPctMax: Math.max(...ms.map((m) => m.above4kPct)),
    lufsSpread: Math.max(...ms.map((m) => m.lufs)) - Math.min(...ms.map((m) => m.lufs)),
    peakLimited: limited,
  }));
}

export function formatRows(rows: readonly CueRow[]): string {
  const head = [
    'cue',
    'kind',
    'n',
    'centroid Hz',
    '>4k %',
    'peak dBFS',
    'RMS dBFS',
    'LUFS',
    'attack ms',
    'dur ms',
  ];
  const body = rows.map((r) => [
    r.event,
    r.kind,
    String(r.variants),
    String(round(r.centroidHz, 0)),
    String(round(r.above4kPct, 2)),
    String(round(r.peakDb, 1)),
    String(round(r.rmsDb, 1)),
    String(round(r.lufs, 1)),
    String(round(r.attackMsMin, 1)),
    `${round(r.durationMsMin, 0)}-${round(r.durationMsMax, 0)}`,
  ]);
  const widths = head.map((h, i) => Math.max(h.length, ...body.map((b) => b[i]!.length)));
  const line = (cells: string[]) => cells.map((c, i) => c.padEnd(widths[i]!)).join('  ');
  return [line(head), line(widths.map((w) => '-'.repeat(w))), ...body.map(line)].join('\n');
}
