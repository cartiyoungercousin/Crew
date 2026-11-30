import { describe, expect, it } from 'vitest';
import type { ReviewFileChange } from '@shared/review';
import { parseUnifiedDiff } from '@shared/unifiedDiff';
import {
  HUGE_FILE_LINES,
  OPEN_LINES_BUDGET,
  buildDiffSections,
  countsText,
  cutNote,
  isOpen,
  totalsText,
  visibleRows,
} from './diffModel';

// Realistic `git diff-tree -p` text
const SAMPLE = [
  'diff --git a/src/app.ts b/src/app.ts',
  'index 83db48f..bf2a3c1 100644',
  '--- a/src/app.ts',
  '+++ b/src/app.ts',
  '@@ -1,5 +1,6 @@ import x',
  ' import { a } from "a";',
  '-const old = 1;',
  '+const next = 2;',
  '+const extra = 3;',
  ' ',
  ' export default a;',
  ' // end',
  'diff --git a/docs/new.md b/docs/new.md',
  'new file mode 100644',
  'index 0000000..e69de29',
  '--- /dev/null',
  '+++ b/docs/new.md',
  '@@ -0,0 +1,2 @@',
  '+# New',
  '+text',
  '\\ No newline at end of file',
  'diff --git a/old.txt b/old.txt',
  'deleted file mode 100644',
  'index 5716ca5..0000000',
  '--- a/old.txt',
  '+++ /dev/null',
  '@@ -1 +0,0 @@',
  '-bye',
  'diff --git a/img.png b/img.png',
  'index 1111111..2222222 100644',
  'Binary files a/img.png and b/img.png differ',
  '',
].join('\n');

const FILES: ReviewFileChange[] = [
  { path: 'src/app.ts', status: 'modified', binary: false, additions: 2, deletions: 1 },
  { path: 'docs/new.md', status: 'added', binary: false, additions: 2, deletions: 0 },
  { path: 'old.txt', status: 'deleted', binary: false, additions: 0, deletions: 1 },
  { path: 'img.png', status: 'modified', binary: true, additions: null, deletions: null },
];

function bigDiff(path: string, lines: number): string {
  const body = Array.from({ length: lines }, (_, i) => `+line ${i}`);
  return [
    `diff --git a/${path} b/${path}`,
    'new file mode 100644',
    '--- /dev/null',
    `+++ b/${path}`,
    `@@ -0,0 +1,${lines} @@`,
    ...body,
    '',
  ].join('\n');
}

