import { memo, useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import type { ReviewDiffResult } from '@shared/review';
import { parseUnifiedDiff, type DiffLine } from '@shared/unifiedDiff';
import { Icon } from '../../../shared/theme/Icon';
import { errorMessage } from '../format';
import {
  BINARY_NOTE,
  LIVE_NOTE,
  MISSING_NOTE,
  NO_DIFF_NOTE,
  ROW_CAP,
  buildDiffSections,
  countsText,
  cutNote,
  isOpen,
  totalsText,
  visibleRows,
  type DiffRow,
  type DiffSection,
} from './diffModel';

type Loaded =
  | { kind: 'loading' }
  | { kind: 'ok'; result: Extract<ReviewDiffResult, { ok: true }> }
  | { kind: 'failed'; error: string };

interface Props {
  reviewId: string;
  files: readonly string[];
}

export function ReviewDiffView({ reviewId, files }: Props) {
  const [loaded, setLoaded] = useState<Loaded>({ kind: 'loading' });
  const [choice, setChoice] = useState<Record<string, boolean>>({});
  const [showAll, setShowAll] = useState<Record<string, boolean>>({});

  // The parent keys this view by review id, so a new review starts from a fresh "loading" state.
  useEffect(() => {
    let cancelled = false;
    window.crew
      .getReviewDiff(reviewId)
      .then((result) => {
        if (cancelled) return;
        setLoaded(result.ok ? { kind: 'ok', result } : { kind: 'failed', error: result.error });
      })
      .catch((error: unknown) => {
        if (!cancelled) setLoaded({ kind: 'failed', error: errorMessage(error) });
      });
    return () => {
      cancelled = true;
    };
  }, [reviewId]);

  const sections = useMemo(
    () =>
      loaded.kind === 'ok'
        ? buildDiffSections(loaded.result.files, parseUnifiedDiff(loaded.result.text))
        : [],
    [loaded],
  );

  if (loaded.kind === 'loading') {
    return (
      <p className="rv-quiet" aria-live="polite">
        Loading the changes…
      </p>
    );
  }

  if (loaded.kind === 'failed') {
    return (
      <section className="rv-diff-block" aria-label="Changed files">
        <p className="rv-quiet" aria-live="polite">
          {NO_DIFF_NOTE}
        </p>
        <ul className="rv-plain-files">
          {files.map((path) => (
            <li key={path} className="rv-plain-file">
              {path}
            </li>
          ))}
        </ul>
      </section>
    );
  }

  const { result } = loaded;
  const cut = cutNote(result.truncated, result.omitted);
  return (
    <section className="rv-diff-block" aria-label="Changed files">
      <div className="rv-diff-top">
        <span className="rv-totals">{totalsText(result.files)}</span>
      </div>
      {result.live && <p className="rv-quiet">{LIVE_NOTE}</p>}
      {cut && <p className="rv-quiet">{cut}</p>}
      <div className="rv-sections">
        {sections.map((section) => (
          <FileSection
            key={section.path}
            section={section}
            open={isOpen(section, choice[section.path])}
            showAll={showAll[section.path] === true}
            onToggle={() =>
              setChoice((c) => ({ ...c, [section.path]: !isOpen(section, c[section.path]) }))
            }
            onShowAll={() => setShowAll((s) => ({ ...s, [section.path]: true }))}
          />
        ))}
      </div>
    </section>
  );
}

function FileSection({
  section,
  open,
  showAll,
  onToggle,
  onShowAll,
}: {
  section: DiffSection;
  open: boolean;
  showAll: boolean;
  onToggle: () => void;
  onShowAll: () => void;
}) {
  const counts = countsText(section);
  const expandable = !section.binary && !section.missing;
  return (
    <div className="rv-file" data-open={open && expandable ? 'true' : undefined}>
      <button
        type="button"
        className="rv-file-head"
        aria-expanded={expandable ? open : undefined}
        disabled={!expandable}
        onClick={onToggle}
      >
        <Icon icon={open ? ChevronDown : ChevronRight} className="rv-chevron" />
        <span className="rv-path">{section.path}</span>
        {section.status !== 'modified' && <span className="rv-status">{section.status}</span>}
        {counts && <span className="rv-counts">{counts}</span>}
        {expandable && <span className="rv-toggle">{open ? 'Hide' : 'Show'}</span>}
      </button>
      {section.binary && <p className="rv-file-note">{BINARY_NOTE}</p>}
      {section.missing && <p className="rv-file-note">{MISSING_NOTE}</p>}
      {open && expandable && (
        <SectionRows section={section} showAll={showAll} onShowAll={onShowAll} />
      )}
    </div>
  );
}

function SectionRows({
  section,
  showAll,
  onShowAll,
}: {
  section: DiffSection;
  showAll: boolean;
  onShowAll: () => void;
}) {
  const { rows, hidden } = useMemo(
    () => visibleRows(section, showAll ? Number.MAX_SAFE_INTEGER : ROW_CAP),
    [section, showAll],
  );
  return (
    <>
      <div className="rv-scroll">
        <div className="rv-lines" role="group" aria-label={`Changes in ${section.path}`}>
          {rows.map((row, i) => (
            <Row key={i} row={row} />
          ))}
        </div>
      </div>
      {hidden > 0 && (
        <div className="rv-more">
          <button type="button" className="ghost compact" onClick={onShowAll}>
            Show all {section.rowCount.toLocaleString()} lines
          </button>
        </div>
      )}
    </>
  );
}

const SIGN: Record<DiffLine['kind'], string> = { add: '+', del: '-', ctx: ' ', note: ' ' };

const Row = memo(function Row({ row }: { row: DiffRow }) {
  if (row.type === 'hunk') {
    return <div className="rv-hunk">{row.header}</div>;
  }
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
