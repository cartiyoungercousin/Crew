import type { TokenUsage } from '@shared/events';
import {
  LineBuffer,
  asNumber,
  asRecord,
  asString,
  clip,
  codexCommand,
  codexFileChange,
  addUsage,
  codexUsage,
  contentText,
  outputTail,
  parseJsonLine,
  patchFiles,
  subtractUsage,
  todosFrom,
  type CrewTool,
  type EngineEvent,
} from '../../agents/engines/normalize';
import { isTestCommand } from '@shared/testCommand';
import { isInjectedPrompt, type MonitorItem, type MonitorParser } from './monitorTypes';

const MAX_TEXT = 20_000;

function parseArgs(raw: unknown): Record<string, unknown> {
  if (typeof raw === 'string') {
    try {
      return asRecord(JSON.parse(raw)) ?? { input: raw };
    } catch {
      return { input: raw };
    }
  }
  return asRecord(raw) ?? {};
}

export function rolloutTool(
  name: string,
  args: Record<string, unknown>,
  workspace: string,
): CrewTool {
  switch (name) {
    case 'shell':
    case 'shell_command':
    case 'local_shell':
    case 'exec_command': {
      const command = args.command ?? args.cmd ?? args.input;
      if (typeof command === 'string' || Array.isArray(command)) {
        return codexCommand(command as string | string[]);
      }
      return { tool: 'Bash', kind: 'command', reads: [], writes: [] };
    }
    case 'apply_patch': {
      const patch = asString(args.input) ?? asString(args.patch) ?? '';
      return codexFileChange(patchFiles(patch), workspace);
    }
    case 'update_plan':
      return { tool: 'TodoWrite', kind: 'other', reads: [], writes: [] };
    case 'web_search':
    case 'web_search_preview': {
      const query = asString(args.query);
      return {
        tool: 'WebSearch',
        kind: 'web',
        ...(query ? { target: clip(query, 500) } : {}),
        reads: [],
        writes: [],
      };
    }
    default:
      // the newer unified command tool is called just "ex" + "ec"
      if (/^ex(?:ec)$/.test(name)) return rolloutTool('exec_command', args, workspace);
      return { tool: name, kind: 'other', reads: [], writes: [] };
  }
}

export function outputStatus(output: unknown): { ok: boolean; text: string } {
  const text = contentText(output) || (typeof output === 'string' ? output : '');
  let body = text;
  let exit: number | undefined;
  const json = asRecord(
    (() => {
      try {
        return JSON.parse(text) as unknown;
      } catch {
        return null;
      }
    })(),
  );
  if (json) {
    body = asString(json.output) ?? text;
    exit = asNumber(asRecord(json.metadata)?.exit_code);
  }
  if (exit === undefined) {
    const m = text.match(/(?:Exit code|Process exited with code):?\s*(-?\d+)/i);
    if (m) exit = Number(m[1]);
  }
  return { ok: exit === undefined || exit === 0, text: body };
}

export class CodexRolloutParser implements MonitorParser {
  private readonly lines = new LineBuffer();
  private turnOpen = false;
  private pendingTurn = false;
  private readonly open = new Map<string, CrewTool & { test?: string }>();
  private model: string | null = null;
  private total: TokenUsage | undefined;
  /** What this turn's model calls cost so far (see `tokenCount`) */
  private turnUsage: TokenUsage | undefined;
  private replied = false;

  constructor(private readonly workspace: () => string) {}

  get inTurn(): boolean {
    return this.turnOpen || this.pendingTurn;
  }

  get looksIdle(): boolean {
    return !this.inTurn;
  }

  push(text: string): MonitorItem[] {
    const out: MonitorItem[] = [];
    for (const line of this.lines.push(text)) {
      const record = parseJsonLine(line);
      if (record) this.record(record, out);
    }
    return out;
  }

  closeTurn(): MonitorItem[] {
    const out: MonitorItem[] = [];
    this.endTurn('done', out);
    return out;
  }

  private ev(out: MonitorItem[], event: EngineEvent): void {
    out.push({ kind: 'event', event });
  }

  private inside(out: MonitorItem[], prompt = '(Started in the terminal.)'): void {
    if (this.turnOpen) return;
    this.turnOpen = true;
    this.pendingTurn = false;
    this.replied = false;
    out.push({ kind: 'turn_start', prompt });
  }

  private endTurn(reason: 'done' | 'stopped', out: MonitorItem[]): void {
    if (!this.turnOpen && !this.pendingTurn) return;
    if (!this.turnOpen) this.inside(out);
    for (const [id] of this.open)
      this.ev(out, { type: 'tool_result', payload: { toolUseId: id, ok: reason === 'done' } });
    this.open.clear();
    const usage = this.turnUsage;
    this.turnUsage = undefined;
    out.push({ kind: 'turn_end', reason, ...(usage ? { usage } : {}) });
    this.turnOpen = false;
    this.pendingTurn = false;
  }

  private record(record: Record<string, unknown>, out: MonitorItem[]): void {
    const payload = asRecord(record.payload) ?? {};
    switch (record.type) {
      case 'session_meta': {
        const source = payload.source;
        const originator = asString(payload.originator) ?? '';
        const helper = asRecord(source)?.subagent !== undefined;
        const headless = /^ex(?:ec)$/.test(String(source)) || /ex(?:ec)/i.test(originator);
        out.push({
          kind: 'meta',
          ...(asString(payload.id) ? { sessionId: asString(payload.id) as string } : {}),
          ...(asString(payload.cwd) ? { cwd: asString(payload.cwd) as string } : {}),
          ...(helper || headless ? { skip: true } : {}),
        });
        return;
      }
      case 'turn_context': {
        const model = asString(payload.model);
        if (model && model !== this.model) {
          this.model = model;
          this.ev(out, { type: 'model_info', payload: { model } });
        }
        return;
      }
      case 'event_msg':
        this.eventMsg(payload, out);
        return;
      case 'response_item':
        this.responseItem(payload, out);
        return;
      default:
        return;
    }
  }

