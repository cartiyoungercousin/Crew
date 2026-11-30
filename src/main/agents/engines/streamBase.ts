// What the engine stream parsers (Codex today) share

import type { AgentEventPayloads, TodoItem, TokenUsage } from '@shared/events';
import { isTestCommand } from '@shared/testCommand';
import {
  type CrewTool,
  type EngineEvent,
  LineBuffer,
  MAX_MESSAGE,
  clip,
  outputTail,
  parseJsonLine,
} from './normalize';

export interface EngineStreamOptions {
  workspace: string;
  testCommand?: string;
  emit: (event: EngineEvent) => void;
  onSessionId: (id: string) => void;
  /** The stream said the engine is not signed in */
  onAuthFailure?: () => void;
  /** The stored session could not be resumed: forget it */
  onSessionLost?: () => void;
  now?: () => number;
}

export interface EngineStreamParser {
  push(chunk: string): void;
  // stdout closed: parse what is left. Emits turn_end only if the stream itself had a result.
  end(): void;
  // the turn is being cut short (Stop, a crash): finish a half-written reply.
  abort(): void;
  readonly ended: boolean;
  // True when the stream said the engine is not signed in.
  readonly authFailed: boolean;
}

const MAX_ERROR = 600;

export abstract class StreamBase implements EngineStreamParser {
  private readonly lines = new LineBuffer();
  private open = new Map<string, CrewTool>();
  private tests = new Map<string, string>();
  private text = '';
  private textOpen = false;
  protected todos: TodoItem[] = [];
  ended = false;
  authFailed = false;

  constructor(protected readonly options: EngineStreamOptions) {}

  push(chunk: string): void {
    for (const line of this.lines.push(chunk)) this.line(line);
  }

  end(): void {
    for (const line of this.lines.flush()) this.line(line);
  }

  abort(): void {
    this.flushText();
  }

  private line(line: string): void {
    if (this.ended) return;
    const record = parseJsonLine(line);
    if (record) this.handle(record);
  }

  protected abstract handle(record: Record<string, unknown>): void;

  protected emit<K extends keyof AgentEventPayloads>(
    type: K,
    payload: AgentEventPayloads[K],
  ): void {
    if (this.ended) return;
    this.options.emit({ type, payload } as EngineEvent);
  }

  protected delta(text: string): void {
    if (text === '') return;
    if (this.text.length < MAX_MESSAGE) this.text = clip(this.text + text, MAX_MESSAGE);
    this.textOpen = true;
    this.emit('message_delta', { text });
  }

  // A whole reply at once (not streamed).
  protected fullMessage(text: string): void {
    if (text.trim() === '') return;
    this.flushText();
    this.emit('message_delta', { text: clip(text, MAX_MESSAGE) });
    this.emit('message_done', { text: clip(text, MAX_MESSAGE) });
  }

  // Close the streamed reply, if one is open.
  protected flushText(): void {
    if (!this.textOpen) return;
    const text = this.text;
    this.text = '';
    this.textOpen = false;
    if (text.trim() !== '') this.emit('message_done', { text });
  }

  protected isOpen(id: string): boolean {
    return this.open.has(id);
  }

  protected startTool(id: string, tool: CrewTool): void {
    if (this.open.has(id)) return;
    this.flushText();
    this.open.set(id, tool);
    this.emit('tool_start', {
      toolUseId: id,
      tool: tool.tool,
      kind: tool.kind,
      ...(tool.target !== undefined ? { target: tool.target } : {}),
    });
    for (const path of tool.reads) this.emit('file_read', { path });
    if (tool.command !== undefined && isTestCommand(tool.command, this.options.testCommand ?? '')) {
      this.tests.set(id, clip(tool.command.replace(/\s+/g, ' ').trim(), 500));
    }
  }

  protected endTool(
    id: string,
    result: {
      ok: boolean;
      output?: string | undefined;
      error?: string | undefined;
      writes?: string[];
      denied?: boolean;
    },
  ): void {
    const tool = this.open.get(id);
    if (!tool) return;
    this.open.delete(id);
    if (result.ok)
      for (const path of result.writes ?? tool.writes) this.emit('file_write', { path });
    const shown = result.output ?? (result.ok ? undefined : result.error);
    if (shown !== undefined && shown.trim() !== '') {
      this.emit('tool_output', {
        toolUseId: id,
        tail: outputTail(shown),
        tool: tool.tool,
        isError: !result.ok,
      });
    }
    const command = this.tests.get(id);
    this.tests.delete(id);
    if (command !== undefined && result.denied !== true) {
      this.emit('test_result', { toolUseId: id, command, passed: result.ok });
    }
    this.emit('tool_result', {
      toolUseId: id,
      ok: result.ok,
      ...(!result.ok && result.error ? { error: clip(result.error, MAX_ERROR) } : {}),
    });
  }

  protected closeOpenTools(ok: boolean): void {
    for (const id of [...this.open.keys()]) this.endTool(id, { ok });
  }

  protected setTodos(todos: TodoItem[]): void {
    this.todos = todos;
    this.emit('todos_update', { todos: todos.map((t) => ({ ...t })) });
  }

  protected finishTurn(
    reason: 'done' | 'error',
    extras: { usage?: TokenUsage | undefined; error?: string | undefined } = {},
  ): void {
    if (this.ended) return;
    this.flushText();
    this.closeOpenTools(reason === 'done');
    if (reason === 'error' && extras.error)
      this.emit('error', { message: clip(extras.error, MAX_ERROR) });
    this.emit('turn_end', { reason, ...(extras.usage ? { usage: extras.usage } : {}) });
    this.ended = true;
  }
}
