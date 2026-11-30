import type {
  AgentEventPayloads,
  AgentEventType,
  TodoItem,
  TodoStatus,
  TokenUsage,
  ToolKind,
} from '@shared/events';
import { outputTail, relativeToWorkspace, toolKind, toolTarget } from '../cli/streamParser';

export type EngineEvent = {
  [K in AgentEventType]: { type: K; payload: AgentEventPayloads[K] };
}[AgentEventType];

export const asRecord = (v: unknown): Record<string, unknown> | null =>
  typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
export const asString = (v: unknown): string | undefined =>
  typeof v === 'string' && v !== '' ? v : undefined;
export const asNumber = (v: unknown): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) ? v : undefined;
export const clip = (text: string, max: number): string =>
  text.length > max ? text.slice(0, max - 1) + '…' : text;

export const MAX_LINE = 2 * 1024 * 1024;
export const MAX_MESSAGE = 20_000;
const MAX_TARGET = 500;
const MAX_TODO = 200;
const MAX_TODOS = 60;

export function parseJsonLine(line: string): Record<string, unknown> | null {
  const text = line.trim();
  if (text === '' || text.length > MAX_LINE || text[0] !== '{') return null;
  try {
    return asRecord(JSON.parse(text));
  } catch {
    return null;
  }
}

export class LineBuffer {
  private rest = '';
  push(chunk: string): string[] {
    const text = this.rest + chunk;
    const lines = text.split(/\r?\n/);
    this.rest = lines.pop() ?? '';
    if (this.rest.length > MAX_LINE) this.rest = ''; // a runaway line is dropped
    return lines;
  }
  // What is left at the end of the stream (a last line without a newline).
  flush(): string[] {
    const rest = this.rest;
    this.rest = '';
    return rest.trim() === '' ? [] : [rest];
  }
}

export function unwrapShell(command: string | readonly string[]): {
  tool: 'Bash' | 'PowerShell';
  command: string;
} {
  const argv = typeof command === 'string' ? null : [...command];
  if (argv && argv.length >= 3) {
    const exe = (argv[0] ?? '').replace(/\\/g, '/').split('/').pop()?.toLowerCase() ?? '';
    const flag = (argv[1] ?? '').toLowerCase();
    if (/^(bash|sh|zsh)(\.exe)?$/.test(exe) && /^-l?c$|^-c$|^-lc$/.test(flag))
      return { tool: 'Bash', command: argv.slice(2).join(' ') };
    if (/^(powershell|pwsh)(\.exe)?$/.test(exe)) {
      const at = argv.findIndex((a) => /^-(command|c)$/i.test(a));
      if (at >= 0) return { tool: 'PowerShell', command: argv.slice(at + 1).join(' ') };
    }
    if (/^cmd(\.exe)?$/.test(exe) && /^\/c$/i.test(flag))
      return { tool: 'Bash', command: argv.slice(2).join(' ') };
  }
  const text = (argv ? argv.join(' ') : (command as string)).trim();
  const bash = /^(?:\S*[\\/])?(?:bash|sh|zsh)(?:\.exe)?\s+-l?c\s+(['"])([\s\S]*)\1$/i.exec(text);
  if (bash) return { tool: 'Bash', command: bash[2] ?? '' };
  const ps =
    /^"?(?:[^"]*[\\/])?(?:powershell|pwsh)(?:\.exe)?"?\s+(?:-\w+\s+)*-(?:Command|c)\s+(['"]?)([\s\S]*)\1$/i.exec(
      text,
    );
  if (ps) return { tool: 'PowerShell', command: ps[2] ?? '' };
  return { tool: 'Bash', command: text };
}

export function patchFiles(patch: string): { path: string; kind: 'add' | 'update' | 'delete' }[] {
  const out: { path: string; kind: 'add' | 'update' | 'delete' }[] = [];
  const re = /^\*\*\* (Add|Update|Delete) File: (.+)$|^\*\*\* Move to: (.+)$/gm;
  for (let m = re.exec(patch); m; m = re.exec(patch)) {
    const path = (m[2] ?? m[3] ?? '').trim();
    if (path === '') continue;
    const kind = m[1] === 'Add' ? 'add' : m[1] === 'Delete' ? 'delete' : 'update';
    if (!out.some((f) => f.path === path)) out.push({ path, kind });
  }
  return out.slice(0, 50);
}

