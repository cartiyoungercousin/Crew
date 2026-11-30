// Rows of the `run_turns` table (migration 20): one recorded agent turn each, for the Run view.

import {
  lastActivity,
  runSearchText,
  summarizeRun,
  type RunStep,
  type RunTurn,
} from '@shared/runRecord';
import type { SearchableRun } from '@shared/runSearch';
import type { Db } from './types';

export const RUN_KEEP_TURNS = 400;
export const RUN_KEEP_MS = 30 * 24 * 60 * 60 * 1000;
export const RUN_MAX_BODY = 600_000;

interface Raw {
  agent_id: string;
  turn_id: string;
  agent_name: string;
  room_id: string | null;
  terminal: number;
  started_at: number;
  ended_at: number | null;
  outcome: RunTurn['outcome'];
  title: string;
  tool_count: number;
  failed_count: number;
  helper_count: number;
  file_count: number;
  files: string;
  search: string;
}

const SUMMARY_COLUMNS =
  'agent_id, turn_id, agent_name, room_id, terminal, started_at, ended_at, outcome, title, tool_count, failed_count, helper_count, file_count, files, search';

function parseFiles(text: string): string[] {
  try {
    const value: unknown = JSON.parse(text);
    return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

function toRow(r: Raw): SearchableRun {
  const files = parseFiles(r.files);
  const end = r.ended_at ?? r.started_at;
  return {
    agentId: r.agent_id,
    turnId: r.turn_id,
    agentName: r.agent_name,
    roomId: r.room_id,
    terminal: r.terminal === 1,
    title: r.title,
    startedAt: r.started_at,
    ...(r.ended_at !== null ? { endedAt: r.ended_at } : {}),
    outcome: r.outcome,
    durationMs: Math.max(0, end - r.started_at),
    toolCount: r.tool_count,
    failedCount: r.failed_count,
    helperCount: r.helper_count,
    fileCount: r.file_count,
    files,
    searchText: r.search,
  };
}

export function bodyFor(turn: RunTurn, max: number = RUN_MAX_BODY): string {
  let text = JSON.stringify(turn);
  if (text.length <= max) return text;
  const lean: RunTurn = {
    ...turn,
    steps: turn.steps.map((s): RunStep => {
      if (s.ok === false) return s;
      const spare: RunStep = { ...s };
      delete spare.input;
      delete spare.error;
      return spare;
    }),
  };
  text = JSON.stringify(lean);
  if (text.length <= max) return text;
  const steps = [...lean.steps];
  let dropped = lean.dropped;
  while (steps.length > 10 && JSON.stringify({ ...lean, steps, dropped }).length > max) {
    const cut = Math.max(1, Math.floor(steps.length * 0.1));
    steps.splice(steps.length - cut, cut);
    dropped += cut;
  }
  return JSON.stringify({ ...lean, steps, dropped });
}

export function upsertRun(db: Db, turn: RunTurn, now: number): void {
  const s = summarizeRun(turn, now);
  db.run(
    `INSERT OR REPLACE INTO run_turns (${SUMMARY_COLUMNS}, body) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      turn.agentId,
      turn.turnId,
      turn.agentName,
      turn.roomId,
      turn.terminal ? 1 : 0,
      turn.startedAt,
      turn.endedAt ?? null,
      turn.outcome,
      turn.title,
      s.toolCount,
      s.failedCount,
      s.helperCount,
      s.fileCount,
      JSON.stringify(s.files),
      runSearchText(turn),
      bodyFor(turn),
    ],
  );
}

// One turn, or null when there is none (or its body cannot be read).
export function getRunTurn(db: Db, agentId: string, turnId: string): RunTurn | null {
  const raw = db.all<{ body: string }>(
    'SELECT body FROM run_turns WHERE agent_id = ? AND turn_id = ?',
    [agentId, turnId],
  )[0];
  if (!raw) return null;
  try {
    const turn = JSON.parse(raw.body) as RunTurn;
    return turn && turn.v === 1 && Array.isArray(turn.steps) ? turn : null;
  } catch {
    return null;
  }
}

/** Every stored turn as a history row (with its search words), newest first */
export function listRunRows(db: Db): SearchableRun[] {
  return db
    .all<Raw>(`SELECT ${SUMMARY_COLUMNS} FROM run_turns ORDER BY started_at DESC, rowid DESC`)
    .map(toRow);
}

export function markRunningInterrupted(db: Db): number {
  const stale = db.all<{ agent_id: string; turn_id: string; body: string }>(
    "SELECT agent_id, turn_id, body FROM run_turns WHERE outcome = 'running'",
  );
  for (const row of stale) {
    try {
      const turn = JSON.parse(row.body) as RunTurn;
      const end = lastActivity(turn);
      turn.outcome = 'interrupted';
      turn.endedAt = end;
      db.run(
        'UPDATE run_turns SET outcome = ?, ended_at = ?, body = ? WHERE agent_id = ? AND turn_id = ?',
        ['interrupted', end, JSON.stringify(turn), row.agent_id, row.turn_id],
      );
    } catch {
      db.run("UPDATE run_turns SET outcome = 'interrupted' WHERE agent_id = ? AND turn_id = ?", [
        row.agent_id,
        row.turn_id,
      ]);
    }
  }
  return stale.length;
}

/** Drop everything older than the keep window, then everything past the newest `maxRows` */
export function pruneRuns(
  db: Db,
  now: number,
  maxRows: number = RUN_KEEP_TURNS,
  keepMs: number = RUN_KEEP_MS,
): void {
  db.run('DELETE FROM run_turns WHERE started_at < ?', [now - keepMs]);
  db.run(
    `DELETE FROM run_turns WHERE rowid NOT IN (
       SELECT rowid FROM run_turns ORDER BY started_at DESC, rowid DESC LIMIT ?
     )`,
    [maxRows],
  );
}

export function deleteRunsOfAgent(db: Db, agentId: string): void {
  db.run('DELETE FROM run_turns WHERE agent_id = ? AND terminal = 0', [agentId]);
}

export function deleteAllRuns(db: Db): void {
  db.run('DELETE FROM run_turns');
}

export function countRuns(db: Db): number {
  return db.all<{ n: number }>('SELECT COUNT(*) AS n FROM run_turns')[0]?.n ?? 0;
}
