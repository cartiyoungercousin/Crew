import type { AgentEventPayloads, TodoItem, TodoStatus } from '@shared/events';
import { isTestCommand } from '@shared/testCommand';
import { resetsAtToMs } from '@shared/usageLimit';

export type TranscriptEventType =
  | 'message_delta'
  | 'message_done'
  | 'todos_update'
  | 'tool_output'
  | 'model_info'
  | 'context_usage'
  | 'compaction'
  | 'usage_limit'
  | 'test_result'
  | 'turn_usage';

// an event without its envelope (the manager adds agentId / turnId).
export type TranscriptEvent = {
  [K in TranscriptEventType]: { type: K; payload: AgentEventPayloads[K] };
}[TranscriptEventType];

export const MAX_OUTPUT_TAIL = 4096;
export const MAX_MESSAGE_LENGTH = 20_000;
// A line longer than this is skipped without being parsed (a pasted file, an image).
export const MAX_LINE_BYTES = 8 * 1024 * 1024;
export const DEFAULT_CONTEXT_WINDOW = 200_000;
export const LARGE_CONTEXT_WINDOW = 1_000_000;

const MAX_TODO_LENGTH = 200;
const MAX_TODOS = 60;
const MAX_TOOLS_REMEMBERED = 300;
const MAX_UUIDS_REMEMBERED = 600;

export const MODEL_WINDOWS: readonly (readonly [RegExp, number])[] = [
  [/\[1m\]/i, LARGE_CONTEXT_WINDOW],
  [/^claude-/i, DEFAULT_CONTEXT_WINDOW],
];

export function contextWindowFor(model: string | null | undefined): number {
  if (typeof model === 'string') {
    for (const [pattern, window] of MODEL_WINDOWS) if (pattern.test(model)) return window;
  }
  return DEFAULT_CONTEXT_WINDOW;
}

const NO_OUTPUT_TOOLS = new Set([
  'TodoWrite',
  'TaskCreate',
  'TaskUpdate',
  'TaskGet',
  'TaskList',
  'Task',
  'Agent',
]);

const SHELL_TOOLS = new Set(['Bash', 'PowerShell']);
const HELPER_TOOLS = new Set(['Agent', 'Task']);

type TurnUsage = { input: number; cacheRead: number; cacheWrite: number; output: number };

const asRecord = (v: unknown): Record<string, unknown> | undefined =>
  typeof v === 'object' && v !== null && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : undefined;
const asString = (v: unknown): string | undefined =>
  typeof v === 'string' && v !== '' ? v : undefined;
const clip = (text: string, max: number) =>
  text.length > max ? text.slice(0, max - 1) + '…' : text;

const ANSI_ESCAPES = new RegExp(String.fromCharCode(27) + '\\[[0-9;?]*[ -/]*[@-~]', 'g');

export function outputTail(text: string): string {
  const clean = text.replace(ANSI_ESCAPES, '').replace(/\r\n/g, '\n').trimEnd();
  if (clean.length <= MAX_OUTPUT_TAIL) return clean;
  let tail = clean.slice(-MAX_OUTPUT_TAIL);
  const first = tail.charCodeAt(0);
  if (first >= 0xdc00 && first <= 0xdfff) tail = tail.slice(1); // do not start inside an emoji
  const newline = tail.indexOf('\n');
  // Start on a whole line when that costs little
  return newline >= 0 && newline < 200 ? tail.slice(newline + 1) : tail;
}

function resultText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((block) => asString(asRecord(block)?.text) ?? '')
      .filter(Boolean)
      .join('\n');
  }
  return '';
}

const TODO_STATUSES: readonly string[] = ['pending', 'in_progress', 'completed'];
const asTodoStatus = (v: unknown): TodoStatus | undefined =>
  typeof v === 'string' && TODO_STATUSES.includes(v) ? (v as TodoStatus) : undefined;

function todosFromTodoWrite(input: Record<string, unknown>): TodoItem[] {
  const list = Array.isArray(input.todos) ? input.todos : [];
  const items: TodoItem[] = [];
  for (const raw of list) {
    const entry = asRecord(raw);
    const content = asString(entry?.content) ?? asString(entry?.subject);
    if (!entry || content === undefined) continue;
    const activeForm = asString(entry.activeForm) ?? asString(entry.active_form);
    items.push({
      content: clip(content, MAX_TODO_LENGTH),
      status: asTodoStatus(entry.status) ?? 'pending',
      ...(activeForm !== undefined ? { activeForm: clip(activeForm, MAX_TODO_LENGTH) } : {}),
    });
  }
  return items.slice(0, MAX_TODOS);
}

