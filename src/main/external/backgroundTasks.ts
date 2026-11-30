import { open, stat } from 'node:fs/promises';

export const BACKGROUND_WINDOW = 8 * 1024 * 1024;
const MAX_READ = 8 * 1024 * 1024;
export const BACKGROUND_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const MAX_TRACKED = 200;
export const MAX_BACKGROUND_SHOWN = 8;
const MAX_LINE = 2 * 1024 * 1024;

export interface BackgroundTask {
  id: string;
  description: string;
  // When the transcript line that started it was written (ms since epoch).
  startedAt: number;
  taskId: string | null;
}

interface Tracked extends BackgroundTask {
  finished: boolean;
}

export interface BackgroundScan {
  // Bytes already read (always a line boundary).
  offset: number;
  tasks: Map<string, Tracked>;
  /** CLI task id -> tool call id */
  byTaskId: Map<string, string>;
}

export const newBackgroundScan = (): BackgroundScan => ({
  offset: 0,
  tasks: new Map(),
  byTaskId: new Map(),
});

const asRecord = (v: unknown): Record<string, unknown> | undefined =>
  typeof v === 'object' && v !== null && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : undefined;
const asString = (v: unknown): string | undefined =>
  typeof v === 'string' && v.trim() !== '' ? v : undefined;
const clip = (text: string, max: number) =>
  text.length > max ? text.slice(0, max - 1).trimEnd() + '…' : text;

const SHELL_TOOLS = new Set(['Bash', 'PowerShell']);
const STOP_TOOLS = new Set(['TaskStop', 'KillShell', 'KillBash']);
const TASK_ID = /Command running in background with ID:\s*([A-Za-z0-9_-]+)/;

function resultText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content
    .map((b) => asString(asRecord(b)?.text) ?? '')
    .join('\n')
    .slice(0, 4000);
}

export function completionsIn(text: string): { taskId?: string; toolUseId?: string }[] {
  const out: { taskId?: string; toolUseId?: string }[] = [];
  let from = 0;
  for (;;) {
    const open = text.indexOf('<task-notification>', from);
    if (open < 0) break;
    const end = text.indexOf('</task-notification>', open);
    const body = text.slice(open, end < 0 ? undefined : end);
    from = end < 0 ? text.length : end + 1;
    if (!/<status>[^<]+<\/status>/.test(body)) continue;
    const taskId = body.match(/<task-id>([^<]+)<\/task-id>/)?.[1]?.trim();
    const toolUseId = body.match(/<tool-use-id>([^<]+)<\/tool-use-id>/)?.[1]?.trim();
    if (taskId || toolUseId) {
      out.push({
        ...(taskId !== undefined ? { taskId } : {}),
        ...(toolUseId !== undefined ? { toolUseId } : {}),
      });
    }
  }
  return out;
}

function finish(scan: BackgroundScan, found: { taskId?: string; toolUseId?: string }): void {
  const id = found.toolUseId ?? (found.taskId ? scan.byTaskId.get(found.taskId) : undefined);
  const task = id !== undefined ? scan.tasks.get(id) : undefined;
  if (task) task.finished = true;
}

function awaitingResult(scan: BackgroundScan, line: string): boolean {
  if (!line.includes('tool_result')) return false;
  for (const t of scan.tasks.values()) {
    if (t.taskId === null && !t.finished && line.includes(t.id)) return true;
  }
  return false;
}

export function pushBackgroundLines(
  scan: BackgroundScan,
  lines: readonly string[],
  sidechain = false,
): void {
  for (const line of lines) {
    // Cheap filter first: most lines are about neither
    const interesting =
      line.includes('run_in_background') ||
      line.includes('task-notification') ||
      line.includes('Command running in background') ||
      line.includes('TaskStop') ||
      line.includes('KillShell') ||
      line.includes('KillBash') ||
      awaitingResult(scan, line);
    if (!interesting || line.length > MAX_LINE) continue;
    let o: Record<string, unknown> | undefined;
    try {
      o = asRecord(JSON.parse(line));
    } catch {
      continue;
    }
    if (!o) continue;
    if (o.isSidechain === true && !sidechain) continue; // the lead's own list leaves helpers' lines out
    const stamp = typeof o.timestamp === 'string' ? Date.parse(o.timestamp) : NaN;

    // task-notification text can be anywhere: a user line, a queue-operation, an attachment
    if (line.includes('task-notification')) {
      for (const text of notificationTexts(o)) {
        for (const done of completionsIn(text)) finish(scan, done);
      }
    }

    const message = asRecord(o.message);
    const content = message?.content;
    if (!Array.isArray(content)) continue;
    for (const raw of content) {
      const block = asRecord(raw);
      if (!block) continue;
      if (block.type === 'tool_use') {
        const name = asString(block.name) ?? '';
        const id = asString(block.id);
        const input = asRecord(block.input) ?? {};
        if (id && SHELL_TOOLS.has(name) && input.run_in_background === true) {
          const description =
            asString(input.description) ??
            (asString(input.command) ?? 'Background command')
              .split(/\r?\n/)
              .find((l) => l.trim() !== '')
              ?.trim() ??
            'Background command';
          scan.tasks.set(id, {
            id,
            description: clip(description, 160),
            startedAt: Number.isFinite(stamp) ? stamp : 0,
            taskId: null,
            finished: false,
          });
        } else if (STOP_TOOLS.has(name)) {
          const stopped = asString(input.task_id) ?? asString(input.shell_id);
          if (stopped) finish(scan, { taskId: stopped });
        }
      } else if (block.type === 'tool_result') {
        const useId = asString(block.tool_use_id);
        const task = useId !== undefined ? scan.tasks.get(useId) : undefined;
        if (!task) continue;
        const match = resultText(block.content).match(TASK_ID);
        if (match?.[1]) {
          task.taskId = match[1];
          scan.byTaskId.set(match[1], task.id);
        } else if (block.is_error === true) {
          task.finished = true; // it never started
        }
      }
    }
  }
  // bounded memory: forget the oldest beyond MAX_TRACKED
  while (scan.tasks.size > MAX_TRACKED) {
    const oldest = scan.tasks.keys().next().value;
    if (oldest === undefined) break;
    const gone = scan.tasks.get(oldest);
    if (gone?.taskId) scan.byTaskId.delete(gone.taskId);
    scan.tasks.delete(oldest);
  }
}

