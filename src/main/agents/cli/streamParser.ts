// Turns the Claude Code CLI's `--output-format stream-json` output into Crew's normalized events

import type { PermissionProfile } from '@shared/agent';
import type {
  AgentEventPayloads,
  RawAgentEvent,
  TodoItem,
  TodoStatus,
  ToolKind,
} from '@shared/events';
import { isTestCommand } from '@shared/testCommand';
import { resetsAtToMs, usageLimitNote } from '@shared/usageLimit';
import { StringDecoder } from 'node:string_decoder';
import { SESSION_ID_PATTERN } from './buildArgs';

const KIND_BY_TOOL: Readonly<Record<string, ToolKind>> = {
  Read: 'read',
  Glob: 'read',
  Grep: 'read',
  NotebookRead: 'read',
  LS: 'read',
  Write: 'edit',
  Edit: 'edit',
  MultiEdit: 'edit',
  NotebookEdit: 'edit',
  Bash: 'command',
  PowerShell: 'command',
  WebFetch: 'web',
  WebSearch: 'web',
  Task: 'subagent',
  Agent: 'subagent',
};

export function toolKind(tool: string): ToolKind {
  return Object.hasOwn(KIND_BY_TOOL, tool) ? (KIND_BY_TOOL[tool] ?? 'other') : 'other';
}

const FILE_READ_TOOLS = new Set(['Read', 'NotebookRead']);
const FILE_WRITE_TOOLS = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit']);

export const DEFAULT_CONTEXT_WINDOW = 200_000;
/** How much of a tool's output is kept (the end of it, where the result or the error is) */
export const MAX_OUTPUT_TAIL = 4096;
const MAX_TARGET_LENGTH = 500;
const MAX_ERROR_LENGTH = 400;
const MAX_TODO_LENGTH = 200;
const MAX_TODOS = 60;

// Tools whose output says nothing useful on a monitor (their effect is shown elsewhere).
const NO_OUTPUT_TOOLS = new Set([
  'TodoWrite',
  'TaskCreate',
  'TaskUpdate',
  'TaskGet',
  'TaskList',
  'Task',
  'Agent',
]);

const LOOK_ONLY: ReadonlySet<PermissionProfile> = new Set(['read_only', 'plan']);

const USAGE_LIMIT_TEXT =
  /usage limit|rate[_ ]limit|limit reached|hit your limit|too many requests|\b429\b|exceeded your (?:current )?(?:quota|usage)/i;

export function looksLikeUsageLimit(text: string): boolean {
  return USAGE_LIMIT_TEXT.test(text);
}

const AUTH_FAILURE = /not logged in|please run \/login|authentication required|login expired/i;

// True if CLI output (result text, stderr) says the user has to log in again.
export function looksLikeAuthFailure(text: string): boolean {
  return AUTH_FAILURE.test(text);
}

export const AUTH_FAILURE_MESSAGE =
  "Claude Code isn't logged in — run `claude` in a terminal and log in.";

const asRecord = (v: unknown): Record<string, unknown> | null =>
  typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
const asString = (v: unknown): string | undefined =>
  typeof v === 'string' && v !== '' ? v : undefined;
const firstLine = (text: string) =>
  text
    .split(/\r?\n/)
    .find((l) => l.trim() !== '')
    ?.trim() ?? '';
const clip = (text: string, max: number) =>
  text.length > max ? text.slice(0, max - 1) + '…' : text;

export function relativeToWorkspace(path: string, workspace: string): string {
  const norm = (p: string) => p.replace(/\\/g, '/').replace(/\/+$/, '');
  const root = norm(workspace);
  const target = norm(path);
  const windowsLike = /^[A-Za-z]:/.test(root);
  const a = windowsLike ? root.toLowerCase() : root;
  const b = windowsLike ? target.toLowerCase() : target;
  if (root !== '' && b.startsWith(a + '/')) return path.slice(root.length + 1);
  return path;
}

