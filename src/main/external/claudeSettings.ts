// Pure helpers for editing the "hooks" part of Claude Code's settings.json (UTILITY_PASS C3)

import { createHash } from 'node:crypto';
import { homedir } from 'node:os';
import { join } from 'node:path';
import {
  EXTERNAL_EVENTS,
  EXTERNAL_HOOK_MARKER,
  type ExternalEventName,
  type ExternalHooksState,
} from '@shared/external';

export function resolveSettingsPath(
  env: Readonly<Record<string, string | undefined>> = process.env,
  home: string = homedir(),
): string {
  const dir = env.CLAUDE_CONFIG_DIR?.trim();
  return join(dir ? dir : join(home, '.claude'), 'settings.json');
}

const toForward = (path: string) => path.replace(/\\/g, '/');
const needsQuotes = (path: string) => /[^A-Za-z0-9_./:@+=-]/.test(path);

export function externalHookCommand(shimPath: string): string {
  if (/["\n\r]/.test(shimPath)) {
    throw new Error('The hook path contains characters that cannot be used in a command.');
  }
  const path = toForward(shimPath);
  return needsQuotes(path) ? `"${path}"` : path;
}

export function isOurHook(hook: unknown): boolean {
  if (typeof hook !== 'object' || hook === null) return false;
  const command = (hook as Record<string, unknown>).command;
  return (
    typeof command === 'string' && toForward(command).toLowerCase().includes(EXTERNAL_HOOK_MARKER)
  );
}

export const STATUS_HOOK_TIMEOUT_SECONDS = 5;
export const PERMISSION_HOOK_TIMEOUT_SECONDS = 660;

const MATCHER_EVENTS: ReadonlySet<ExternalEventName> = new Set([
  'PreToolUse',
  'PostToolUse',
  'PostToolUseFailure',
  'PermissionRequest',
]);

// One matcher group for one event.
export function groupFor(event: ExternalEventName, command: string): Record<string, unknown> {
  const hook = {
    type: 'command',
    command,
    timeout:
      event === 'PermissionRequest' ? PERMISSION_HOOK_TIMEOUT_SECONDS : STATUS_HOOK_TIMEOUT_SECONDS,
  };
  return MATCHER_EVENTS.has(event) ? { matcher: '*', hooks: [hook] } : { hooks: [hook] };
}

export interface TextFormat {
  indent: string | number;
  eol: '\n' | '\r\n';
  finalNewline: boolean;
  bom: boolean;
}

export type ParsedSettings =
  { ok: true; data: Record<string, unknown>; format: TextFormat } | { ok: false; error: string };

const DEFAULT_FORMAT: TextFormat = { indent: 2, eol: '\n', finalNewline: true, bom: false };

/** Parse the file text. An empty file counts as `{}`; anything that is not a JSON object is refused. */
export function parseSettings(text: string): ParsedSettings {
  const bom = text.charCodeAt(0) === 0xfeff;
  const body = bom ? text.slice(1) : text;
  if (body.trim() === '') return { ok: true, data: {}, format: { ...DEFAULT_FORMAT, bom } };
  let value: unknown;
  try {
    value = JSON.parse(body);
  } catch (error) {
    return {
      ok: false,
      error: `The file is not valid JSON (${error instanceof Error ? error.message : String(error)}).`,
    };
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return { ok: false, error: 'The file is valid JSON but not an object.' };
  }
  const indentMatch = body.match(/^([ \t]+)"/m);
  const indent = indentMatch?.[1]?.startsWith('\t') ? '\t' : (indentMatch?.[1]?.length ?? 2);
  return {
    ok: true,
    data: value as Record<string, unknown>,
    format: {
      indent,
      eol: body.includes('\r\n') ? '\r\n' : '\n',
      finalNewline: /\n$/.test(body),
      bom,
    },
  };
}

export function serializeSettings(data: Record<string, unknown>, format: TextFormat): string {
  let text = JSON.stringify(data, null, format.indent);
  if (format.eol === '\r\n') text = text.replace(/\n/g, '\r\n');
  if (format.finalNewline) text += format.eol;
  return (format.bom ? '﻿' : '') + text;
}

export function fingerprint(text: string | null): string {
  return text === null ? 'none' : createHash('sha256').update(text).digest('hex').slice(0, 24);
}

type Refusal = { ok: false; error: string };

function hooksOf(data: Record<string, unknown>): Record<string, unknown> | Refusal | null {
  const hooks = data.hooks;
  if (hooks === undefined) return null;
  if (typeof hooks !== 'object' || hooks === null || Array.isArray(hooks)) {
    return {
      ok: false,
      error: 'The "hooks" setting in this file is not an object, so Crew will not change it.',
    };
  }
  return hooks as Record<string, unknown>;
}

const isRefusal = (v: unknown): v is Refusal =>
  typeof v === 'object' && v !== null && (v as Refusal).ok === false;

function eventList(hooks: Record<string, unknown>, event: string): unknown[] | Refusal | null {
  const list = hooks[event];
  if (list === undefined) return null;
  if (!Array.isArray(list)) {
    return {
      ok: false,
      error: `The "${event}" hooks in this file are not a list, so Crew will not change them.`,
    };
  }
  return list;
}

function ourHooksIn(list: unknown[]): unknown[] {
  const found: unknown[] = [];
  for (const group of list) {
    const inner = (group as Record<string, unknown> | null)?.hooks;
    if (Array.isArray(inner)) found.push(...inner.filter(isOurHook));
  }
  return found;
}

export type MergeResult = { ok: true; data: Record<string, unknown> } | Refusal;

export function removeEntries(
  data: Record<string, unknown>,
): { ok: true; data: Record<string, unknown>; removed: number } | Refusal {
  const hooks = hooksOf(data);
  if (isRefusal(hooks)) return hooks;
  if (hooks === null) return { ok: true, data, removed: 0 };

  let removed = 0;
  const nextHooks: Record<string, unknown> = {};
  for (const [event, value] of Object.entries(hooks)) {
    if (!Array.isArray(value)) {
      nextHooks[event] = value; // not ours to judge
      continue;
    }
    const groups: unknown[] = [];
    for (const group of value) {
      const inner = (group as Record<string, unknown> | null)?.hooks;
      if (!Array.isArray(inner) || !inner.some(isOurHook)) {
        groups.push(group);
        continue;
      }
      const keep = inner.filter((h) => !isOurHook(h));
      removed += inner.length - keep.length;
      // A group that only held our hooks goes entirely; one shared with the user's keeps theirs
      if (keep.length > 0) groups.push({ ...(group as Record<string, unknown>), hooks: keep });
    }
    if (groups.length > 0 || value.length === 0) nextHooks[event] = groups;
  }
  if (removed === 0) return { ok: true, data, removed: 0 };

  const next: Record<string, unknown> = { ...data };
  if (Object.keys(nextHooks).length > 0) next.hooks = nextHooks;
  else delete next.hooks;
  return { ok: true, data: next, removed };
}

export function addEntries(data: Record<string, unknown>, command: string): MergeResult {
  const hooks = hooksOf(data);
  if (isRefusal(hooks)) return hooks;
  const nextHooks: Record<string, unknown> = { ...(hooks ?? {}) };
  for (const event of EXTERNAL_EVENTS) {
    const list = eventList(nextHooks, event);
    if (isRefusal(list)) return list;
    nextHooks[event] = [...(list ?? []), groupFor(event, command)];
  }
  return { ok: true, data: { ...data, hooks: nextHooks } };
}

export interface Inspection {
  state: Exclude<ExternalHooksState, 'invalid'>;
  installedEvents: ExternalEventName[];
  detail?: string;
}

export function inspectEntries(data: Record<string, unknown>, command: string): Inspection {
  const hooks = hooksOf(data);
  const installedEvents: ExternalEventName[] = [];
  const stale: string[] = [];
  if (hooks !== null && !isRefusal(hooks)) {
    for (const event of EXTERNAL_EVENTS) {
      const list = hooks[event];
      if (!Array.isArray(list)) continue;
      const ours = ourHooksIn(list);
      if (ours.length === 0) continue;
      installedEvents.push(event);
      const expected = groupFor(event, command).hooks as { command: string; timeout: number }[];
      const exact =
        ours.length === 1 &&
        (ours[0] as Record<string, unknown>).command === command &&
        (ours[0] as Record<string, unknown>).timeout === expected[0]?.timeout;
      if (!exact) stale.push(event);
    }
  }
  if (installedEvents.length === 0) return { state: 'not_installed', installedEvents };
  const missing = EXTERNAL_EVENTS.filter((e) => !installedEvents.includes(e));
  if (stale.length === 0 && missing.length === 0) return { state: 'installed', installedEvents };
  const reasons: string[] = [];
  if (stale.length > 0) reasons.push('the hook command or timeout differs (the app moved?)');
  if (missing.length > 0) reasons.push(`missing: ${missing.join(', ')}`);
  return { state: 'outdated', installedEvents, detail: reasons.join('; ') };
}

export function lineDiff(before: string, after: string, context = 2): string {
  if (before === after) return '';
  const a = before.split(/\r?\n/);
  const b = after.split(/\r?\n/);
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  const midA = a.slice(start, endA);
  const midB = b.slice(start, endB);

  // Longest common subsequence of the (small) differing middle
  const ops: { op: ' ' | '+' | '-'; line: string }[] = [];
  if (midA.length * midB.length > 2_000_000) {
    for (const line of midA) ops.push({ op: '-', line });
    for (const line of midB) ops.push({ op: '+', line });
  } else {
    const n = midA.length;
    const m = midB.length;
    const table: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        table[i]![j] =
          midA[i] === midB[j]
            ? table[i + 1]![j + 1]! + 1
            : Math.max(table[i + 1]![j]!, table[i]![j + 1]!);
      }
    }
    let i = 0;
    let j = 0;
    while (i < n || j < m) {
      if (i < n && j < m && midA[i] === midB[j]) {
        ops.push({ op: ' ', line: midA[i]! });
        i++;
        j++;
      } else if (i < n && (j >= m || table[i + 1]![j]! >= table[i]![j + 1]!)) {
        ops.push({ op: '-', line: midA[i]! });
        i++;
      } else {
        ops.push({ op: '+', line: midB[j]! });
        j++;
      }
    }
  }
  const all = [
    ...a.slice(0, start).map((line) => ({ op: ' ' as const, line })),
    ...ops,
    ...a.slice(endA).map((line) => ({ op: ' ' as const, line })),
  ];

  // Keep changed lines plus `context` lines around them
  const keep = new Array<boolean>(all.length).fill(false);
  all.forEach((entry, index) => {
    if (entry.op === ' ') return;
    for (
      let k = Math.max(0, index - context);
      k <= Math.min(all.length - 1, index + context);
      k++
    ) {
      keep[k] = true;
    }
  });
  const out: string[] = [];
  let skipping = false;
  all.forEach((entry, index) => {
    if (!keep[index]) {
      if (!skipping) out.push('…');
      skipping = true;
      return;
    }
    skipping = false;
    out.push(`${entry.op}${entry.line}`);
  });
  return out.join('\n');
}
