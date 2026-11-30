// The words on a head label (the office) and over a buddy (the desk overlay), so both say the same
// short things

import { shortStatus, sliceWhole } from './copy';

const BARE_STATE =
  /^(?:thinking|working|reasoning|starting|idle|ready|done|finished|reading|editing|running|browsing|delegating)$/i;

export function isBareState(text: string): boolean {
  return BARE_STATE.test(text.trim().replace(/[\s.:…!]+$/, ''));
}

export function helperCountText(count: number): string {
  return count === 1 ? '1 helper' : `${count} helpers`;
}

export function withoutHelperClause(text: string): string {
  const m = /^waiting on (?:a helper|\d+ helpers?)(?: and (.+))?$/i.exec(text.trim());
  if (!m) return text;
  return m[1] ? `Waiting on ${m[1]}` : '';
}

export function tidyName(name: string): string {
  const clean = name.trim();
  const m = /^(.*\S)\s+\S*…$/.exec(clean);
  return m ? `${m[1]}…` : clean;
}

const STATUS_WHOLE = 32;

const STOP_WORDS =new Set(['the', 'a', 'an', 'to', 'for', 'of', 'and', 'in', 'on', 'with', 'or']);

export function shortTitle(title: string, max = 20): string {
  const clean = tidyName(title.replace(/\s+/g, ' ').trim());
  if (clean.length <= max) return clean;
  const body = clean.replace(/…$/, '');
  const words = body.split(' ');
  const kept: string[] = [];
  let length = 0;
  for (const word of words) {
    const next = length === 0 ? word.length : length + 1 + word.length;
    if (next > max - 1) break;
    kept.push(word);
    length = next;
  }
  while (kept.length > 1 && STOP_WORDS.has(kept[kept.length - 1]!.toLowerCase())) kept.pop();
  if (kept.length === 0) return `${sliceWhole(body, max - 1).trimEnd()}…`;
  return kept.length === words.length && clean === body ? clean : `${kept.join(' ')}…`;
}

export function labelStatus(text: string, keepBare = false): string {
  const clean = text
    .replace(/\s*\([^)]*\)?\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (clean === '') return '';
  if (!keepBare && isBareState(clean)) return '';
  return clean.length <= STATUS_WHOLE ? clean.replace(/`/g, '') : shortStatus(clean);
}
