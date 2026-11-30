export const BLOCK_START = '<!-- crew:pinned start -->';
export const BLOCK_END = '<!-- crew:pinned end -->';
export const CLAUDE_MD = 'CLAUDE.md';

export const MAX_NOTE_LENGTH = 500;
export const MAX_NOTES_PER_ROOM = 40;

export interface PinnedNote {
  id: string;
  roomId: string;
  text: string;
  pinned: boolean;
  /** Order in the list (ascending) */
  sort: number;
  createdAt: number;
  updatedAt: number;
}

export interface NoteInput {
  roomId: string;
  // Present = edit this note (text and pinned are each optional then).
  id?: string;
  text?: string;
  pinned?: boolean;
}

export type NoteResult = { ok: true; note: PinnedNote } | { ok: false; error: string };

// eslint-disable-next-line no-control-regex
const CONTROL_EXCEPT_NEWLINE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;

// A note as stored: trimmed, no control characters, and nothing that could forge or break the block
// markers.
export function cleanNoteText(
  text: string,
): { ok: true; text: string } | { ok: false; error: string } {
  const cleaned = text.replace(/\r\n?/g, '\n').trim();
  if (cleaned === '') return { ok: false, error: 'A note needs some text.' };
  if (cleaned.length > MAX_NOTE_LENGTH) {
    return { ok: false, error: `A note can be at most ${MAX_NOTE_LENGTH} characters.` };
  }
  if (CONTROL_EXCEPT_NEWLINE.test(cleaned)) {
    return { ok: false, error: 'That note has characters that cannot be saved.' };
  }
  return { ok: true, text: cleaned.replace(/<!--\s*crew:pinned/gi, '< !-- crew:pinned') };
}

export function notesFromText(text: string): string[] {
  const out: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    const cleaned = cleanNoteText(line.replace(/^\s*(?:[-*•]\s+)/, ''));
    if (cleaned.ok) out.push(cleaned.text);
  }
  return out.slice(0, MAX_NOTES_PER_ROOM);
}

export function buildPinnedBlock(notes: readonly string[], eol = '\n'): string {
  if (notes.length === 0) return '';
  const lines = [
    BLOCK_START,
    '## Pinned notes',
    '',
    ...notes.map((n) =>
      n
        .split('\n')
        .map((line, i) => (i === 0 ? `- ${line}` : `  ${line}`))
        .join(eol),
    ),
    '',
    '<!-- Written by Crew from the pinned notes on the room’s corkboard. Edit them there; text outside this block is yours. -->',
    BLOCK_END,
  ];
  return lines.join(eol);
}

export function fingerprintText(text: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, '0');
}

export interface DiffLine {
  kind: 'add' | 'del' | 'ctx';
  text: string;
}

export type ClaudeMdPlan =
  | {
      ok: true;
      changed: boolean;
      /** The file does not exist yet (the write creates it) */
      created: boolean;
      after: string;
      block: string;
      diff: DiffLine[];
      /** says which file text and which notes this plan was made from; the write must present it */
      fingerprint: string;
      summary: string;
    }
  | { ok: false; error: string };

export function lineDiff(before: readonly string[], after: readonly string[]): DiffLine[] {
  const n = before.length;
  const m = after.length;
  const lcs: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lcs[i]![j] =
        before[i] === after[j]
          ? lcs[i + 1]![j + 1]! + 1
          : Math.max(lcs[i + 1]![j]!, lcs[i]![j + 1]!);
    }
  }
  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (before[i] === after[j]) {
      out.push({ kind: 'ctx', text: before[i]! });
      i++;
      j++;
    } else if (lcs[i + 1]![j]! >= lcs[i]![j + 1]!) {
      out.push({ kind: 'del', text: before[i++]! });
    } else {
      out.push({ kind: 'add', text: after[j++]! });
    }
  }
  while (i < n) out.push({ kind: 'del', text: before[i++]! });
  while (j < m) out.push({ kind: 'add', text: after[j++]! });
  return out;
}

const splitLines = (text: string): string[] => (text === '' ? [] : text.split(/\r\n|\n/));