function notificationTexts(o: Record<string, unknown>): string[] {
  const out: string[] = [];
  const take = (v: unknown) => {
    if (typeof v === 'string' && v.includes('task-notification')) out.push(v);
  };
  take(o.content);
  const attachment = asRecord(o.attachment);
  take(attachment?.prompt);
  const content = asRecord(o.message)?.content;
  take(content);
  if (Array.isArray(content)) {
    for (const b of content) {
      take(asRecord(b)?.text);
      take(asRecord(b)?.content);
    }
  }
  return out;
}

export function runningTasks(
  scan: BackgroundScan,
  now: number,
  limit = MAX_BACKGROUND_SHOWN,
): BackgroundTask[] {
  return [...scan.tasks.values()]
    .filter((t) => !t.finished && (t.startedAt === 0 || now - t.startedAt < BACKGROUND_MAX_AGE_MS))
    .sort((a, b) => b.startedAt - a.startedAt)
    .slice(0, limit)
    .map(({ id, description, startedAt, taskId }) => ({ id, description, startedAt, taskId }));
}

const scans = new Map<string, BackgroundScan>();
export const MAX_SCANS = 128;

export function hasCachedScan(path: string): boolean {
  return scans.has(path);
}

export async function readBackgroundTasks(
  path: string,
  now: number,
  limit = MAX_BACKGROUND_SHOWN,
  // True for a subagent's own transcript (its lines are sidechain lines).
  sidechain = false,
): Promise<BackgroundTask[]> {
  try {
    const size = (await stat(path)).size;
    let scan = scans.get(path);
    if (scan) {
      // Least recently USED goes first
      scans.delete(path);
      scans.set(path, scan);
    }
    if (!scan || size < scan.offset) {
      scan = newBackgroundScan();
      scan.offset = Math.max(0, size - BACKGROUND_WINDOW);
      if (scan.offset > 0) scan.offset = -scan.offset; // negative: still have to skip to a line start
      scans.set(path, scan);
      while (scans.size > MAX_SCANS) {
        const first = scans.keys().next().value;
        if (first === undefined || first === path) break;
        scans.delete(first);
      }
    }
    await advance(path, scan, size, sidechain);
    return runningTasks(scan, now, limit);
  } catch {
    return [];
  }
}

async function advance(
  path: string,
  scan: BackgroundScan,
  size: number,
  sidechain: boolean,
): Promise<void> {
  const skipFirst = scan.offset < 0;
  const start = Math.abs(scan.offset);
  if (size <= start) return;
  const length = Math.min(size - start, MAX_READ);
  const handle = await open(path, 'r');
  let buffer: Buffer;
  try {
    buffer = Buffer.alloc(length);
    let read = 0;
    while (read < length) {
      const { bytesRead } = await handle.read(buffer, read, length - read, start + read);
      if (bytesRead === 0) break;
      read += bytesRead;
    }
    buffer = buffer.subarray(0, read);
  } finally {
    await handle.close();
  }
  // only whole lines: stop at the last newline; a window that starts mid-line drops its first,
  // partial line
  const lastNewline = buffer.lastIndexOf(0x0a);
  if (lastNewline < 0) {
    if (!skipFirst && length >= MAX_READ) scan.offset = start + length; // one enormous line: skip it
    return;
  }
  let text = buffer.subarray(0, lastNewline).toString('utf8');
  if (skipFirst) {
    const cut = text.indexOf('\n');
    text = cut < 0 ? '' : text.slice(cut + 1);
  }
  scan.offset = start + lastNewline + 1;
  pushBackgroundLines(scan, text.split('\n'), sidechain);
}
