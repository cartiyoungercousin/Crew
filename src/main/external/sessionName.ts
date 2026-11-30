import { MAX_NAME_LENGTH } from '@shared/agent';
import type { ExternalInfo } from '@shared/agent';

export interface NameInput {
  alias?: string | null;
  customTitle?: string | null;
  aiTitle?: string | null;
  firstPrompt?: string | null;
  cwd: string;
}

export type NameSource = NonNullable<ExternalInfo['nameSource']>;

function cut(text: string, end: number): string {
  if (end <= 0) return '';
  if (end >= text.length) return text;
  const last = text.charCodeAt(end - 1);
  return text.slice(0, last >= 0xd800 && last <= 0xdbff ? end - 1 : end);
}

const clip = (text: string, max: number) =>
  text.length > max ? cut(text, max - 1).trimEnd() + '…' : text;

export function folderLabel(cwd: string): string {
  const parts = cwd.split(/[\\/]+/).filter(Boolean);
  return parts[parts.length - 1] ?? '';
}

export function pickSessionName(input: NameInput): { base: string; source: NameSource } {
  const text = (v: string | null | undefined): string | null => {
    const t = (v ?? '').replace(/\s+/g, ' ').trim();
    return t === '' ? null : t;
  };
  const room = MAX_NAME_LENGTH - 4; // leaves space for " (2)"
  const alias = text(input.alias);
  if (alias) return { base: clip(alias, room), source: 'alias' };
  const title = text(input.customTitle) ?? text(input.aiTitle);
  if (title) return { base: clip(title, room), source: 'title' };
  const prompt = text(input.firstPrompt);
  if (prompt) return { base: clip(prompt, room), source: 'prompt' };
  return {
    base: `Terminal · ${clip(folderLabel(input.cwd) || 'session', room - 11)}`,
    source: 'folder',
  };
}

export function uniqueName(base: string, taken: readonly string[]): string {
  const lower = new Set(taken.map((n) => n.toLowerCase()));
  if (!lower.has(base.toLowerCase())) return base;
  for (let n = 2; n < 100; n++) {
    const candidate = `${base} (${n})`;
    if (!lower.has(candidate.toLowerCase())) return candidate;
  }
  return base;
}

export const COPY_SUFFIX = ' (Crew copy)';

export function continuedName(title: string, fork: boolean, taken: readonly string[] = []): string {
  if (!fork) return cut(title, MAX_NAME_LENGTH).trimEnd();
  const base = cut(title, MAX_NAME_LENGTH - COPY_SUFFIX.length).trimEnd() + COPY_SUFFIX;
  if (!taken.some((n) => n.toLowerCase() === base.toLowerCase())) return base;
  // leaves room for " (2)" within the name limit
  const room = MAX_NAME_LENGTH - COPY_SUFFIX.length - 4;
  return uniqueName(cut(title, room).trimEnd() + COPY_SUFFIX, taken);
}
