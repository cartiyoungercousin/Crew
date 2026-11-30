// The read behind the Dashboard's Modules view

import { localDayStart } from '@shared/tokenStats';
import {
  MODULES_TURN_CAP,
  parseModulesTurnsRequest,
  type ModulesTurnsAnswer,
} from '@shared/dashModules/ipc';
import type { ArchiveTurn } from '@shared/dashModules/turns';
import { parseArchived } from '@shared/wrapped/archive';
import type { Db } from '../storage/types';

const KEEP_MS = 1000;

export class ArchiveReader {
  private last: { days: number; at: number; answer: ModulesTurnsAnswer } | null = null;

  constructor(
    private readonly db: Db,
    private readonly now: () => number = Date.now,
  ) {}

  turns(raw: unknown): ModulesTurnsAnswer {
    const { days } = parseModulesTurnsRequest(raw);
    const now = this.now();
    if (this.last && this.last.days === days && now - this.last.at < KEEP_MS)
      return this.last.answer;
    const from = localDayStart(now, days - 1);
    let rows: { turn_id: string; row: string }[] = [];
    try {
      rows = this.db.all<{ turn_id: string; row: string }>(
        'SELECT turn_id, row FROM wrapped_turns WHERE ended_at >= ? ORDER BY ended_at DESC LIMIT ?',
        [from, MODULES_TURN_CAP + 1],
      );
    } catch {
      // no archive table: the Run history alone speaks
    }
    const cut = rows.length > MODULES_TURN_CAP;
    const turns: ArchiveTurn[] = [];
    for (const r of cut ? rows.slice(0, MODULES_TURN_CAP) : rows) {
      const row = parseArchived(r.row);
      if (!row) continue;
      turns.push({
        agentId: row.agentId,
        turnId: r.turn_id,
        agentName: row.agentName,
        roomId: row.roomId,
        terminal: row.terminal,
        startedAt: row.startedAt,
        ...(row.endedAt !== undefined ? { endedAt: row.endedAt } : {}),
        outcome: row.outcome,
        durationMs: row.durationMs,
        ...(row.usage ? { usage: row.usage } : {}),
        testRuns: row.testRuns,
        failedTestRuns: row.failedTestRuns,
        files: row.files.length,
        ...(row.engine ? { engine: row.engine } : {}),
        ...(row.model ? { model: row.model } : {}),
        ...(row.facts ? { facts: row.facts } : {}),
      });
    }
    const answer: ModulesTurnsAnswer = { turns, cut };
    this.last = { days, at: now, answer };
    return answer;
  }
}