export interface CrewTool {
  tool: string;
  kind: ToolKind;
  target?: string;
  reads: string[];
  writes: string[];
  command?: string;
}

const GEMINI_TOOL_NAMES: Record<string, string> = {
  read_file: 'Read',
  read_many_files: 'Read',
  write_file: 'Write',
  replace: 'Edit',
  edit: 'Edit',
  run_shell_command: 'Bash',
  glob: 'Glob',
  search_file_content: 'Grep',
  grep: 'Grep',
  list_directory: 'LS',
  web_fetch: 'WebFetch',
  google_web_search: 'WebSearch',
  write_todos: 'TodoWrite',
};

const rel = (path: string, workspace: string) => relativeToWorkspace(path, workspace);

// A Gemini tool call (`tool_use` in the stream, a `toolCalls` entry in the transcript) in Crew's
// words.
export function geminiTool(
  name: string,
  params: Record<string, unknown>,
  workspace: string,
): CrewTool {
  const mapped = GEMINI_TOOL_NAMES[name];
  if (!mapped) return { tool: name, kind: 'other', reads: [], writes: [] };
  const file =
    asString(params.file_path) ?? asString(params.absolute_path) ?? asString(params.path);
  const input: Record<string, unknown> = {
    ...(file !== undefined ? { file_path: file, path: file } : {}),
    ...(asString(params.command) !== undefined ? { command: params.command } : {}),
    ...(asString(params.pattern) !== undefined ? { pattern: params.pattern } : {}),
    ...(asString(params.url) !== undefined ? { url: params.url } : {}),
    ...(asString(params.query) !== undefined ? { query: params.query } : {}),
  };
  if (mapped === 'WebFetch' && input.url === undefined) {
    const url = /https?:\/\/\S+/.exec(asString(params.prompt) ?? '')?.[0];
    if (url) input.url = url;
  }
  const target = toolTarget(mapped, input, workspace);
  const paths = Array.isArray(params.paths)
    ? params.paths.filter((p): p is string => typeof p === 'string')
    : [];
  return {
    tool: mapped,
    kind: toolKind(mapped),
    ...(target !== undefined
      ? { target }
      : paths.length > 0
        ? { target: clip(paths.join(', '), MAX_TARGET) }
        : {}),
    reads:
      mapped === 'Read'
        ? file
          ? [rel(file, workspace)]
          : paths.map((p) => rel(p, workspace))
        : [],
    writes: (mapped === 'Write' || mapped === 'Edit') && file ? [rel(file, workspace)] : [],
    ...(mapped === 'Bash' && asString(params.command) !== undefined
      ? { command: asString(params.command) as string }
      : {}),
  };
}

export function codexCommand(command: string | readonly string[]): CrewTool {
  const plain = unwrapShell(command);
  const shown = clip(plain.command.replace(/\s+/g, ' ').trim(), MAX_TARGET);
  return {
    tool: plain.tool,
    kind: 'command',
    ...(shown ? { target: shown } : {}),
    reads: [],
    writes: [],
    command: plain.command,
  };
}

export function codexFileChange(
  changes: readonly { path: string; kind: string }[],
  workspace: string,
): CrewTool {
  const paths = changes.map((c) => rel(c.path, workspace));
  const allNew = changes.length > 0 && changes.every((c) => c.kind === 'add');
  return {
    tool: allNew ? 'Write' : 'Edit',
    kind: 'edit',
    ...(paths.length > 0
      ? {
          target: clip(
            paths.length === 1 ? (paths[0] ?? '') : `${paths[0]} +${paths.length - 1}`,
            MAX_TARGET,
          ),
        }
      : {}),
    reads: [],
    writes: paths,
  };
}