// Find the one managed block. null = none; 'damaged' = markers that do not make exactly one block.
function findBlock(text: string): { start: number; end: number } | null | 'damaged' {
  const starts = [...text.matchAll(/<!--\s*crew:pinned start\s*-->/g)];
  const ends = [...text.matchAll(/<!--\s*crew:pinned end\s*-->/g)];
  if (starts.length === 0 && ends.length === 0) return null;
  if (starts.length !== 1 || ends.length !== 1) return 'damaged';
  const start = starts[0]!;
  const end = ends[0]!;
  if (end.index! < start.index!) return 'damaged';
  return { start: start.index!, end: end.index! + end[0].length };
}

export function planClaudeMd(existing: string | null, notes: readonly string[]): ClaudeMdPlan {
  const current = existing ?? '';
  const eol = current.includes('\r\n') ? '\r\n' : '\n';
  const found = findBlock(current);
  if (found === 'damaged') {
    return {
      ok: false,
      error:
        'CLAUDE.md has a damaged Crew block (a start or end marker is missing, doubled or out of order). Fix or remove the markers by hand, then try again.',
    };
  }
  const block = buildPinnedBlock(notes, eol);
  let after: string;
  let oldBlock = '';
  if (found) {
    oldBlock = current.slice(found.start, found.end);
    const head = current.slice(0, found.start);
    const tail = current.slice(found.end);
    if (block === '') {
      // Removing the block: also drop the blank line it left behind, so nothing else moves
      let h = head;
      let t = tail;
      if (t.startsWith('\r\n')) t = t.slice(2);
      else if (t.startsWith('\n')) t = t.slice(1);
      if (h.endsWith(eol + eol)) h = h.slice(0, -eol.length);
      after = h === '' ? t.replace(/^(\r?\n)+/, '') : h + t;
    } else {
      after = head + block + tail;
    }
  } else if (block === '') {
    after = current;
  } else if (current === '') {
    after = block + eol;
  } else {
    const ends = current.endsWith('\n') ? '' : eol;
    after = current + ends + eol + block + eol;
  }

  const changed = after !== current;
  const fingerprint = fingerprintText(
    `${existing === null ? 'none' : 'file'}\u0000${current}\u0000${after}`,
  );
  const before = splitLines(oldBlock);
  const next = splitLines(block);
  const full = lineDiff(before, next);
  // Show the changed lines with a little of what is around them, not the whole block when only one
  // note moved
  const diff = trimContext(full, 2);
  const summary = !changed
    ? 'CLAUDE.md already has exactly this block.'
    : existing === null
      ? `Creates CLAUDE.md with ${notes.length} pinned ${notes.length === 1 ? 'note' : 'notes'}.`
      : block === ''
        ? 'Removes the Crew block from CLAUDE.md.'
        : found
          ? 'Updates the Crew block in CLAUDE.md.'
          : 'Adds a Crew block to the end of CLAUDE.md.';
  return {
    ok: true,
    changed,
    created: existing === null,
    after,
    block,
    diff,
    fingerprint,
    summary,
  };
}

// Keep every changed line and `context` unchanged lines on each side; collapse the rest to one "…"
// line.
export function trimContext(lines: readonly DiffLine[], context: number): DiffLine[] {
  const keep = new Array<boolean>(lines.length).fill(false);
  lines.forEach((line, i) => {
    if (line.kind === 'ctx') return;
    for (let k = Math.max(0, i - context); k <= Math.min(lines.length - 1, i + context); k++)
      keep[k] = true;
  });
  const out: DiffLine[] = [];
  let skipped = false;
  lines.forEach((line, i) => {
    if (keep[i]) {
      out.push(line);
      skipped = false;
    } else if (!skipped) {
      out.push({ kind: 'ctx', text: '…' });
      skipped = true;
    }
  });
  return out;
}

export const pinnedTexts = (
  notes: readonly Pick<PinnedNote, 'text' | 'pinned' | 'sort'>[],
): string[] =>
  [...notes]
    .filter((n) => n.pinned)
    .sort((a, b) => a.sort - b.sort)
    .map((n) => n.text);

export type ClaudeMdPreview =
  | {
      ok: true;
      path: string;
      exists: boolean;
      created: boolean;
      changed: boolean;
      diff: DiffLine[];
      summary: string;
      fingerprint: string;
      noteCount: number;
      /** When the file was last written (ms), or null when it does not exist */
      modifiedAt: number | null;
    }
  | { ok: false; error: string };

export type WriteClaudeMdResult =
  { ok: true; path: string; wrote: boolean } | { ok: false; error: string };