function taskIdOf(input: Record<string, unknown>): string | undefined {
  for (const key of ['taskId', 'id', 'task_id']) {
    const v = input[key];
    if (typeof v === 'string' && v !== '') return v;
    if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  }
  return undefined;
}

function blankQuoted(command: string): string {
  return command.replace(/"(?:[^"\\]|\\.)*"|'[^']*'/g, (m) => ' '.repeat(m.length));
}

export function lastCommand(command: string): string {
  const blank = blankQuoted(command);
  let cut = 0;
  for (const m of blank.matchAll(/\|\||&&|[;|&\n]/g)) cut = m.index + m[0].length;
  return command.slice(cut).trim();
}

export function judgeTest(
  command: string,
  isError: boolean,
  text: string,
  toolUseResult: unknown,
): boolean | undefined {
  if (!isTestCommand(lastCommand(command))) return undefined;
  const extra = asRecord(toolUseResult);
  if (extra?.interrupted === true || extra?.backgroundTaskId !== undefined) return undefined;
  if (!isError) return true;
  const code = text.match(/^Exit code (\d+)/)?.[1];
  return code !== undefined && Number(code) !== 0 ? false : undefined;
}

export function limitOf(o: Record<string, unknown>): AgentEventPayloads['usage_limit'] | null {
  const info =
    asRecord(o.quotaLimits) ?? asRecord(asRecord(o.apiErrorParams)?.rate_limit_info) ?? undefined;
  const isLimit =
    info !== undefined || o.error === 'rate_limit' || o.apiError === 'usage_limit_reached';
  if (!isLimit) return null;
  const rawStatus = asString(info?.status);
  // Only a warning or a rejection is news; "allowed" is the normal case
  if (rawStatus === 'allowed') return null;
  const resetsAt = resetsAtToMs(info?.resetsAt);
  const limitType = asString(info?.rateLimitType);
  return {
    status: rawStatus === 'allowed_warning' ? 'warning' : 'rejected',
    ...(resetsAt !== undefined ? { resetsAt } : {}),
    ...(limitType !== undefined ? { limitType } : {}),
  };
}

interface RememberedTool {
  name: string;
  command?: string;
  target?: string;
}

const FILE_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit', 'Read', 'NotebookRead']);

export class TranscriptParser {
  private buffer = '';
  private discarding = false;
  private silent = false;

  private readonly tools = new Map<string, RememberedTool>();
  private readonly uuids = new Set<string>();
  private readonly pendingCreates = new Map<string, TodoItem>();
  private todoList: TodoItem[] = [];
  private todosKnown = false;
  private nextTaskId = 1;

  private turnUsage: TurnUsage = { input: 0, cacheRead: 0, cacheWrite: 0, output: 0 };
  private readonly turnReplies = new Map<string, TurnUsage>();

  private model: string | null = null;
  private used: number | null = null;
  private window = DEFAULT_CONTEXT_WINDOW;
  private largeWindow = false;
  private betaLarge = false;

  // ---- feeding

  push(chunk: string): TranscriptEvent[] {
    const out: TranscriptEvent[] = [];
    this.buffer += chunk;
    let start = 0;
    for (;;) {
      const newline = this.buffer.indexOf('\n', start);
      if (newline < 0) break;
      const line = this.buffer.slice(start, newline);
      start = newline + 1;
      if (this.discarding) {
        this.discarding = false; // this was the end of an oversized line
        continue;
      }
      for (const event of this.parseLine(line)) out.push(event);
    }
    this.buffer = this.buffer.slice(start);
    if (this.buffer.length > MAX_LINE_BYTES) {
      this.buffer = ''; // one enormous line: drop it, resume at the next newline
      this.discarding = true;
    }
    return out;
  }

  /** Forget a half-read line (the file was truncated or replaced). Keeps what was learned. */
  resetBuffer(): void {
    this.buffer = '';
    this.discarding = false;
  }

  seed(lines: readonly string[]): TranscriptEvent[] {
    this.silent = true;
    try {
      for (const line of lines) this.parseLine(line);
    } finally {
      this.silent = false;
    }
    const out: TranscriptEvent[] = [];
    if (this.todosKnown)
      out.push({ type: 'todos_update', payload: { todos: this.snapshotTodos() } });
    if (this.model !== null) out.push({ type: 'model_info', payload: { model: this.model } });
    if (this.used !== null) {
      out.push({ type: 'context_usage', payload: { used: this.used, window: this.window } });
    }
    return out;
  }