const STATUS: Record<string, TodoStatus> = {
  pending: 'pending',
  in_progress: 'in_progress',
  inprogress: 'in_progress',
  completed: 'completed',
  done: 'completed',
  cancelled: 'completed',
};

export function todosFrom(list: unknown): TodoItem[] {
  if (!Array.isArray(list)) return [];
  const out: TodoItem[] = [];
  for (const raw of list) {
    const entry = asRecord(raw);
    if (!entry) continue;
    const content =
      asString(entry.text) ??
      asString(entry.step) ??
      asString(entry.description) ??
      asString(entry.content);
    if (content === undefined) continue;
    const status =
      entry.completed === true
        ? 'completed'
        : (STATUS[(asString(entry.status) ?? '').toLowerCase()] ?? 'pending');
    out.push({ content: clip(content, MAX_TODO), status });
  }
  return out.slice(0, MAX_TODOS);
}

export function codexUsage(usage: unknown): TokenUsage | undefined {
  const u = asRecord(usage);
  if (!u) return undefined;
  const input = asNumber(u.input_tokens);
  const output = asNumber(u.output_tokens);
  if (input === undefined && output === undefined) return undefined;
  const cached = asNumber(u.cached_input_tokens) ?? 0;
  const write = asNumber(u.cache_write_input_tokens) ?? 0;
  return {
    input: Math.max(0, (input ?? 0) - cached - write),
    cacheRead: cached,
    cacheWrite: write,
    output: (output ?? 0) + 0,
  };
}

export function geminiStatsUsage(stats: unknown): TokenUsage | undefined {
  const s = asRecord(stats);
  if (!s) return undefined;
  const total = asNumber(s.input_tokens);
  const output = asNumber(s.output_tokens);
  if (total === undefined && output === undefined) return undefined;
  const cached = asNumber(s.cached) ?? 0;
  const fresh = asNumber(s.input) ?? Math.max(0, (total ?? 0) - cached);
  return { input: fresh, cacheRead: cached, cacheWrite: 0, output: output ?? 0 };
}

export function geminiMessageUsage(tokens: unknown): TokenUsage | undefined {
  const t = asRecord(tokens);
  if (!t) return undefined;
  const input = asNumber(t.input);
  const output = asNumber(t.output);
  if (input === undefined && output === undefined) return undefined;
  const cached = asNumber(t.cached) ?? 0;
  return {
    input: Math.max(0, (input ?? 0) - cached) + (asNumber(t.tool) ?? 0),
    cacheRead: cached,
    cacheWrite: 0,
    output: (output ?? 0) + (asNumber(t.thoughts) ?? 0),
  };
}

export function addUsage(
  a: TokenUsage | undefined,
  b: TokenUsage | undefined,
): TokenUsage | undefined {
  if (!a) return b;
  if (!b) return a;
  return {
    input: a.input + b.input,
    cacheRead: a.cacheRead + b.cacheRead,
    cacheWrite: a.cacheWrite + b.cacheWrite,
    output: a.output + b.output,
  };
}

// The larger of each counter (a message's tokens as they grow: never counted twice, never counted
// down)
export function maxUsage(a: TokenUsage, b: TokenUsage): TokenUsage {
  return {
    input: Math.max(a.input, b.input),
    cacheRead: Math.max(a.cacheRead, b.cacheRead),
    cacheWrite: Math.max(a.cacheWrite, b.cacheWrite),
    output: Math.max(a.output, b.output),
  };
}

export function subtractUsage(b: TokenUsage, a: TokenUsage | undefined): TokenUsage {
  if (!a) return b;
  return {
    input: Math.max(0, b.input - a.input),
    cacheRead: Math.max(0, b.cacheRead - a.cacheRead),
    cacheWrite: Math.max(0, b.cacheWrite - a.cacheWrite),
    output: Math.max(0, b.output - a.output),
  };
}

export function contentText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => (typeof part === 'string' ? part : (asString(asRecord(part)?.text) ?? '')))
      .filter((t) => t !== '')
      .join('\n');
  }
  const single = asRecord(content);
  return single ? (asString(single.text) ?? '') : '';
}

export { outputTail };
