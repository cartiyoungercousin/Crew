// Small parts the metric panels share

import type { ReactNode } from 'react';

export interface RowItem {
  id: string;
  name: ReactNode;
  /** 0 to 1: how long the bar is (null = no bar, the row is a figure only) */
  share: number | null;
  value: string;
  note?: string;
  // Draw it quieter (nothing measured).
  dim?: boolean;
  // Bar colour: a chart token name ('1', 'ok', 'fail'...).
  fill?: string;
  title?: string;
}

/** A short ranked list. The first column is as wide as it needs, the bar fills the rest. */
export function Rows({
  rows,
  empty,
  label,
}: {
  rows: readonly RowItem[];
  empty: string;
  label: string;
}) {
  if (rows.length === 0) return <p className="mod-empty-small">{empty}</p>;
  return (
    <ol className="mod-rows" aria-label={label}>
      {rows.map((r) => (
        <li key={r.id} data-dim={r.dim ? 'true' : undefined} title={r.title}>
          <span className="mod-rows-name">{r.name}</span>
          <span className="mod-rows-bar" aria-hidden="true">
            {r.share !== null && (
              <span
                className={`f-${r.fill ?? '1'}`}
                style={{ width: `${Math.max(2, Math.min(100, r.share * 100))}%` }}
              />
            )}
          </span>
          <span className="mod-rows-value">{r.value}</span>
          {r.note !== undefined && <span className="mod-rows-note">{r.note}</span>}
        </li>
      ))}
    </ol>
  );
}

export function countedNote(counted: number, of: number, what: string): string {
  if (of === 0) return '';
  if (counted >= of) return '';
  if (counted === 0) return `No turn has recorded ${what} yet`;
  return `From ${counted} of ${of} turns`;
}
