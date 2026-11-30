import type { EngineKind } from './engines';

export const MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024;
// At most this many files on one message.
export const MAX_ATTACHMENTS = 10;
export const ATTACHMENTS_DIR = '.crew-attachments';

// Pictures the engines can look at (Codex `--image`, Claude's Read tool, Gemini's file reader).
export const IMAGE_EXTENSIONS: readonly string[] = ['png', 'jpg', 'jpeg', 'gif', 'webp'];

export interface AttachmentRef {
  rel: string;
  name: string;
  size: number;
  image: boolean;
}

// an attached file read back out of a message: the size is the words that were written ("1.4 MB"),
// not bytes.
export interface ParsedAttachment {
  rel: string;
  name: string;
  sizeText: string;
  image: boolean;
}

export function extensionOf(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot > 0 && dot < name.length - 1 ? name.slice(dot + 1).toLowerCase() : '';
}

export function isImageName(name: string): boolean {
  return IMAGE_EXTENSIONS.includes(extensionOf(name));
}

export function formatBytes(bytes: number): string {
  const n = Math.max(0, Math.round(bytes));
  if (n < 1024) return `${n} B`;
  const kb = n / 1024;
  if (kb < 1024) return `${kb < 10 ? kb.toFixed(1) : Math.round(kb)} KB`;
  const mb = kb / 1024;
  return `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`;
}

const RESERVED_WINDOWS_NAMES = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?$/i;

export function safeFileName(name: string, fallback = 'file'): string {
  const base = name.split(/[\\/]/).pop() ?? '';
  let clean = base
    .normalize('NFC')
    .replace(/[^\p{L}\p{N}._-]+/gu, '-')
    .replace(/-{2,}/g, '-')
    .replace(/-+(?=\.)/g, '') // "shot (2).png" -> "shot-2.png", not "shot-2-.png"
    .replace(/^[.\-_]+/, '')
    .replace(/[.\-_ ]+$/, '');
  if (clean === '') clean = fallback;
  if (clean.length > 80) {
    const ext = extensionOf(clean);
    const keep = ext && ext.length <= 10 ? `.${ext}` : '';
    clean = clean.slice(0, 80 - keep.length).replace(/[.\-_]+$/, '') + keep;
  }
  if (RESERVED_WINDOWS_NAMES.test(clean)) clean = `file-${clean}`;
  return clean;
}

const SAFE_REL = /^[\p{L}\p{N}._\-/]+$/u;

export function isReferenceSafe(rel: string): boolean {
  if (rel === '' || rel.length > 400 || !SAFE_REL.test(rel)) return false;
  if (rel.startsWith('/') || rel.endsWith('/')) return false;
  return rel.split('/').every((part) => part !== '' && part !== '.' && part !== '..');
}

// Is this relative path one of Crew's own copies (so it sits in the git-ignored folder)?
export function isManagedRel(rel: string): boolean {
  return rel === ATTACHMENTS_DIR || rel.startsWith(`${ATTACHMENTS_DIR}/`);
}

export type AttachmentProblem = 'too-big' | 'too-many' | 'empty' | 'not-a-file';

export interface AttachmentCandidate {
  name: string;
  size: number;
}

export interface CapResult {
  accepted: number[];
  rejected: { index: number; name: string; problem: AttachmentProblem }[];
}

export function applyAttachmentCaps(
  already: number,
  incoming: readonly AttachmentCandidate[],
): CapResult {
  const accepted: number[] = [];
  const rejected: CapResult['rejected'] = [];
  let count = already;
  incoming.forEach((file, index) => {
    if (file.size <= 0) rejected.push({ index, name: file.name, problem: 'empty' });
    else if (file.size > MAX_ATTACHMENT_BYTES)
      rejected.push({ index, name: file.name, problem: 'too-big' });
    else if (count >= MAX_ATTACHMENTS)
      rejected.push({ index, name: file.name, problem: 'too-many' });
    else {
      accepted.push(index);
      count++;
    }
  });
  return { accepted, rejected };
}

// The sentence for a refused file, in the user's words.
export function problemText(problem: AttachmentProblem, name: string): string {
  switch (problem) {
    case 'too-big':
      return `${name} is over ${formatBytes(MAX_ATTACHMENT_BYTES)}, so it was left out.`;
    case 'too-many':
      return `A message can carry ${MAX_ATTACHMENTS} files. ${name} was left out.`;
    case 'empty':
      return `${name} is empty, so it was left out.`;
    case 'not-a-file':
      return `${name} is not a file (folders cannot be attached).`;
  }
}