  // parse one complete line. Never throws.
  parseLine(line: string): TranscriptEvent[] {
    try {
      const text = line.endsWith('\r') ? line.slice(0, -1) : line;
      if (text.length < 2 || text.charCodeAt(0) !== 123 ) return [];
      // Big bookkeeping records (the full request, the tool schemas): nothing in them is needed
      if (text.startsWith('{"type":"api-request-blob"')) return [];
      if (text.startsWith('{"type":"api-request-shape"')) return [];
      const record = asRecord(JSON.parse(text));
      if (!record) return [];
      const out: TranscriptEvent[] = [];
      this.record(record, out);
      return this.silent ? [] : out;
    } catch {
      return [];
    }
  }

  // ---- records

  private record(o: Record<string, unknown>, out: TranscriptEvent[]): void {
    switch (o.type) {
      case 'assistant':
        if (o.isSidechain !== true && this.firstSight(o.uuid)) this.assistant(o, out);
        return;
      case 'user':
        if (o.isSidechain !== true && this.firstSight(o.uuid)) this.user(o, out);
        return;
      case 'system':
        if (o.isSidechain !== true) this.system(o, out);
        return;
      case 'api-request': {
        const betas = asRecord(o.params)?.betas;
        this.betaLarge =
          Array.isArray(betas) && betas.some((b) => typeof b === 'string' && /context-1m/i.test(b));
        return;
      }
      default:
        return;
    }
  }

  // false for a line already seen (a transcript can repeat lines after a resume).
  private firstSight(uuid: unknown): boolean {
    if (typeof uuid !== 'string' || uuid === '') return true;
    if (this.uuids.has(uuid)) return false;
    this.uuids.add(uuid);
    if (this.uuids.size > MAX_UUIDS_REMEMBERED) {
      const oldest = this.uuids.values().next().value;
      if (oldest !== undefined) this.uuids.delete(oldest);
    }
    return true;
  }

  private assistant(o: Record<string, unknown>, out: TranscriptEvent[]): void {
    const message = asRecord(o.message);
    if (!message) return;

    // A usage / rate limit shows up as a synthetic assistant line; it is not a reply
    if (o.isApiErrorMessage === true || o.apiError !== undefined || o.error === 'rate_limit') {
      this.limit(o, out);
      return;
    }

    this.addTurnUsage(message, out);
    const model = asString(message.model);
    if (model !== undefined && model !== '<synthetic>') {
      const requested = asString(o.requestedModel);
      this.noteModel(model, out);
      this.noteUsage(message.usage, model, requested, out);
    }

    const content = message.content;
    if (!Array.isArray(content)) return;
    for (const raw of content) {
      const block = asRecord(raw);
      if (!block) continue;
      if (block.type === 'text') {
        const text = typeof block.text === 'string' ? block.text.trim() : '';
        if (text === '') continue;
        const clipped = clip(text, MAX_MESSAGE_LENGTH);
        out.push({ type: 'message_delta', payload: { text: clipped } });
        out.push({ type: 'message_done', payload: { text: clipped } });
      } else if (block.type === 'tool_use') {
        this.toolUse(block, out);
      }
    }
  }

  private addTurnUsage(message: Record<string, unknown>, out: TranscriptEvent[]): void {
    const id = asString(message.id);
    if (id === undefined) return;
    this.countUsage(id, asRecord(message.usage), out);
  }

  private countUsage(
    key: string,
    usage: Record<string, unknown> | undefined,
    out: TranscriptEvent[],
  ): void {
    if (!usage) return;
    const num = (name: string) => {
      const v = usage[name];
      return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0;
    };
    const seen = this.turnReplies.get(key) ?? { input: 0, cacheRead: 0, cacheWrite: 0, output: 0 };
    const next = {
      input: Math.max(seen.input, num('input_tokens')),
      cacheRead: Math.max(seen.cacheRead, num('cache_read_input_tokens')),
      cacheWrite: Math.max(seen.cacheWrite, num('cache_creation_input_tokens')),
      output: Math.max(seen.output, num('output_tokens')),
    };
    if (
      next.input === seen.input &&
      next.cacheRead === seen.cacheRead &&
      next.cacheWrite === seen.cacheWrite &&
      next.output === seen.output
    ) {
      return;
    }
    this.turnReplies.set(key, next);
    this.turnUsage = {
      input: this.turnUsage.input + next.input - seen.input,
      cacheRead: this.turnUsage.cacheRead + next.cacheRead - seen.cacheRead,
      cacheWrite: this.turnUsage.cacheWrite + next.cacheWrite - seen.cacheWrite,
      output: this.turnUsage.output + next.output - seen.output,
    };
    out.push({ type: 'turn_usage', payload: { usage: { ...this.turnUsage } } });
  }

