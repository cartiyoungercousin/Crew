export type DiffLineKind = 'add' | 'del' | 'ctx' | 'note';

export interface DiffLine {
  kind: DiffLineKind;
  text: string;
  // Line numbers in the old and new file (null where the line does not exist on that side).
  oldNo: number | null;
  newNo: number | null;
}

export interface DiffHunk {
  header: string;
  lines: DiffLine[];
}

export interface DiffFile {
  path: string;
  status: 'added' | 'modified' | 'deleted';
  additions: number;
  deletions: number;
  binary: boolean;
  hunks: DiffHunk[];
}

const HUNK = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/;

export function parseUnifiedDiff(text: string): DiffFile[] {
  const files: DiffFile[] = [];
  let file: DiffFile | null = null;
  let hunk: DiffHunk | null = null;
  let oldNo = 0;
  let newNo = 0;

  const startFile = (path: string): DiffFile => {
    const next: DiffFile = {
      path,
      status: 'modified',
      additions: 0,
      deletions: 0,
      binary: false,
      hunks: [],
    };
    files.push(next);
    return next;
  };

  for (const raw of text.replace(/\r\n/g, '\n').split('\n')) {
    if (raw.startsWith('diff --git ')) {
      const match = /^diff --git a\/(.+?) b\/(.+)$/.exec(raw);
      file = startFile(match?.[2] ?? match?.[1] ?? raw.slice(11));
      hunk = null;
      continue;
    }
    if (!file) {
      // Text before any "diff --git" line: not a git diff. Keep it readable.
      if (raw === '') continue;
      file = startFile('changes');
    }
    if (hunk === null) {
      if (raw.startsWith('new file mode')) file.status = 'added';
      else if (raw.startsWith('deleted file mode')) file.status = 'deleted';
      else if (raw.startsWith('Binary files') || raw.startsWith('GIT binary patch'))
        file.binary = true;
      else if (raw.startsWith('--- ') || raw.startsWith('+++ ')) {
        if (raw.startsWith('--- /dev/null')) file.status = 'added';
        else if (raw.startsWith('+++ /dev/null')) file.status = 'deleted';
      }
    }
    const header = HUNK.exec(raw);
    if (header) {
      hunk = { header: raw, lines: [] };
      file.hunks.push(hunk);
      oldNo = Number(header[1]);
      newNo = Number(header[2]);
      continue;
    }
    if (!hunk) continue;
    if (raw.startsWith('+')) {
      hunk.lines.push({ kind: 'add', text: raw.slice(1), oldNo: null, newNo: newNo++ });
      file.additions++;
    } else if (raw.startsWith('-')) {
      hunk.lines.push({ kind: 'del', text: raw.slice(1), oldNo: oldNo++, newNo: null });
      file.deletions++;
    } else if (raw.startsWith('\\')) {
      hunk.lines.push({ kind: 'note', text: raw.slice(1).trim(), oldNo: null, newNo: null });
    } else if (raw.startsWith(' ')) {
      hunk.lines.push({ kind: 'ctx', text: raw.slice(1), oldNo: oldNo++, newNo: newNo++ });
    } else if (raw === '') {
      // A blank context line some tools print without the leading space (a trailing newline too):
      // skip the very last
      continue;
    }
  }
  return files;
}

export function previewLines(
  file: DiffFile,
  maxLines: number,
): { rows: ({ hunk: string } | DiffLine)[]; more: number } {
  const rows: ({ hunk: string } | DiffLine)[] = [];
  let total = 0;
  for (const hunk of file.hunks) {
    total += 1 + hunk.lines.length;
    if (rows.length < maxLines) rows.push({ hunk: hunk.header });
    for (const line of hunk.lines) if (rows.length < maxLines) rows.push(line);
  }
  return { rows, more: Math.max(0, total - rows.length) };
}

export function findDiffFile(files: readonly DiffFile[], path: string): DiffFile | undefined {
  const wanted = path.replace(/\\/g, '/');
  return files.find((f) => f.path === wanted);
}
