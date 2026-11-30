import type { TokenUsage } from '@shared/events';
import {
  LineBuffer,
  addUsage,
  asRecord,
  asString,
  clip,
  contentText,
  geminiMessageUsage,
  geminiTool,
  maxUsage,
  outputTail,
  parseJsonLine,
  subtractUsage,
  todosFrom,
  type EngineEvent,
} from '../../agents/engines/normalize';
import { isTestCommand } from '@shared/testCommand';
import { isInjectedPrompt, type MonitorItem, type MonitorParser } from './monitorTypes';

const MAX_TEXT = 20_000;
const TERMINAL = new Set(['success', 'error', 'cancelled']);

interface Seen {
  type: string;
  tools: Map<string, 'started' | 'ended'>;
  text: string;
  usage?: TokenUsage;
  turn?: number;
}

export class GeminiChatParser implements MonitorParser {
  private readonly lines = new LineBuffer();
  private readonly seen = new Map<string, Seen>();
  private messages = new Map<string, Record<string, unknown>>();
  private turnOpen = false;
  private turnUsage: TokenUsage | undefined;
  private turnSeq = 0;
  private lastWasReply = false;
  private pendingTools = 0;
  private model: string | null = null;

  constructor(private readonly workspace: () => string) {}

  get inTurn(): boolean {
    return this.turnOpen;
  }

  get looksIdle(): boolean {
    return this.turnOpen && this.lastWasReply && this.pendingTools === 0;
  }

  push(text: string): MonitorItem[] {
    const out: MonitorItem[] = [];
    for (const line of this.lines.push(text)) {
      const record = parseJsonLine(line);
      if (record) this.record(record, out);
    }
    return out;
  }

  /** A legacy `.json` recording (one object with `messages`), read whole */
  pushLegacy(text: string): MonitorItem[] {
    const out: MonitorItem[] = [];
    let json: Record<string, unknown> | null;
    try {
      json = asRecord(JSON.parse(text));
    } catch {
      return out;
    }
    if (!json) return out;
    this.record({ $set: { sessionId: json.sessionId, summary: json.summary } }, out);
    const list = Array.isArray(json.messages) ? json.messages : [];
    for (const m of list) {
      const r = asRecord(m);
      if (r) this.record(r, out);
    }
    return out;
  }

  closeTurn(): MonitorItem[] {
    if (!this.turnOpen) return [];
    this.turnOpen = false;
    const out: MonitorItem[] = [];
    for (const s of this.seen.values()) {
      for (const [id, state] of s.tools) {
        if (state === 'started') {
          s.tools.set(id, 'ended');
          out.push({
            kind: 'event',
            event: { type: 'tool_result', payload: { toolUseId: id, ok: true } },
          });
        }
      }
    }
    this.pendingTools = 0;
    out.push({
      kind: 'turn_end',
      reason: 'done',
      ...(this.turnUsage ? { usage: this.turnUsage } : {}),
    });
    this.turnUsage = undefined;
    return out;
  }

  private openTurn(): void {
    this.turnOpen = true;
    this.turnSeq += 1;
    this.turnUsage = undefined;
  }

  private ev(out: MonitorItem[], event: EngineEvent): void {
    out.push({ kind: 'event', event });
  }

  private record(record: Record<string, unknown>, out: MonitorItem[]): void {
    const set = asRecord(record.$set);
    if (set) {
      const dirs = Array.isArray(set.directories) ? set.directories : [];
      const cwd = typeof dirs[0] === 'string' ? dirs[0] : undefined;
      out.push({
        kind: 'meta',
        ...(asString(set.sessionId) ? { sessionId: asString(set.sessionId) as string } : {}),
        ...(asString(set.summary) ? { title: asString(set.summary) as string } : {}),
        ...(cwd ? { cwd } : {}),
        ...(set.kind === 'subagent' ? { skip: true } : {}),
      });
      return;
    }
    const patch = asRecord(record.$patch);
    if (patch) {
      const id = asString(patch.id);
      const before = id ? this.messages.get(id) : undefined;
      if (id && before) this.message({ ...before, ...patch }, out);
      return;
    }
    if (record.$rewindTo !== undefined) return;
    if (asString(record.id) && asString(record.type)) this.message(record, out);
  }