export function toolTarget(
  tool: string,
  input: Record<string, unknown>,
  workspace: string,
): string | undefined {
  let target: string | undefined;
  switch (tool) {
    case 'Read':
    case 'Write':
    case 'Edit':
    case 'MultiEdit':
    case 'NotebookRead':
    case 'NotebookEdit':
    case 'LS': {
      const file =
        asString(input.file_path) ?? asString(input.notebook_path) ?? asString(input.path);
      target = file === undefined ? undefined : relativeToWorkspace(file, workspace);
      break;
    }
    case 'Glob':
    case 'Grep':
      target = asString(input.pattern) ?? asString(input.path);
      break;
    case 'Bash':
    case 'PowerShell':
      target = asString(input.command);
      break;
    case 'WebFetch':
      target = asString(input.url);
      break;
    case 'WebSearch':
      target = asString(input.query);
      break;
    case 'Task':
    case 'Agent': {
      const text = asString(input.description) ?? asString(input.prompt);
      target = text === undefined ? undefined : firstLine(text);
      break;
    }
    default:
      target = undefined;
  }
  return target === undefined || target === '' ? undefined : clip(target, MAX_TARGET_LENGTH);
}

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

const TODO_STATUSES: readonly string[] = ['pending', 'in_progress', 'completed'];
const asTodoStatus = (v: unknown): TodoStatus | undefined =>
  typeof v === 'string' && TODO_STATUSES.includes(v) ? (v as TodoStatus) : undefined;

// the id of a TaskUpdate call (the CLI repairs id / task_id to taskId, but the stream shows the raw
// input)
function taskIdOf(input: Record<string, unknown>): string | undefined {
  for (const key of ['taskId', 'id', 'task_id']) {
    const v = input[key];
    if (typeof v === 'string' && v !== '') return v;
    if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  }
  return undefined;
}

/** TodoWrite input -> items. Entries that are not {content, status} are skipped one by one. */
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

/** Text of a tool_result `content` (a string, or an array of {type:'text', text} blocks) */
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

export interface StreamParserOptions {
  agentId: string;
  turnId: string;
  workspace: string;
  profile: PermissionProfile;
  hooks?: boolean;
  emit: (event: RawAgentEvent) => void;
  testCommand?: string;
  initialTodos?: TodoItem[];
  contextWindow?: number;
  /** Clock for the usage-limit note (injectable for tests) */
  now?: () => number;
  /** Called with the CLI's session id (from system/init). The adapter stores it for --resume. */
  onSessionId?: (sessionId: string) => void;
  onAuthFailure?: () => void;
  /** Called once if the CLI says the session we tried to resume no longer exists */
  onSessionLost?: () => void;
}

export class StreamParser {
  private readonly decoder = new StringDecoder('utf8');
  private buffer = '';
  private closed = false;

  private result = false;
  private authReported = false;
  private reportedSessionId: string | null = null;

  private readonly streamed = new Map<string, string[]>();
  private currentMessageId = '';
  private openText = '';

  private readonly startedTools = new Set<string>();
  private readonly toolNames = new Map<string, string>();
  private todoList: TodoItem[];
  // TaskCreate calls waiting for their result, which carries the new task's id.
  private readonly pendingCreates = new Map<string, TodoItem>();
  private readonly pendingTests = new Map<string, string>();
  private lastModel = '';
  private contextUsed = -1;
  private contextWindow: number;
  private compacting = false;
  private lastLimitKey = '';
  /** The latest reset time / type the CLI reported (a usage-limit result may not repeat them) */
  private knownResetsAt: number | undefined;
  private knownLimitType: string | undefined;
  private readonly openSubagents = new Set<string>();
  private readonly backgrounded = new Set<string>();
  private readonly toolParents = new Map<string, string | undefined>();
  // Tool calls the user denied on an approval card (no "Blocked" note for these).
  private readonly ownerDenied = new Set<string>();

  constructor(private readonly options: StreamParserOptions) {
    this.todoList = (options.initialTodos ?? []).map((t) => ({ ...t }));
    this.contextWindow =
      options.contextWindow !== undefined && options.contextWindow > 0
        ? options.contextWindow
        : DEFAULT_CONTEXT_WINDOW;
  }

  get sawResult(): boolean {
    return this.result;
  }

  /** True if an auth failure was detected in the output */
  get authFailed(): boolean {
    return this.authReported;
  }

  /** The subagent a tool call came from (from the stream), or undefined for the agent itself */
  parentOfTool(toolUseId: string): string | undefined {
    return this.toolParents.get(toolUseId);
  }

  toolAllowed(toolUseId: string, tool: string, input: Record<string, unknown>): void {
    if (this.closed) return;
    this.startTool(toolUseId, tool, input, this.toolParents.get(toolUseId));
  }