  private noteModel(model: string, out: TranscriptEvent[]): void {
    if (model === this.model) return;
    this.model = model;
    this.largeWindow = false; // a different model may have a different window
    out.push({ type: 'model_info', payload: { model } });
  }

  private noteUsage(
    usage: unknown,
    model: string,
    requested: string | undefined,
    out: TranscriptEvent[],
  ): void {
    const record = asRecord(usage);
    if (!record) return;
    const num = (key: string) => {
      const v = record[key];
      return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0;
    };
    const used =
      num('input_tokens') + num('cache_read_input_tokens') + num('cache_creation_input_tokens');
    if (used <= 0) return;

    // The window: what the transcript states (a `[1m]` id, the 1M beta), else the table
    let window = contextWindowFor(requested ?? model);
    if (requested === undefined && this.betaLarge) window = LARGE_CONTEXT_WINDOW;
    if (this.largeWindow && window < LARGE_CONTEXT_WINDOW) window = LARGE_CONTEXT_WINDOW;
    if (used > window) {
      // More tokens than the window: it must be the large one (the id did not say so).
      window = Math.max(LARGE_CONTEXT_WINDOW, used);
      this.largeWindow = true;
    }
    if (used === this.used && window === this.window) return;
    this.used = used;
    this.window = window;
    out.push({ type: 'context_usage', payload: { used, window } });
  }

  private limit(o: Record<string, unknown>, out: TranscriptEvent[]): void {
    const payload = limitOf(o);
    if (payload) out.push({ type: 'usage_limit', payload });
  }

  private toolUse(block: Record<string, unknown>, out: TranscriptEvent[]): void {
    const id = asString(block.id);
    const name = asString(block.name);
    if (id === undefined || name === undefined) return;
    const input = asRecord(block.input) ?? {};
    this.remember(id, {
      name,
      ...(SHELL_TOOLS.has(name) ? this.commandOf(input) : {}),
      ...(FILE_TOOLS.has(name) ? this.targetOf(input) : {}),
    });

    if (name === 'TodoWrite') {
      this.todoList = todosFromTodoWrite(input);
      this.todosKnown = true;
      out.push({ type: 'todos_update', payload: { todos: this.snapshotTodos() } });
    } else if (name === 'TaskCreate') {
      const content = asString(input.subject) ?? asString(input.content);
      if (content === undefined) return;
      const activeForm = asString(input.activeForm) ?? asString(input.active_form);
      this.pendingCreates.set(id, {
        content: clip(content, MAX_TODO_LENGTH),
        status: 'pending',
        ...(activeForm !== undefined ? { activeForm: clip(activeForm, MAX_TODO_LENGTH) } : {}),
      });
    } else if (name === 'TaskUpdate') {
      this.taskUpdate(input, out);
    }
  }

  private commandOf(input: Record<string, unknown>): { command?: string } {
    const command = asString(input.command);
    return command !== undefined ? { command } : {};
  }

  private targetOf(input: Record<string, unknown>): { target?: string } {
    const path = asString(input.file_path) ?? asString(input.notebook_path) ?? asString(input.path);
    return path !== undefined ? { target: clip(path, 300) } : {};
  }

  private taskUpdate(input: Record<string, unknown>, out: TranscriptEvent[]): void {
    const id = taskIdOf(input);
    const index = id === undefined ? -1 : this.todoList.findIndex((t) => t.id === id);
    if (index < 0) return;
    if (input.status === 'deleted') {
      this.todoList = this.todoList.filter((_, i) => i !== index);
    } else {
      const current = this.todoList[index] as TodoItem;
      const status = asTodoStatus(input.status);
      const content = asString(input.subject);
      const activeForm = asString(input.activeForm) ?? asString(input.active_form);
      this.todoList = this.todoList.map((t, i) =>
        i === index
          ? {
              ...current,
              ...(status ? { status } : {}),
              ...(content !== undefined ? { content: clip(content, MAX_TODO_LENGTH) } : {}),
              ...(activeForm !== undefined
                ? { activeForm: clip(activeForm, MAX_TODO_LENGTH) }
                : {}),
            }
          : t,
      );
    }
    this.todosKnown = true;
    out.push({ type: 'todos_update', payload: { todos: this.snapshotTodos() } });
  }

