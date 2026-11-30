// IPC of the history export

import type { RunTurn } from '../runRecord';
import { readPng } from '../wrapped/image';
import { dayKey } from './format';
import { slug } from './text';

export const HISTORY_EXPORT_IPC = {
  read: 'history-export:read',
  save: 'history-export:save',
  copyText: 'history-export:copy-text',
} as const;

export type ExportFormat = 'png' | 'mmd' | 'md' | 'html';

export const EXPORT_FORMATS: readonly {
  id: ExportFormat;
  label: string;
  ext: string;
  filter: string;
  hint: string;
}[] = [
  {
    id: 'png',
    label: 'Flowchart PNG',
    ext: 'png',
    filter: 'PNG image',
    hint: 'A picture to paste into a doc or a pull request',
  },
  {
    id: 'mmd',
    label: 'Mermaid .mmd',
    ext: 'mmd',
    filter: 'Mermaid diagram',
    hint: 'The flowchart as text, for GitHub, Notion or Mermaid Live',
  },
  {
    id: 'md',
    label: 'Markdown .md',
    ext: 'md',
    filter: 'Markdown',
    hint: 'A report that reads well on GitHub, with the flowchart in it',
  },
  {
    id: 'html',
    label: 'HTML .html',
    ext: 'html',
    filter: 'Web page',
    hint: 'One file that opens offline in any browser',
  },
];

export const extOf = (format: ExportFormat): string =>
  EXPORT_FORMATS.find((f) => f.id === format)?.ext ?? format;

export const isTextFormat = (format: ExportFormat): boolean => format !== 'png';

export interface ExportReadRequest {
  scope: 'turn' | 'agent' | 'project';
  agentId?: string;
  turnId?: string;
  roomId?: string | null;
  from?: number;
}

export interface ExportReadResult {
  turns: RunTurn[];
  /** How many turns matched in all */
  total: number;
}

export const MAX_READ_TURNS = 100;

const str = (v: unknown, max = 200): string | undefined =>
  typeof v === 'string' && v.length > 0 && v.length <= max ? v : undefined;
const time = (v: unknown): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 && v < 8.64e15 ? v : undefined;

export function parseReadRequest(raw: unknown): ExportReadRequest | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const o = raw as Record<string, unknown>;
  if (o['scope'] !== 'turn' && o['scope'] !== 'agent' && o['scope'] !== 'project') return null;
  const from = time(o['from']);
  const base = { scope: o['scope'], ...(from !== undefined ? { from } : {}) } as ExportReadRequest;
  if (o['scope'] === 'turn') {
    const agentId = str(o['agentId']);
    const turnId = str(o['turnId']);
    return agentId && turnId ? { ...base, agentId, turnId } : null;
  }
  if (o['scope'] === 'agent') {
    const agentId = str(o['agentId']);
    return agentId ? { ...base, agentId } : null;
  }
  return { ...base, roomId: str(o['roomId'], 64) ?? null };
}

export interface ExportSaveInput {
  format: ExportFormat;
  fileName: string;
  data: Uint8Array | string;
}

export type ExportSaveResult =
  { ok: true; path: string } | { ok: false; code: 'cancelled' | 'bad_data' | 'write_failed' };

export interface ExportCopyInput {
  text: string;
}
export type ExportCopyResult = { ok: true } | { ok: false; code: 'bad_text' | 'unavailable' };

export const MAX_TEXT_CHARS = 4_000_000;

export interface CheckedSave {
  format: ExportFormat;
  fileName: string;
  data: Uint8Array | string;
}

export function checkSave(raw: unknown): CheckedSave | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const o = raw as Record<string, unknown>;
  const format = EXPORT_FORMATS.find((f) => f.id === o['format'])?.id;
  if (!format) return null;
  const fileName = exportFileName(o['fileName'], format);
  if (format === 'png') {
    return readPng(o['data']) !== null ? { format, fileName, data: o['data'] as Uint8Array } : null;
  }
  const data = o['data'];
  if (typeof data !== 'string' || data.length === 0 || data.length > MAX_TEXT_CHARS) return null;
  return { format, fileName, data };
}

export function checkCopy(raw: unknown): string | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const text = (raw as Record<string, unknown>)['text'];
  return typeof text === 'string' && text.length > 0 && text.length <= MAX_TEXT_CHARS ? text : null;
}

export function exportFileName(name: unknown, format: ExportFormat): string {
  const ext = extOf(format);
  const base = typeof name === 'string' ? (name.split(/[\\/]/).pop() ?? '') : '';
  const clean = slug(base.replace(/\.[A-Za-z0-9]{1,5}$/, ''), 80);
  return `${clean === '' ? 'crew-history' : clean}.${ext}`;
}

// The path to write: what the user picked, with the format's ending added when it has none of its
// own
export function exportPath(picked: string, format: ExportFormat): string {
  const ext = `.${extOf(format)}`;
  return picked.toLowerCase().endsWith(ext) ? picked : `${picked}${ext}`;
}

export function suggestedName(
  name: string,
  scope: 'turn' | 'agent' | 'project',
  ts: number,
): string {
  const kind = scope === 'turn' ? 'run' : 'history';
  const part = slug(name, 36);
  return `crew-${kind}${part ? `-${part}` : ''}-${dayKey(ts)}`;
}

export interface HistoryExportApi {
  read(request: ExportReadRequest): Promise<ExportReadResult>;
  /** Save the file where the user picks (a native Save dialog). Only from the Save button. */
  save(input: ExportSaveInput): Promise<ExportSaveResult>;
  /** Put Markdown or Mermaid text on the clipboard. Only from the Copy button. */
  copyText(input: ExportCopyInput): Promise<ExportCopyResult>;
}
