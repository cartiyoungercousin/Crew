// ledger rows for the Beans UI tests (not shipped: only *.test.ts files import it).

import type { BreakdownLine, LedgerEntry, LedgerReason } from '@shared/home/economy';

let counter = 0;

export function row(
  reason: LedgerReason,
  breakdown: BreakdownLine[],
  extra: Partial<LedgerEntry> = {},
): LedgerEntry {
  counter += 1;
  const amount = breakdown.reduce((s, l) => s + l.amount, 0);
  return {
    id: `row-${counter}`,
    ts: Date.UTC(2026, 10, 18, 14, 0, 0) + counter * 1000,
    day: '2026-11-18',
    agentId: 'scout',
    currency: 'beans',
    amount,
    reason,
    sourceKey: `${reason}:scout:${counter}`,
    sourceIds: [`src-${counter}`],
    breakdown,
    ...extra,
  };
}

export const turn = (extra: Partial<LedgerEntry> = {}): LedgerEntry =>
  row(
    'turn_done',
    [
      { label: 'Done', amount: 10 },
      { label: '3 files', amount: 6 },
      { label: '2 commands', amount: 2 },
    ],
    extra,
  );