  private user(o: Record<string, unknown>, out: TranscriptEvent[]): void {
    if (o.isCompactSummary === true) return;
    const content = asRecord(o.message)?.content;
    const isPrompt =
      o.isMeta !== true &&
      (typeof content === 'string' ||
        (Array.isArray(content) && !content.some((b) => asRecord(b)?.type === 'tool_result')));
    if (isPrompt) {
      // a new prompt starts a new cost
      this.turnUsage = { input: 0, cacheRead: 0, cacheWrite: 0, output: 0 };
      this.turnReplies.clear();
    }
    if (!Array.isArray(content)) return; // a plain prompt: the UserPromptSubmit hook has it
    for (const raw of content) {
      const block = asRecord(raw);
      if (block?.type === 'tool_result') this.toolResult(block, o.toolUseResult, out);
    }
  }

  private toolResult(
    block: Record<string, unknown>,
    toolUseResult: unknown,
    out: TranscriptEvent[],
  ): void {
    const toolUseId = asString(block.tool_use_id);
    if (toolUseId === undefined) return;
    const known = this.tools.get(toolUseId);
    const tool = known?.name;
    const isError = block.is_error === true;
    const text = resultText(block.content);

    if (tool === 'TaskCreate') this.finishTaskCreate(toolUseId, text, toolUseResult, out);
    if (tool !== undefined && HELPER_TOOLS.has(tool))
      this.countHelper(toolUseId, toolUseResult, out);
    if (tool !== undefined && NO_OUTPUT_TOOLS.has(tool)) return;

    const tail = outputTail(text);
    if (tail !== '') {
      out.push({
        type: 'tool_output',
        payload: {
          toolUseId,
          tail,
          ...(tool !== undefined ? { tool } : {}),
          isError,
          ...(known?.command !== undefined ? { command: clip(known.command, 300) } : {}),
          ...(known?.target !== undefined ? { target: known.target } : {}),
        },
      });
    }

    if (tool !== undefined && SHELL_TOOLS.has(tool) && known?.command !== undefined) {
      const passed = judgeTest(known.command, isError, text, toolUseResult);
      if (passed !== undefined) {
        out.push({
          type: 'test_result',
          payload: { toolUseId, command: clip(known.command, 300), passed },
        });
      }
    }
  }

  private countHelper(toolUseId: string, toolUseResult: unknown, out: TranscriptEvent[]): void {
    const result = asRecord(toolUseResult);
    if (!result) return;
    const status = asString(result.status);
    if (status !== undefined && status !== 'completed') return;
    this.countUsage(`helper:${toolUseId}`, asRecord(result.usage), out);
  }

  private finishTaskCreate(
    toolUseId: string,
    text: string,
    toolUseResult: unknown,
    out: TranscriptEvent[],
  ): void {
    const pending = this.pendingCreates.get(toolUseId);
    if (!pending) return;
    this.pendingCreates.delete(toolUseId);
    const task = asRecord(asRecord(toolUseResult)?.task);
    const fromResult = task?.id;
    const id =
      (typeof fromResult === 'string' && fromResult !== '' ? fromResult : undefined) ??
      (typeof fromResult === 'number' ? String(fromResult) : undefined) ??
      text.match(/#(\d+)/)?.[1] ??
      String(this.nextTaskId);
    this.nextTaskId = Math.max(this.nextTaskId, Number(id) + 1 || this.nextTaskId + 1);
    this.todoList = [...this.todoList, { ...pending, id }].slice(0, MAX_TODOS);
    this.todosKnown = true;
    out.push({ type: 'todos_update', payload: { todos: this.snapshotTodos() } });
  }

  private system(o: Record<string, unknown>, out: TranscriptEvent[]): void {
    if (o.subtype !== 'compact_boundary') return;
    const meta = asRecord(o.compactMetadata);
    const pre = meta?.preTokens;
    const post = meta?.postTokens;
    out.push({
      type: 'compaction',
      payload: {
        phase: 'end',
        ...(typeof pre === 'number' && Number.isFinite(pre) && pre > 0 ? { preTokens: pre } : {}),
      },
    });
    // The conversation is now this big (until the next reply reports the real figure).
    if (typeof post === 'number' && Number.isFinite(post) && post > 0 && post !== this.used) {
      this.used = post;
      out.push({ type: 'context_usage', payload: { used: post, window: this.window } });
    }
  }

  private remember(id: string, tool: RememberedTool): void {
    this.tools.set(id, tool);
    if (this.tools.size > MAX_TOOLS_REMEMBERED) {
      const oldest = this.tools.keys().next().value;
      if (oldest !== undefined) this.tools.delete(oldest);
    }
  }

  private snapshotTodos(): TodoItem[] {
    return this.todoList.map((t) => ({ ...t }));
  }
}
