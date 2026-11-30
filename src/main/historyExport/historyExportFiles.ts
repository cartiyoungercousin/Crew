// what main decides for the history export, tested without Electron

import {
  MAX_READ_TURNS,
  checkCopy,
  checkSave,
  exportPath,
  parseReadRequest,
  type ExportCopyResult,
  type ExportFormat,
  type ExportReadResult,
  type ExportSaveResult,
} from '@shared/historyExport/ipc';
import type { RunTurn, TurnSummary } from '@shared/runRecord';
import type { RunQuery } from '@shared/runSearch';

export interface ExportRuns {
  list(query: RunQuery): TurnSummary[];
  get(agentId: string, turnId: string): RunTurn | null;
}

const EMPTY: ExportReadResult = { turns: [], total: 0 };

export function readExportTurns(runs: ExportRuns | null, raw: unknown): ExportReadResult {
  const request = parseReadRequest(raw);
  if (!runs || !request) return EMPTY;
  if (request.scope === 'turn') {
    const turn =
      request.agentId && request.turnId ? runs.get(request.agentId, request.turnId) : null;
    return turn ? { turns: [turn], total: 1 } : EMPTY;
  }
  const query: RunQuery = {
    ...(request.scope === 'agent' && request.agentId ? { agentId: request.agentId } : {}),
    ...(request.scope === 'project' && request.roomId ? { roomId: request.roomId } : {}),
    ...(request.from !== undefined ? { from: request.from } : {}),
    limit: 400,
  };
  const rows = runs.list(query);
  const turns: RunTurn[] = [];
  for (const row of rows.slice(0, MAX_READ_TURNS)) {
    const turn = runs.get(row.agentId, row.turnId);
    if (turn) turns.push(turn);
  }
  return { turns, total: rows.length };
}

export interface SaveDeps {
  choosePath(suggestedName: string, format: ExportFormat): Promise<string | null>;
  write(path: string, data: Uint8Array | string): void;
}

export interface CopyDeps {
  writeText(text: string): void | Promise<void>;
}

export async function saveExportFile(deps: SaveDeps, raw: unknown): Promise<ExportSaveResult> {
  const checked = checkSave(raw);
  if (!checked) return { ok: false, code: 'bad_data' };
  const picked = await deps.choosePath(checked.fileName, checked.format);
  if (picked === null || picked.trim() === '') return { ok: false, code: 'cancelled' };
  const path = exportPath(picked, checked.format);
  try {
    deps.write(path, checked.data);
  } catch {
    return { ok: false, code: 'write_failed' };
  }
  return { ok: true, path };
}

export async function copyExportText(deps: CopyDeps, raw: unknown): Promise<ExportCopyResult> {
  const text = checkCopy(raw);
  if (text === null) return { ok: false, code: 'bad_text' };
  try {
    await deps.writeText(text);
    return { ok: true };
  } catch {
    return { ok: false, code: 'unavailable' };
  }
}
