// Crew Wrapped's lifetime archive

import { parseFacts } from '../turnFacts';
import type { WrappedTurnRow } from './types';

export const WRAPPED_ARCHIVE_MAX = 100_000;

export function fileFingerprint(path: string): string {
  let a = 0x811c9dc5;
  let b = 0x5bd1e995;
  for (let i = 0; i < path.length; i++) {
    const c = path.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193) >>> 0;
    b = Math.imul(b ^ c, 0x01000193) >>> 0;
    b = (b ^ (b >>> 13)) >>> 0;
  }
  return a.toString(16).padStart(8, '0') + b.toString(16).padStart(8, '0');
}

const FINGERPRINT = /^[0-9a-f]{16}$/;

export function toArchived(row: WrappedTurnRow): WrappedTurnRow {
  return {
    ...row,
    files: row.files.map((f) => (FINGERPRINT.test(f) ? f : fileFingerprint(f))),
  };
}

export function parseArchived(json: string): WrappedTurnRow | null {
  let v: unknown;
  try {
    v = JSON.parse(json);
  } catch {
    return null;
  }
  if (typeof v !== 'object' || v === null) return null;
  const r = v as Partial<WrappedTurnRow>;
  if (
    typeof r.agentId !== 'string' ||
    typeof r.agentName !== 'string' ||
    typeof r.startedAt !== 'number' ||
    typeof r.outcome !== 'string' ||
    r.outcome === 'running' ||
    !Array.isArray(r.files)
  )
    return null;
  const facts = parseFacts((v as { facts?: unknown }).facts);
  return {
    agentId: r.agentId,
    agentName: r.agentName,
    roomId: typeof r.roomId === 'string' ? r.roomId : null,
    terminal: r.terminal === true,
    startedAt: r.startedAt,
    ...(typeof r.endedAt === 'number' ? { endedAt: r.endedAt } : {}),
    outcome: r.outcome,
    durationMs: typeof r.durationMs === 'number' ? r.durationMs : 0,
    ...(r.usage && typeof r.usage === 'object' ? { usage: r.usage } : {}),
    files: r.files.filter((f): f is string => typeof f === 'string'),
    approvals: typeof r.approvals === 'number' ? r.approvals : 0,
    testRuns: typeof r.testRuns === 'number' ? r.testRuns : 0,
    failedTestRuns: typeof r.failedTestRuns === 'number' ? r.failedTestRuns : 0,
    ...(typeof r.engine === 'string' ? { engine: r.engine } : {}),
    ...(typeof r.model === 'string' ? { model: r.model } : {}),
    ...(facts ? { facts } : {}),
  };
}

export function mergeWrappedRows(
  archived: ReadonlyMap<string, WrappedTurnRow>,
  live: readonly { key: string; row: WrappedTurnRow }[],
): WrappedTurnRow[] {
  const all = new Map<string, WrappedTurnRow>(archived);
  for (const { key, row } of live) all.set(key, toArchived(row));
  return [...all.values()];
}