  private eventMsg(p: Record<string, unknown>, out: MonitorItem[]): void {
    switch (p.type) {
      case 'task_started':
      case 'turn_started':
        if (this.turnOpen) this.endTurn('stopped', out);
        this.pendingTurn = true;
        return;
      case 'user_message': {
        const text = asString(p.message);
        if (text && !isInjectedPrompt(text)) this.prompt(text, out);
        return;
      }
      case 'task_complete':
      case 'turn_complete': {
        const last = asString(p.last_agent_message);
        if (last && !this.replied) {
          this.inside(out);
          this.reply(last, out);
        }
        this.endTurn('done', out);
        return;
      }
      case 'turn_aborted':
        this.endTurn('stopped', out);
        return;
      case 'token_count': {
        const info = asRecord(p.info);
        this.tokenCount(info);
        const last = asRecord(info?.last_token_usage);
        const window = asNumber(info?.model_context_window);
        const used = asNumber(last?.input_tokens);
        if (window && used !== undefined && this.inTurn) {
          this.inside(out);
          this.ev(out, { type: 'context_usage', payload: { used, window } });
        }
        const limits = asRecord(p.rate_limits);
        const primary = asRecord(limits?.primary);
        const percent = asNumber(primary?.used_percent);
        const resets = asNumber(primary?.resets_at);
        const reached = limits?.rate_limit_reached_type;
        if (
          (reached !== null && reached !== undefined) ||
          (percent !== undefined && percent >= 90)
        ) {
          this.ev(out, {
            type: 'usage_limit',
            payload: {
              status: reached !== null && reached !== undefined ? 'rejected' : 'warning',
              ...(resets !== undefined ? { resetsAt: resets * 1000 } : {}),
            },
          });
        }
        return;
      }
      default:
        return;
    }
  }

  private tokenCount(info: Record<string, unknown> | null): void {
    const total = codexUsage(info?.total_token_usage);
    if (!total) return;
    const previous = this.total;
    this.total = total;
    if (
      previous &&
      previous.input === total.input &&
      previous.cacheRead === total.cacheRead &&
      previous.cacheWrite === total.cacheWrite &&
      previous.output === total.output
    ) {
      return;
    }
    const call =
      codexUsage(info?.last_token_usage) ?? (previous ? subtractUsage(total, previous) : total);
    this.turnUsage = addUsage(this.turnUsage, call);
  }

  private prompt(text: string, out: MonitorItem[]): void {
    if (this.turnOpen) return;
    this.inside(out, clip(text, MAX_TEXT));
  }

  private reply(text: string, out: MonitorItem[]): void {
    this.replied = true;
    const t = clip(text, MAX_TEXT);
    this.ev(out, { type: 'message_delta', payload: { text: t } });
    this.ev(out, { type: 'message_done', payload: { text: t } });
  }

  private responseItem(p: Record<string, unknown>, out: MonitorItem[]): void {
    switch (p.type) {
      case 'message': {
        const text = contentText(p.content);
        if (p.role === 'user') {
          if (!isInjectedPrompt(text)) this.prompt(text, out);
          return;
        }
        if (p.role !== 'assistant' || text.trim() === '') return;
        this.inside(out);
        this.reply(text, out);
        return;
      }
      case 'reasoning':
        this.inside(out);
        this.ev(out, { type: 'thinking', payload: {} });
        return;
      case 'function_call':
      case 'custom_tool_call':
      case 'local_shell_call': {
        const id = asString(p.call_id) ?? asString(p.id);
        const name =
          asString(p.name) ?? (p.type === 'local_shell_call' ? 'local_shell' : undefined);
        if (!id || !name) return;
        const args =
          p.type === 'custom_tool_call' ? { input: p.input } : parseArgs(p.arguments ?? p.action);
        const tool = rolloutTool(name, args, this.workspace());
        this.inside(out);
        this.replied = false;
        this.open.set(id, {
          ...tool,
          ...(tool.command !== undefined && isTestCommand(tool.command, '')
            ? { test: tool.command }
            : {}),
        });
        this.ev(out, {
          type: 'tool_start',
          payload: {
            toolUseId: id,
            tool: tool.tool,
            kind: tool.kind,
            ...(tool.target !== undefined ? { target: tool.target } : {}),
          },
        });
        if (name === 'update_plan') {
          this.ev(out, { type: 'todos_update', payload: { todos: todosFrom(args.plan) } });
        }
        return;
      }
      case 'function_call_output':
      case 'custom_tool_call_output': {
        const id = asString(p.call_id);
        const tool = id ? this.open.get(id) : undefined;
        if (!id || !tool) return;
        this.open.delete(id);
        const { ok, text } = outputStatus(p.output);
        if (ok)
          for (const path of tool.writes) this.ev(out, { type: 'file_write', payload: { path } });
        if (tool.kind === 'command' && text.trim() !== '') {
          this.ev(out, {
            type: 'tool_output',
            payload: { toolUseId: id, tail: outputTail(text), tool: tool.tool, isError: !ok },
          });
        }
        if (tool.test !== undefined) {
          this.ev(out, {
            type: 'test_result',
            payload: { toolUseId: id, command: clip(tool.test, 500), passed: ok },
          });
        }
        this.ev(out, { type: 'tool_result', payload: { toolUseId: id, ok } });
        return;
      }
      default:
        return;
    }
  }
}
