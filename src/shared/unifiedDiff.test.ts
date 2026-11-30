import { describe, expect, it } from 'vitest';
import { findDiffFile, parseUnifiedDiff, previewLines } from './unifiedDiff';

const DIFF = [
  'diff --git a/src/app.ts b/src/app.ts',
  'index 1111111..2222222 100644',
  '--- a/src/app.ts',
  '+++ b/src/app.ts',
  '@@ -1,4 +1,5 @@ function main() {',
  ' const a = 1;',
  '-const b = 2;',
  '+const b = 3;',
  '+const c = 4;',
  ' return a;',
  '\\ No newline at end of file',
  'diff --git a/new.md b/new.md',
  'new file mode 100644',
  'index 0000000..3333333',
  '--- /dev/null',
  '+++ b/new.md',
  '@@ -0,0 +1,2 @@',
  '+# Title',
  '+body',
  'diff --git a/old.txt b/old.txt',
  'deleted file mode 100644',
  'index 4444444..0000000',
  '--- a/old.txt',
  '+++ /dev/null',
  '@@ -1 +0,0 @@',
  '-gone',
  'diff --git a/logo.png b/logo.png',
  'index 5555555..6666666 100644',
  'Binary files a/logo.png and b/logo.png differ',
  '',
].join('\n');

describe('unified diff parser', () => {
  const files = parseUnifiedDiff(DIFF);

  it('finds every file with its status and counts', () => {
    expect(files.map((f) => [f.path, f.status, f.additions, f.deletions, f.binary])).toEqual([
      ['src/app.ts', 'modified', 2, 1, false],
      ['new.md', 'added', 2, 0, false],
      ['old.txt', 'deleted', 0, 1, false],
      ['logo.png', 'modified', 0, 0, true],
    ]);
  });

  it('numbers the lines on both sides', () => {
    const lines = files[0]!.hunks[0]!.lines;
    expect(lines.map((l) => [l.kind, l.oldNo, l.newNo])).toEqual([
      ['ctx', 1, 1],
      ['del', 2, null],
      ['add', null, 2],
      ['add', null, 3],
      ['ctx', 3, 4],
      ['note', null, null],
    ]);
    expect(files[0]!.hunks[0]!.header).toBe('@@ -1,4 +1,5 @@ function main() {');
  });

  it('handles an empty diff and text that is not a diff without throwing', () => {
    expect(parseUnifiedDiff('')).toEqual([]);
    const odd = parseUnifiedDiff('just some words\nnot a diff');
    expect(odd).toHaveLength(1);
    expect(odd[0]!.hunks).toEqual([]);
  });

  it('previews the first lines and says how many were left out', () => {
    const { rows, more } = previewLines(files[0]!, 4);
    expect(rows).toHaveLength(4);
    expect('hunk' in rows[0]!).toBe(true);
    expect(more).toBe(3);
    expect(previewLines(files[0]!, 100).more).toBe(0);
  });

  it('finds a file by path with either slash', () => {
    expect(findDiffFile(files, 'src\\app.ts')?.path).toBe('src/app.ts');
    expect(findDiffFile(files, 'missing')).toBeUndefined();
  });
});
