// The review desk's diff as a view model

import type { DiffFile, DiffHunk, DiffLine } from '@shared/unifiedDiff';
import type { ReviewFileChange, ReviewFileStatus } from '@shared/review';

export const HUGE_FILE_LINES = 400;
export const OPEN_LINES_BUDGET = 2000;
/** An expanded file draws this many rows; the rest waits behind "Show all" */
export const ROW_CAP = 1000;

export type DiffRow = { type: 'hunk'; header: string } | { type: 'line'; line: DiffLine };

export interface DiffSection {
  path: string;
  status: ReviewFileStatus;
  binary: boolean;
  // Lines added / removed, null when git did not count them (binary).
  additions: number | null;
  deletions: number | null;
  hunks: DiffHunk[];
  rowCount: number;
  collapsedByDefault: boolean;
  missing: boolean;
}

export function countRows(hunks: readonly DiffHunk[]): number {
  let total = 0;
  for (const hunk of hunks) total += 1 + hunk.lines.length;
  return total;
}

export function buildDiffSections(
  files: readonly ReviewFileChange[],
  parsed: readonly DiffFile[],
): DiffSection[] {
  const byPath = new Map<string, DiffFile>();
  for (const file of parsed) byPath.set(file.path, file);
  const used = new Set<string>();
  const sections: DiffSection[] = [];
  let open = 0;

  const add = (section: Omit<DiffSection, 'collapsedByDefault'>): void => {
    const huge = section.rowCount > HUGE_FILE_LINES || open + section.rowCount > OPEN_LINES_BUDGET;
    if (!huge) open += section.rowCount;
    sections.push({ ...section, collapsedByDefault: huge });
  };

  for (const file of files) {
    const diff = byPath.get(file.path);
    if (diff) used.add(file.path);
    const hunks = diff?.hunks ?? [];
    const binary = file.binary || (diff?.binary ?? false);
    add({
      path: file.path,
      status: file.status,
      binary,
      additions: binary ? null : (file.additions ?? diff?.additions ?? null),
      deletions: binary ? null : (file.deletions ?? diff?.deletions ?? null),
      hunks,
      rowCount: countRows(hunks),
      missing: !binary && hunks.length === 0,
    });
  }
  for (const diff of parsed) {
    if (used.has(diff.path)) continue;
    add({
      path: diff.path,
      status: diff.status,
      binary: diff.binary,
      additions: diff.binary ? null : diff.additions,
      deletions: diff.binary ? null : diff.deletions,
      hunks: diff.hunks,
      rowCount: countRows(diff.hunks),
      missing: !diff.binary && diff.hunks.length === 0,
    });
  }
  return sections;
}

export function visibleRows(
  section: Pick<DiffSection, 'hunks' | 'rowCount'>,
  limit: number,
): { rows: DiffRow[]; hidden: number } {
  const rows: DiffRow[] = [];
  outer: for (const hunk of section.hunks) {
    if (rows.length >= limit) break;
    rows.push({ type: 'hunk', header: hunk.header });
    for (const line of hunk.lines) {
      if (rows.length >= limit) break outer;
      rows.push({ type: 'line', line });
    }
  }
  return { rows, hidden: Math.max(0, section.rowCount - rows.length) };
}

export function isOpen(
  section: Pick<DiffSection, 'collapsedByDefault'>,
  choice: boolean | undefined,
): boolean {
  return choice ?? !section.collapsedByDefault;
}

export function countsText(section: Pick<DiffSection, 'additions' | 'deletions'>): string {
  const parts: string[] = [];
  if (section.additions !== null) parts.push(`+${section.additions}`);
  if (section.deletions !== null) parts.push(`-${section.deletions}`);
  return parts.join(' ');
}

export function totalsText(files: readonly ReviewFileChange[]): string {
  let add = 0;
  let del = 0;
  for (const f of files) {
    add += f.additions ?? 0;
    del += f.deletions ?? 0;
  }
  const n = files.length;
  const head = `${n} ${n === 1 ? 'file' : 'files'}`;
  return add + del === 0 ? head : `${head}, +${add} -${del}`;
}

export function cutNote(truncated: boolean, omitted: readonly string[]): string | null {
  if (!truncated && omitted.length === 0) return null;
  if (omitted.length === 0) return 'This diff is large, so some of it is cut off.';
  const shown = omitted.slice(0, 3).join(', ');
  const rest = omitted.length > 3 ? ` and ${omitted.length - 3} more` : '';
  return `This diff is large. Not shown in full: ${shown}${rest}.`;
}

export const LIVE_NOTE = 'Compared with the folder as it is now.';
export const NO_DIFF_NOTE = 'No saved copy of this turn, so there is no diff.';
export const BINARY_NOTE = 'Binary file, not shown';
export const MISSING_NOTE = 'The change is too large to show here.';
