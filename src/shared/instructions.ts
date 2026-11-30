// One file the CLI loaded as instructions.
export interface InstructionsRead {
  path: string;
  // User, Project, Local or Managed (the CLI's memory type), cut to a short word.
  memory: string;
  reason: string;
}

const clip = (value: unknown, max: number): string =>
  typeof value === 'string'
    ? value
        .split('')
        .map((ch) => (ch.charCodeAt(0) < 32 ? ' ' : ch))
        .join('')
        .trim()
        .slice(0, max)
    : '';

export function parseInstructionsLoaded(input: unknown): InstructionsRead | null {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return null;
  const o = input as Record<string, unknown>;
  if (o.hook_event_name !== undefined && o.hook_event_name !== 'InstructionsLoaded') return null;
  const path = clip(o.file_path, 1000);
  if (path === '') return null;
  return { path, memory: clip(o.memory_type, 20), reason: clip(o.load_reason, 30) };
}

export function instructionFileName(path: string): string {
  const parts = path.split(/[\\/]+/).filter((p) => p !== '');
  return parts.at(-1) ?? path;
}

export const MAX_INSTRUCTION_FILES = 12;

export interface InstructionsState {
  turnId: string;
  ts: number;
  files: InstructionsRead[];
}

export function withInstructionsRead(
  state: InstructionsState | undefined,
  turnId: string,
  ts: number,
  read: InstructionsRead,
): InstructionsState {
  const files = state && state.turnId === turnId ? state.files : [];
  if (files.some((f) => f.path === read.path)) return { turnId, ts, files };
  return { turnId, ts, files: [...files, read].slice(0, MAX_INSTRUCTION_FILES) };
}

export function instructionsBadgeText(files: readonly InstructionsRead[]): string {
  const first = files[0];
  if (!first) return '';
  const name = instructionFileName(first.path);
  return files.length === 1 ? `Read ${name}` : `Read ${name} and ${files.length - 1} more`;
}

// An agent's report stays on the corkboard this long (it is about the latest turn
export const CORK_TAG_MS = 60 * 60 * 1000;

export function corkboardTag(
  agents: readonly { config: { name: string }; instructions?: InstructionsState }[],
  now: number = Date.now(),
): string | null {
  const readers = agents
    .filter((a) => a.instructions && a.instructions.files.length > 0)
    .filter((a) => now - (a.instructions?.ts ?? 0) < CORK_TAG_MS)
    .sort((a, b) => (b.instructions?.ts ?? 0) - (a.instructions?.ts ?? 0));
  const newest = readers[0];
  if (!newest?.instructions) return null;
  const file = instructionFileName(newest.instructions.files[0]?.path ?? '');
  const who =
    readers.length === 1
      ? newest.config.name
      : `${newest.config.name} and ${readers.length - 1} more`;
  return `${who} read ${file}`;
}
