// What an approval card shows beyond its one-line target

import { redact } from '../logging/redact';

/** the most characters of `detail` a request carries, with the note that says how much was left out */
export const DETAIL_MAX = 6000;
const PART_MAX = 2400;

const EDIT_TOOLS = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit']);
const KNOWN_TOOLS = new Set([
  'Read',
  'Glob',
  'Grep',
  'LS',
  'NotebookRead',
  'TodoWrite',
  'Bash',
  'PowerShell',
  'WebFetch',
  'WebSearch',
  'Agent',
  'Task',
]);

const asRecord = (v: unknown): Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
const text = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);
const count = (n: number): string => n.toLocaleString('en-US');

export function clipDetail(value: string, max: number = PART_MAX): string {
  if (value.length <= max) return value;
  const rest = value.length - max;
  return `${value.slice(0, max).trimEnd()}\n… ${count(rest)} more characters not shown`;
}

function editParts(oldText: string, newText: string, all: boolean): string {
  const head = all ? 'Replace every match of' : 'Replace';
  return `${head}\n${clipDetail(oldText)}\n\nwith\n${clipDetail(newText)}`;
}

function editDetail(tool: string, input: Record<string, unknown>): string | undefined {
  if (tool === 'Write') {
    const content = text(input.content);
    if (content === undefined) return undefined;
    if (content === '') return 'An empty file';
    return `Writes ${count(content.length)} ${content.length === 1 ? 'character' : 'characters'}:\n${clipDetail(content)}`;
  }
  if (tool === 'Edit') {
    const oldText = text(input.old_string);
    const newText = text(input.new_string);
    if (oldText === undefined || newText === undefined) return undefined;
    return editParts(oldText, newText, input.replace_all === true);
  }
  if (tool === 'MultiEdit') {
    const edits = Array.isArray(input.edits) ? input.edits.map(asRecord) : [];
    if (edits.length === 0) return undefined;
    const shown = edits.slice(0, 5).map((edit, i) => {
      const part = editParts(
        text(edit.old_string) ?? '',
        text(edit.new_string) ?? '',
        edit.replace_all === true,
      );
      return edits.length > 1 ? `Change ${i + 1} of ${edits.length}\n${part}` : part;
    });
    const more =
      edits.length > shown.length
        ? `\n\n… ${edits.length - shown.length} more changes not shown`
        : '';
    return shown.join('\n\n') + more;
  }
  // NotebookEdit: a cell's new source, or the cell that goes
  const mode = text(input.edit_mode) ?? 'replace';
  const where =
    text(input.cell_id) ??
    (typeof input.cell_number === 'number' ? `number ${input.cell_number}` : 'a cell');
  const source = text(input.new_source);
  const head =
    `${mode === 'insert' ? 'Insert' : mode === 'delete' ? 'Delete' : 'Replace'} ${text(input.cell_type) ?? ''} cell ${where}`
      .replace(/\s+/g, ' ')
      .trim();
  return source === undefined || mode === 'delete' ? head : `${head}:\n${clipDetail(source)}`;
}

function unknownDetail(input: Record<string, unknown>): string | undefined {
  const keys = Object.keys(input);
  if (keys.length === 0) return 'It sent no details.';
  let json: string;
  try {
    json = JSON.stringify(input, null, 2);
  } catch {
    return undefined;
  }
  return clipDetail(json, DETAIL_MAX);
}

export function approvalDetail(tool: string, toolInput: unknown): string | undefined {
  try {
    const input = asRecord(toolInput);
    let detail: string | undefined;
    if (EDIT_TOOLS.has(tool)) detail = editDetail(tool, input);
    else if (!KNOWN_TOOLS.has(tool)) detail = unknownDetail(input);
    if (detail === undefined || detail === '') return undefined;
    return clipDetail(redact(detail), DETAIL_MAX);
  } catch {
    return undefined;
  }
}