/** One line for several refusals: the first sentence, and how many more */
export function problemsText(
  problems: readonly { name: string; problem: AttachmentProblem }[],
): string | null {
  const first = problems[0];
  if (!first) return null;
  const more = problems.length - 1;
  return more > 0
    ? `${problemText(first.problem, first.name)} ${more} more ${more === 1 ? 'was' : 'were'} left out too.`
    : problemText(first.problem, first.name);
}

export const TRAILER_HEADER = 'Attached files:';
const TRAILER_LINE = /^- (\S+) \(([^()]+)\)$/;

// The message with its attachments written under it. With no text, the trailer is the whole
// message.
export function withAttachmentTrailer(text: string, refs: readonly AttachmentRef[]): string {
  const body = text.trim();
  if (refs.length === 0) return body;
  const lines = refs.map((r) => `- ${r.rel} (${formatBytes(r.size)})`);
  return `${body === '' ? '' : `${body}\n\n`}${TRAILER_HEADER}\n${lines.join('\n')}`;
}

export function splitAttachmentTrailer(text: string): { body: string; files: ParsedAttachment[] } {
  const trimmed = text.replace(/\s+$/, '');
  const at = trimmed.lastIndexOf(`${TRAILER_HEADER}\n`);
  if (at < 0 || (at > 0 && trimmed[at - 1] !== '\n')) return { body: text, files: [] };
  const lines = trimmed.slice(at + TRAILER_HEADER.length + 1).split('\n');
  const files: ParsedAttachment[] = [];
  for (const line of lines) {
    const m = TRAILER_LINE.exec(line);
    if (!m || !isReferenceSafe(m[1]!)) return { body: text, files: [] };
    const rel = m[1]!;
    const name = rel.split('/').pop() ?? rel;
    files.push({ rel, name, sizeText: m[2]!, image: isImageName(name) });
  }
  if (files.length === 0 || files.length > MAX_ATTACHMENTS) return { body: text, files: [] };
  return { body: trimmed.slice(0, at).replace(/\s+$/, ''), files };
}

export function sizeFromText(sizeText: string): number {
  const m = /^([\d.]+) (B|KB|MB)$/.exec(sizeText.trim());
  if (!m) return 0;
  const n = Number(m[1]);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * (m[2] === 'MB' ? 1024 * 1024 : m[2] === 'KB' ? 1024 : 1));
}

export function refFromParsed(file: ParsedAttachment): AttachmentRef {
  return { rel: file.rel, name: file.name, size: sizeFromText(file.sizeText), image: file.image };
}

export function attachmentSummary(text: string): { body: string; count: number } {
  const { body, files } = splitAttachmentTrailer(text);
  return { body, count: files.length };
}

export interface TurnAttachment extends ParsedAttachment {
  present: boolean;
}

const LEAD = 'The owner attached these files (paths are relative to your working folder)';

export function engineAttachmentPrompt(
  engine: EngineKind,
  body: string,
  files: readonly TurnAttachment[],
): string {
  if (files.length === 0) return body;
  const present = files.filter((f) => f.present);
  const gone = files.filter((f) => !f.present);
  const lines: string[] = [];
  for (const f of present) {
    if (engine === 'claude-cli') lines.push(`@${f.rel}`);
    else if (engine === 'gemini-cli') lines.push(isManagedRel(f.rel) ? f.rel : `@${f.rel}`);
    else lines.push(f.image ? `${f.rel} (also attached to this message as an image)` : f.rel);
  }
  for (const f of gone) lines.push(`${f.rel} (no longer on disk, so it is not attached)`);
  const hint =
    engine === 'claude-cli'
      ? 'Read any whose content is not already shown, pictures included.'
      : engine === 'gemini-cli'
        ? 'If an @ reference is skipped, open the file with your file reader; pictures included.'
        : 'Open them with your tools if you need them.';
  const block = `${LEAD}. ${hint}\n${lines.join('\n')}`;
  return body === '' ? block : `${body}\n\n${block}`;
}

export function codexImageArgs(absolutePaths: readonly string[]): string[] {
  return absolutePaths.map((p) => `--image=${p}`);
}
