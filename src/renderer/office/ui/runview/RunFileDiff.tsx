import { memo, useEffect, useMemo, useState } from 'react';
import type { ReviewDiffResult } from '@shared/review';
import { parseUnifiedDiff, type DiffLine } from '@shared/unifiedDiff';
import {
  NO_DIFF_NOTE,
  buildDiffSections,
  countsText,
  visibleRows,
  type DiffRow,
  type DiffSection,
} from '../screens/diffModel';

const ROWS = 60;

type Loaded =
  | { kind: 'loading' }
  | { kind: 'ok'; result: Extract<ReviewDiffResult, { ok: true }> }
  | { kind: 'failed'; error: string };

// A review's diff is fetched once per review, however many of its files the user looks at
const cache = new Map<string, Promise<ReviewDiffResult>>();
function diffOf(reviewId: string): Promise<ReviewDiffResult> {
  let hit = cache.get(reviewId);
  if (!hit) {
    hit = window.crew.getReviewDiff(reviewId);
    cache.set(reviewId, hit);
    if (cache.size > 12) cache.delete(cache.keys().next().value as string);
    hit.catch(() => cache.delete(reviewId));
  }
  return hit;
}

const norm = (p: string): string => p.replace(/\\/g, '/').replace(/^\.\//, '');

// The review's section for a step's path (the step may name it absolutely, the review relative to
// the folder)
function pick(sections: readonly DiffSection[], path: string): DiffSection | undefined {
  const want = norm(path);
  return (
    sections.find((s) => norm(s.path) === want) ??
    sections.find((s) => want.endsWith(`/${norm(s.path)}`) || norm(s.path).endsWith(`/${want}`))
  );
}

const SIGN: Record<DiffLine['kind'], string> = { add: '+', del: '-', ctx: ' ', note: ' ' };

const Row = memo(function Row({ row }: { row: DiffRow }) {
  if (row.type === 'hunk') return <div className="rv-hunk">{row.header}</div>;
  const { line } = row;
  return (
    <div className="rv-row" data-kind={line.kind}>
      <span className="rv-no" aria-hidden="true">
        {line.oldNo ?? ''}
      </span>
      <span className="rv-no" aria-hidden="true">
        {line.newNo ?? ''}
      </span>
      <span className="rv-sign" aria-hidden="true">
        {SIGN[line.kind]}
      </span>
      <span className="rv-code">{line.kind === 'note' ? `\\ ${line.text}` : line.text}</span>
    </div>
  );
});

export function RunFileDiff({ reviewId, path }: { reviewId: string; path: string }) {
  const [loaded, setLoaded] = useState<Loaded>({ kind: 'loading' });
  const [all, setAll] = useState(false);

  useEffect(() => {
    let cancelled = false;
    diffOf(reviewId)
      .then((result) => {
        if (!cancelled)
          setLoaded(result.ok ? { kind: 'ok', result } : { kind: 'failed', error: result.error });
      })
      .catch(() => {
        if (!cancelled) setLoaded({ kind: 'failed', error: NO_DIFF_NOTE });
      });
    return () => {
      cancelled = true;
    };
  }, [reviewId]);

  const section = useMemo(
    () =>
      loaded.kind === 'ok'
        ? pick(buildDiffSections(loaded.result.files, parseUnifiedDiff(loaded.result.text)), path)
        : undefined,
    [loaded, path],
  );

  if (loaded.kind === 'loading') {
    return (
      <p className="rv-quiet" aria-live="polite">
        Loading the changes…
      </p>
    );
  }
  if (loaded.kind === 'failed') return <p className="rv-quiet">{NO_DIFF_NOTE}</p>;
  if (!section) return <p className="rv-quiet">This file is not part of the saved changes.</p>;
  if (section.binary) return <p className="rv-quiet">Binary file, not shown.</p>;
  if (section.missing) return <p className="rv-quiet">The change is too large to show here.</p>;

  const { rows, hidden } = visibleRows(section, all ? Number.MAX_SAFE_INTEGER : ROWS);
  return (
    <div className="run-diff" aria-label={`Changes in ${section.path}`}>
      <div className="run-diff-head">
        <span className="run-diff-path">{section.path}</span>
        <span className="rv-counts">{countsText(section)}</span>
      </div>
      {loaded.result.live && <p className="rv-quiet">Compared with the folder as it is now.</p>}
      <div className="rv-scroll">
        <div className="rv-lines" role="group">
          {rows.map((row, i) => (
            <Row key={i} row={row} />
          ))}
        </div>
      </div>
      {hidden > 0 && (
        <button type="button" className="ghost compact" onClick={() => setAll(true)}>
          Show {hidden.toLocaleString()} more lines
        </button>
      )}
    </div>
  );
}