  private message(m: Record<string, unknown>, out: MonitorItem[]): void {
    const id = asString(m.id) as string;
    const type = asString(m.type) as string;
    this.messages.set(id, m);
    if (this.messages.size > 2000) this.messages = new Map([...this.messages].slice(-1000));
    let seen = this.seen.get(id);
    const fresh = seen === undefined;
    if (!seen) {
      seen = { type, tools: new Map(), text: '' };
      this.seen.set(id, seen);
      if (this.seen.size > 2000) this.seen.delete(this.seen.keys().next().value as string);
    }
    const text = contentText(m.displayContent ?? m.content);
    if (type === 'user') {
      if (!fresh || isInjectedPrompt(text)) return;
      if (this.turnOpen) out.push(...this.closeTurn());
      this.openTurn();
      this.lastWasReply = false;
      out.push({ kind: 'turn_start', prompt: clip(text, MAX_TEXT) });
      return;
    }
    if (type === 'error') {
      if (fresh && text)
        this.ev(out, { type: 'note', payload: { text: `Gemini: ${clip(text, 300)}` } });
      return;
    }
    if (type !== 'gemini') return;
    if (!this.turnOpen) {
      this.openTurn();
      out.push({ kind: 'turn_start', prompt: '(Started in the terminal.)' });
    }
    seen.turn ??= this.turnSeq;
    const model = asString(m.model);
    if (model && model !== this.model) {
      this.model = model;
      this.ev(out, { type: 'model_info', payload: { model } });
    }
    if (fresh && Array.isArray(m.thoughts) && m.thoughts.length > 0) {
      this.ev(out, { type: 'thinking', payload: {} });
    }
    const calls = Array.isArray(m.toolCalls) ? m.toolCalls : [];
    for (const raw of calls) {
      const call = asRecord(raw);
      const callId = asString(call?.id);
      const name = asString(call?.name);
      if (!call || !callId || !name) continue;
      const args = asRecord(call.args) ?? {};
      const tool = geminiTool(name, args, this.workspace());
      if (!seen.tools.has(callId)) {
        seen.tools.set(callId, 'started');
        this.pendingTools++;
        this.ev(out, {
          type: 'tool_start',
          payload: {
            toolUseId: callId,
            tool: tool.tool,
            kind: tool.kind,
            ...(tool.target !== undefined ? { target: tool.target } : {}),
          },
        });
        for (const path of tool.reads) this.ev(out, { type: 'file_read', payload: { path } });
        if (tool.tool === 'TodoWrite')
          this.ev(out, { type: 'todos_update', payload: { todos: todosFrom(args.todos) } });
      }
      const status = asString(call.status) ?? '';
      if (TERMINAL.has(status) && seen.tools.get(callId) === 'started') {
        seen.tools.set(callId, 'ended');
        this.pendingTools = Math.max(0, this.pendingTools - 1);
        const ok = status === 'success';
        if (ok)
          for (const path of tool.writes) this.ev(out, { type: 'file_write', payload: { path } });
        const shown = asString(call.resultDisplay);
        if (tool.kind === 'command' && shown) {
          this.ev(out, {
            type: 'tool_output',
            payload: { toolUseId: callId, tail: outputTail(shown), tool: tool.tool, isError: !ok },
          });
        }
        if (
          tool.command !== undefined &&
          status !== 'cancelled' &&
          isTestCommand(tool.command, '')
        ) {
          this.ev(out, {
            type: 'test_result',
            payload: { toolUseId: callId, command: clip(tool.command, 500), passed: ok },
          });
        }
        this.ev(out, { type: 'tool_result', payload: { toolUseId: callId, ok } });
      }
    }
    if (text.trim() !== '' && text !== seen.text) {
      seen.text = text;
      const t = clip(text, MAX_TEXT);
      this.ev(out, { type: 'message_delta', payload: { text: t } });
      this.ev(out, { type: 'message_done', payload: { text: t } });
    }
    // One message's tokens are counted once, into the turn it belongs to.
    const usage = geminiMessageUsage(m.tokens);
    if (usage) {
      const before = seen.usage;
      const next = before ? maxUsage(before, usage) : usage;
      if (this.turnOpen && seen.turn === this.turnSeq) {
        this.turnUsage = addUsage(this.turnUsage, before ? subtractUsage(next, before) : next);
      }
      seen.usage = next;
    }
    this.lastWasReply = text.trim() !== '' && [...seen.tools.values()].every((s) => s === 'ended');
  }
}