describe('buildDiffSections', () => {
  it('makes one section per listed file, in the list order', () => {
    const sections = buildDiffSections(FILES, parseUnifiedDiff(SAMPLE));
    expect(sections.map((s) => s.path)).toEqual(FILES.map((f) => f.path));
    const [app, added, deleted, binary] = sections;
    expect(app).toMatchObject({ status: 'modified', additions: 2, deletions: 1, binary: false });
    expect(app!.hunks).toHaveLength(1);
    expect(added!.status).toBe('added');
    expect(added!.hunks[0]!.lines.some((l) => l.kind === 'note')).toBe(true);
    expect(deleted!.status).toBe('deleted');
    expect(binary).toMatchObject({ binary: true, missing: false, rowCount: 0 });
    expect(countsText(app!)).toBe('+2 -1');
    expect(countsText(binary!)).toBe('');
    expect(sections.every((s) => !s.collapsedByDefault)).toBe(true);
  });

  it('keeps a listed file whose diff is missing and flags it', () => {
    const sections = buildDiffSections(FILES, []);
    expect(sections).toHaveLength(4);
    expect(sections[0]).toMatchObject({ missing: true, rowCount: 0 });
    expect(sections[3]).toMatchObject({ binary: true, missing: false });
  });

  it('appends files the text has but the list does not', () => {
    const sections = buildDiffSections(FILES.slice(0, 1), parseUnifiedDiff(SAMPLE));
    expect(sections.map((s) => s.path)).toEqual([
      'src/app.ts',
      'docs/new.md',
      'old.txt',
      'img.png',
    ]);
  });

  it('collapses a huge file by itself and caps what is open in total', () => {
    const huge = HUGE_FILE_LINES + 50;
    const text = bigDiff('big.txt', huge) + bigDiff('small.txt', 10);
    const files: ReviewFileChange[] = [
      { path: 'big.txt', status: 'added', binary: false, additions: huge, deletions: 0 },
      { path: 'small.txt', status: 'added', binary: false, additions: 10, deletions: 0 },
    ];
    const [big, small] = buildDiffSections(files, parseUnifiedDiff(text));
    expect(big!.collapsedByDefault).toBe(true);
    expect(small!.collapsedByDefault).toBe(false);
    expect(isOpen(big!, undefined)).toBe(false);
    expect(isOpen(big!, true)).toBe(true);
    expect(isOpen(small!, false)).toBe(false);

    // many medium files: the open budget closes the later ones
    const perFile = 300;
    const n = Math.ceil(OPEN_LINES_BUDGET / perFile) + 2;
    const many = Array.from({ length: n }, (_, i) => `f${i}.txt`);
    const manyText = many.map((p) => bigDiff(p, perFile)).join('');
    const manyFiles = many.map((path): ReviewFileChange => ({
      path,
      status: 'added',
      binary: false,
      additions: perFile,
      deletions: 0,
    }));
    const sections = buildDiffSections(manyFiles, parseUnifiedDiff(manyText));
    expect(sections[0]!.collapsedByDefault).toBe(false);
    expect(sections[n - 1]!.collapsedByDefault).toBe(true);
    const open = sections
      .filter((s) => !s.collapsedByDefault)
      .reduce((sum, s) => sum + s.rowCount, 0);
    expect(open).toBeLessThanOrEqual(OPEN_LINES_BUDGET);
  });
});

describe('visibleRows', () => {
  it('handles a 5000 line file without building 5000 rows up front', () => {
    const lines = 5000;
    const parsed = parseUnifiedDiff(bigDiff('huge.txt', lines));
    const [section] = buildDiffSections(
      [{ path: 'huge.txt', status: 'added', binary: false, additions: lines, deletions: 0 }],
      parsed,
    );
    expect(section!.rowCount).toBe(lines + 1);
    expect(section!.collapsedByDefault).toBe(true);
    const first = visibleRows(section!, 1000);
    expect(first.rows).toHaveLength(1000);
    expect(first.hidden).toBe(lines + 1 - 1000);
    expect(first.rows[0]).toMatchObject({ type: 'hunk' });
    expect(first.rows[1]).toMatchObject({ type: 'line', line: { text: 'line 0' } });
    const all = visibleRows(section!, Number.MAX_SAFE_INTEGER);
    expect(all.rows).toHaveLength(lines + 1);
    expect(all.hidden).toBe(0);
  });

  it('shows hunk headers and numbered lines', () => {
    const [section] = buildDiffSections(FILES.slice(0, 1), parseUnifiedDiff(SAMPLE));
    const { rows } = visibleRows(section!, 100);
    expect(rows[0]).toEqual({ type: 'hunk', header: '@@ -1,5 +1,6 @@ import x' });
    const add = rows.find((r) => r.type === 'line' && r.line.text === 'const next = 2;');
    expect(add).toMatchObject({ line: { newNo: 2, oldNo: null } });
  });
});

describe('notes and totals', () => {
  it('writes one quiet note for a cut diff', () => {
    expect(cutNote(false, [])).toBeNull();
    expect(cutNote(true, [])).toContain('cut off');
    expect(cutNote(true, ['a.ts', 'b.ts', 'c.ts', 'd.ts', 'e.ts'])).toContain(
      'a.ts, b.ts, c.ts and 2 more',
    );
  });

  it('adds up the file list', () => {
    expect(totalsText(FILES)).toBe('4 files, +4 -2');
    expect(totalsText(FILES.slice(3))).toBe('1 file');
  });
});