  toolDeniedByOwner(toolUseId: string): void {
    this.ownerDenied.add(toolUseId);
  }

  push(chunk: Buffer | string): void {
    if (this.closed) return;
    this.buffer += typeof chunk === 'string' ? chunk : this.decoder.write(chunk);
    let newline = this.buffer.indexOf('\n');
    while (newline >= 0) {
      const line = this.buffer.slice(0, newline);
      this.buffer = this.buffer.slice(newline + 1);
      this.handleLine(line);
      if (this.closed) return;
      newline = this.buffer.indexOf('\n');
    }
  }

  end(): void {
    if (this.closed) return;
    this.buffer += this.decoder.end();
    const rest = this.buffer;
    this.buffer = '';
    if (rest.trim() !== '') this.handleLine(rest);
  }

  abort(): void {
    if (this.closed) return;
    this.closeOpenWork();
    this.closed = true;
  }

  private handleLine(line: string): void {
    const text = line.trim();
    if (text === '') return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      return; // not JSON (a stray log line): ignore
    }
    const message = asRecord(parsed);
    if (!message) return;
    try {
      this.handleMessage(message);
    } catch {
      // A message shaped unexpectedly must never take the whole turn down.
    }
  }

  private handleMessage(message: Record<string, unknown>): void {
    switch (message.type) {
      case 'system':
        this.handleSystem(message);
        return;
      case 'stream_event':
        this.handleStreamEvent(message);
        return;
      case 'assistant':
        this.handleAssistant(message);
        return;
      case 'user':
        this.handleUser(message);
        return;
      case 'result':
        this.handleResult(message);
        return;
      case 'rate_limit_event':
        this.handleRateLimit(message);
        return;
      default:
        return; // anything new: ignore
    }
  }

  private parentOf(message: Record<string, unknown>): string | undefined {
    return asString(message.parent_tool_use_id);
  }

  private emit<K extends keyof AgentEventPayloads>(
    type: K,
    payload: AgentEventPayloads[K],
    parentId?: string,
  ): void {
    const { agentId, turnId } = this.options;
    const event = { agentId, turnId, type, payload } as RawAgentEvent;
    if (parentId !== undefined) event.parentId = parentId;
    this.options.emit(event);
  }

  private handleSystem(message: Record<string, unknown>): void {
    if (message.subtype === 'init') {
      const id = asString(message.session_id);
      if (id && SESSION_ID_PATTERN.test(id) && id !== this.reportedSessionId) {
        this.reportedSessionId = id;
        this.options.onSessionId?.(id);
      }
      this.noteModel(message.model);
      return;
    }
    if (message.subtype === 'status') {
      if (message.status === 'compacting') this.startCompaction();
      else if (this.compacting && (message.status === null || message.status === undefined)) {
        this.endCompaction();
      }
      return;
    }
    if (message.subtype === 'compact_boundary') {
      const meta = asRecord(message.compact_metadata);
      const pre = meta?.pre_tokens ?? meta?.preTokens;
      this.endCompaction(typeof pre === 'number' && Number.isFinite(pre) ? pre : undefined);
      return;
    }
    if (message.subtype === 'api_retry' && message.error === 'authentication_failed') {
      this.reportAuthFailure();
    }
    if (message.subtype === 'task_started' && message.is_backgrounded === true) {
      const id = asString(message.tool_use_id);
      if (id) this.backgrounded.add(id);
    }
    if (message.subtype === 'task_notification') {
      // A backgrounded subagent finished (completed / failed / stopped)
      const id = asString(message.tool_use_id);
      if (id && this.openSubagents.delete(id)) {
        this.backgrounded.delete(id);
        this.emit('subagent_end', { subagentId: id, ok: message.status === 'completed' });
      }
    }
    // status, thinking_tokens, task_summary, post_turn_summary, hook_*: nothing else to show.
  }

  private startCompaction(): void {
    if (this.compacting) return;
    this.compacting = true;
    this.emit('compaction', { phase: 'start' });
  }

  private endCompaction(preTokens?: number): void {
    this.compacting = false;
    this.emit('compaction', { phase: 'end', ...(preTokens !== undefined ? { preTokens } : {}) });
  }

  private noteModel(model: unknown): void {
    const name = asString(model);
    if (!name || name === '<synthetic>' || name === this.lastModel) return;
    this.lastModel = name;
    this.emit('model_info', { model: name });
  }

  private noteContext(usage: unknown): void {
    const record = asRecord(usage);
    if (!record) return;
    const num = (key: string) => {
      const v = record[key];
      return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0;
    };
    const used =
      num('input_tokens') + num('cache_read_input_tokens') + num('cache_creation_input_tokens');
    if (used <= 0 || used === this.contextUsed) return;
    this.contextUsed = used;
    this.emit('context_usage', { used, window: this.contextWindow });
  }

  private handleRateLimit(message: Record<string, unknown>): void {
    const info = asRecord(message.rate_limit_info);
    if (!info) return;
    const resetsAt = resetsAtToMs(info.resetsAt);
    const limitType = asString(info.rateLimitType);
    if (resetsAt !== undefined) this.knownResetsAt = resetsAt;
    if (limitType !== undefined) this.knownLimitType = limitType;
    const status =
      info.status === 'allowed_warning'
        ? 'warning'
        : info.status === 'rejected'
          ? 'rejected'
          : undefined;
    if (!status) return;
    this.emitUsageLimit(status, resetsAt, limitType);
  }

  private emitUsageLimit(
    status: 'warning' | 'rejected',
    resetsAt: number | undefined,
    limitType: string | undefined,
  ): void {
    const key = `${status}|${resetsAt ?? ''}|${limitType ?? ''}`;
    if (key === this.lastLimitKey) return; // the CLI repeats the same event on every request
    this.lastLimitKey = key;
    this.emit('usage_limit', {
      status,
      ...(resetsAt !== undefined ? { resetsAt } : {}),
      ...(limitType !== undefined ? { limitType } : {}),
    });
  }

  private reportAuthFailure(): void {
    if (this.authReported) return;
    this.authReported = true;
    this.emit('error', { message: AUTH_FAILURE_MESSAGE });
    this.options.onAuthFailure?.();
  }

  private handleStreamEvent(message: Record<string, unknown>): void {
    const event = asRecord(message.event);
    if (!event) return;
    const parentId = this.parentOf(message);

    switch (event.type) {
      case 'message_start': {
        const id = asString(asRecord(event.message)?.id);
        if (parentId === undefined) {
          this.currentMessageId = id ?? '';
          const started = asRecord(event.message);
          this.noteModel(started?.model);
          this.noteContext(started?.usage);
        }
        this.emit('thinking', {}, parentId);
        return;
      }
      case 'content_block_start': {
        if (parentId !== undefined) return;
        const block = asRecord(event.content_block);
        if (block?.type === 'text') this.streamedBlocks(this.currentMessageId).push('');
        return;
      }
      case 'content_block_delta': {
        const delta = asRecord(event.delta);
        const text = delta?.type === 'text_delta' ? asString(delta.text) : undefined;
        if (text === undefined) return; // input_json_delta, thinking_delta, ...
        this.emit('message_delta', { text }, parentId);
        if (parentId === undefined) {
          this.openText += text;
          const blocks = this.streamedBlocks(this.currentMessageId);
          if (blocks.length === 0) blocks.push('');
          blocks[blocks.length - 1] += text;
        }
        return;
      }
      default:
        return; // content_block_stop, message_delta (usage), message_stop
    }
  }

  private streamedBlocks(messageId: string): string[] {
    let blocks = this.streamed.get(messageId);
    if (!blocks) {
      blocks = [];
      this.streamed.set(messageId, blocks);
    }
    return blocks;
  }

  private handleAssistant(message: Record<string, unknown>): void {
    const parentId = this.parentOf(message);
    const inner = asRecord(message.message);
    const content = inner?.content;
    if (!Array.isArray(content)) return;
    const messageId = asString(inner?.id) ?? '';
    const synthetic = inner?.model === '<synthetic>';
    if (parentId === undefined && !synthetic) {
      this.noteModel(inner?.model);
      this.noteContext(inner?.usage);
    }

    for (const raw of content) {
      const block = asRecord(raw);
      if (!block) continue;
      switch (block.type) {
        case 'thinking':
          this.emit('thinking', {}, parentId);
          break;
        case 'text':
          this.handleTextBlock(asString(block.text), messageId, parentId, synthetic);
          break;
        case 'tool_use':
          this.handleToolUse(block, parentId);
          break;
        default:
          break;
      }
    }
  }

  private handleTextBlock(
    text: string | undefined,
    messageId: string,
    parentId: string | undefined,
    synthetic: boolean,
  ): void {
    if (text === undefined) return;
    // The CLI writes its own "Not logged in · Please run /login" as an assistant message.
    if (synthetic && looksLikeAuthFailure(text)) return;

    if (parentId === undefined) {
      const blocks = this.streamed.get(messageId);
      if (blocks && blocks.length > 0) {
        blocks.shift();
      } else {
        this.emit('message_delta', { text });
      }
      this.openText = '';
      this.emit('message_done', { text });
      return;
    }
    // Subagent text never streams; show it as one delta + done so its character reacts.
    this.emit('message_delta', { text }, parentId);
    this.emit('message_done', { text }, parentId);
  }

  private handleToolUse(block: Record<string, unknown>, parentId: string | undefined): void {
    const toolUseId = asString(block.id);
    const tool = asString(block.name);
    if (!toolUseId || !tool) return;
    if (!this.toolParents.has(toolUseId)) this.toolParents.set(toolUseId, parentId);
    this.toolNames.set(toolUseId, tool);
    if (this.options.hooks) return; // the approval hook decides when it starts (toolAllowed)
    this.startTool(toolUseId, tool, asRecord(block.input) ?? {}, parentId);
  }

  private startTool(
    toolUseId: string,
    tool: string,
    input: Record<string, unknown>,
    parentId: string | undefined,
  ): void {
    if (this.startedTools.has(toolUseId)) return; // the same block can be repeated
    this.startedTools.add(toolUseId);
    this.toolNames.set(toolUseId, tool);

    const kind = toolKind(tool);
    const target = toolTarget(tool, input, this.options.workspace);

    const payload: AgentEventPayloads['tool_start'] = { toolUseId, tool, kind };
    if (target !== undefined) payload.target = target;
    this.emit('tool_start', payload, parentId);

    if (target !== undefined) {
      if (FILE_READ_TOOLS.has(tool)) this.emit('file_read', { path: target }, parentId);
      if (FILE_WRITE_TOOLS.has(tool)) this.emit('file_write', { path: target }, parentId);
    }

    this.trackPlanning(toolUseId, tool, input, parentId);
    this.trackTest(toolUseId, tool, input);

    if (kind === 'subagent') {
      const description =
        asString(input.description) ?? firstLine(asString(input.prompt) ?? '') ?? '';
      this.openSubagents.add(toolUseId);
      this.emit('subagent_start', {
        subagentId: toolUseId,
        description: clip(description || 'Subagent', 200),
      });
    }
  }

  /** TodoWrite / TaskCreate / TaskUpdate: keep the task list and report it (the tool is allowed now) */
  private trackPlanning(
    toolUseId: string,
    tool: string,
    input: Record<string, unknown>,
    parentId: string | undefined,
  ): void {
    if (tool === 'TodoWrite') {
      const todos = todosFromTodoWrite(input);
      if (parentId === undefined) this.todoList = todos;
      this.emit('todos_update', { todos: todos.map((t) => ({ ...t })) }, parentId);
      return;
    }
    if (parentId !== undefined) return; // a subagent's own task list is not the agent's plan
    if (tool === 'TaskCreate') {
      const content = asString(input.subject) ?? asString(input.content);
      if (content === undefined) return;
      const activeForm = asString(input.activeForm) ?? asString(input.active_form);
      // Added when its result arrives: only then is the task's id known
      this.pendingCreates.set(toolUseId, {
        content: clip(content, MAX_TODO_LENGTH),
        status: 'pending',
        ...(activeForm !== undefined ? { activeForm: clip(activeForm, MAX_TODO_LENGTH) } : {}),
      });
      return;
    }
    if (tool === 'TaskUpdate') {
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
      this.emitTodos();
    }
  }

  private emitTodos(): void {
    this.emit('todos_update', { todos: this.todoList.map((t) => ({ ...t })) });
  }

  private trackTest(toolUseId: string, tool: string, input: Record<string, unknown>): void {
    if (LOOK_ONLY.has(this.options.profile)) return;
    if (toolKind(tool) !== 'command') return;
    const command = asString(input.command);
    if (command !== undefined && isTestCommand(command, this.options.testCommand ?? '')) {
      this.pendingTests.set(
        toolUseId,
        clip(command.replace(/\s+/g, ' ').trim(), MAX_TARGET_LENGTH),
      );
    }
  }

  private handleUser(message: Record<string, unknown>): void {
    const parentId = this.parentOf(message);
    const content = asRecord(message.message)?.content;
    if (!Array.isArray(content)) return;

    for (const raw of content) {
      const block = asRecord(raw);
      if (!block || block.type !== 'tool_result') continue;
      const toolUseId = asString(block.tool_use_id);
      if (!toolUseId) continue;
      const ok = block.is_error !== true;
      const payload: AgentEventPayloads['tool_result'] = { toolUseId, ok };
      const output = resultText(block.content);
      if (!ok) {
        const detail = output.trim();
        if (detail) payload.error = clip(detail, MAX_ERROR_LENGTH);
      }
      this.emitToolOutput(toolUseId, output, ok, parentId);
      this.emit('tool_result', payload, parentId);
      this.finishPlanningAndTests(toolUseId, ok, message);
      if (
        this.openSubagents.has(toolUseId) &&
        (this.backgrounded.has(toolUseId) ||
          /^Async agent launched/i.test(resultText(block.content)))
      ) {
        this.backgrounded.add(toolUseId);
        continue;
      }
      if (this.openSubagents.delete(toolUseId)) {
        this.emit('subagent_end', { subagentId: toolUseId, ok });
      }
    }
  }

  private emitToolOutput(
    toolUseId: string,
    output: string,
    ok: boolean,
    parentId: string | undefined,
  ): void {
    const tool = this.toolNames.get(toolUseId);
    if (!this.startedTools.has(toolUseId) || tool === undefined || NO_OUTPUT_TOOLS.has(tool))
      return;
    const tail = outputTail(output);
    if (tail === '') return;
    this.emit('tool_output', { toolUseId, tail, tool, isError: !ok }, parentId);
  }

  /** after a tool_result: add a created task (its result has the id), report a finished test */
  private finishPlanningAndTests(
    toolUseId: string,
    ok: boolean,
    message: Record<string, unknown>,
  ): void {
    const created = this.pendingCreates.get(toolUseId);
    if (created) {
      this.pendingCreates.delete(toolUseId);
      if (ok) {
        const id = createdTaskId(message, toolUseId);
        this.todoList = [...this.todoList, { ...created, ...(id !== undefined ? { id } : {}) }];
        this.emitTodos();
      }
    }
    const command = this.pendingTests.get(toolUseId);
    if (command !== undefined) {
      this.pendingTests.delete(toolUseId);
      this.emit('test_result', { toolUseId, command, passed: ok });
    }
  }

  private handleResult(message: Record<string, unknown>): void {
    if (this.result) return;
    this.result = true;
    this.closeOpenWork();

    const usageRecord = asRecord(message.usage);
    const num = (key: string) => {
      const v = usageRecord?.[key];
      return typeof v === 'number' && Number.isFinite(v) ? v : 0;
    };
    const usage = usageRecord
      ? {
          input: num('input_tokens'),
          cacheRead: num('cache_read_input_tokens'),
          cacheWrite: num('cache_creation_input_tokens'),
          output: num('output_tokens'),
        }
      : undefined;
    // modelUsage lists each model used with its context window; the largest is the main model's
    let contextWindow = 0;
    const modelUsage = asRecord(message.modelUsage);
    for (const entry of modelUsage ? Object.values(modelUsage) : []) {
      const w = asRecord(entry)?.contextWindow;
      if (typeof w === 'number' && Number.isFinite(w) && w > contextWindow) contextWindow = w;
    }
    if (contextWindow > 0 && contextWindow !== this.contextWindow) {
      // Now the real window is known: correct the gauge for this turn.
      this.contextWindow = contextWindow;
      if (this.contextUsed > 0) {
        this.emit('context_usage', { used: this.contextUsed, window: contextWindow });
      }
    }
    const turnEnd = (reason: AgentEventPayloads['turn_end']['reason']) =>
      this.emit('turn_end', {
        reason,
        ...(usage ? { usage } : {}),
        ...(contextWindow > 0 ? { contextWindow } : {}),
      });

    const subtype = asString(message.subtype) ?? '';
    const text = asString(message.result) ?? '';
    const errors = Array.isArray(message.errors)
      ? message.errors.filter((e): e is string => typeof e === 'string')
      : [];
    const failed = message.is_error === true || (subtype !== '' && subtype !== 'success');

    if (failed) {
      const detail = [text, ...errors].join('\n');
      if (looksLikeAuthFailure(detail) || message.api_error_status === 401) {
        this.reportAuthFailure();
      } else if (message.api_error_status === 429 || looksLikeUsageLimit(detail)) {
        this.reportUsageLimit(detail);
      } else if (/no conversation found/i.test(detail)) {
        this.emit('error', {
          message:
            'Claude Code could not find the previous session. Use "New session" in Agent settings, then send your message again.',
        });
        this.options.onSessionLost?.();
      } else {
        this.emit('error', { message: clip(failureMessage(subtype, text, errors), 600) });
      }
      turnEnd('error');
      return;
    }

    const denials = Array.isArray(message.permission_denials) ? message.permission_denials : [];
    if (denials.length > 0) {
      this.emitDenialNote(denials);
      turnEnd('denied');
      return;
    }
    turnEnd('done');
  }

  private reportUsageLimit(detail: string): void {
    // Older CLIs write "Claude AI usage limit reached|<epoch seconds>" as the result text
    const piped = /limit reached\|(\d{9,13})/i.exec(detail)?.[1];
    const resetsAt =
      resetsAtToMs(piped === undefined ? undefined : Number(piped)) ?? this.knownResetsAt;
    this.emitUsageLimit('rejected', resetsAt, this.knownLimitType);
    const text = usageLimitNote(resetsAt, (this.options.now ?? Date.now)());
    this.emit('message_delta', { text });
    this.emit('message_done', { text });
  }

  // A chat note listing what the permission profile blocked (as a normal assistant message).
  private emitDenialNote(denials: unknown[]): void {
    const why = LOOK_ONLY.has(this.options.profile) ? 'this agent is read-only' : 'not approved';
    const lines: string[] = [];
    for (const raw of denials) {
      const denial = asRecord(raw);
      const deniedId = asString(denial?.tool_use_id);
      if (deniedId !== undefined && this.ownerDenied.has(deniedId)) continue; // the user knows
      const tool = asString(denial?.tool_name) ?? 'a tool';
      const input = asRecord(denial?.tool_input) ?? {};
      const target = toolTarget(tool, input, this.options.workspace);
      const line = `Blocked: ${tool}${target ? ` \`${clip(target, 120)}\`` : ''} (${why})`;
      if (!lines.includes(line)) lines.push(line);
    }
    if (lines.length === 0) return;
    const shown = lines.slice(0, 5);
    if (lines.length > shown.length) shown.push(`…and ${lines.length - shown.length} more.`);
    const text = shown.join('\n');
    this.emit('message_delta', { text });
    this.emit('message_done', { text });
  }

  /** Finish a half-streamed reply and end subagents that never reported back */
  private closeOpenWork(): void {
    if (this.openText !== '') {
      this.emit('message_done', { text: this.openText });
      this.openText = '';
    }
    for (const subagentId of this.openSubagents) {
      this.emit('subagent_end', { subagentId, ok: false });
    }
    this.openSubagents.clear();
    if (this.compacting) this.endCompaction(); // never leave "compacting" stuck on
    this.pendingCreates.clear();
    this.pendingTests.clear();
  }
}

function createdTaskId(message: Record<string, unknown>, toolUseId: string): string | undefined {
  const structured = asRecord(asRecord(message.tool_use_result)?.task)?.id;
  if (typeof structured === 'string' && structured !== '') return structured;
  if (typeof structured === 'number') return String(structured);
  const content = asRecord(message.message)?.content;
  if (Array.isArray(content)) {
    for (const raw of content) {
      const block = asRecord(raw);
      if (block?.type === 'tool_result' && block.tool_use_id === toolUseId) {
        return /Task\s+#?([\w-]+)/i.exec(resultText(block.content))?.[1];
      }
    }
  }
  return undefined;
}

function failureMessage(subtype: string, text: string, errors: string[]): string {
  if (subtype === 'error_max_turns') return 'Claude Code stopped: it reached its turn limit.';
  if (subtype === 'error_max_budget_usd')
    return 'Claude Code stopped: it reached its budget limit.';
  const detail = text || errors.join('; ');
  if (detail) return detail;
  return subtype ? `Claude Code failed (${subtype}).` : 'Claude Code failed.';
}
