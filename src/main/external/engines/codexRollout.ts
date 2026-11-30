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
import {
  codexResetTime,
  isLimitError,
  readRateLimits,
  type LimitReport,
  type LimitSnapshot,
} from '../../agents/engines/codexLimits';
import { isTestCommand } from '@shared/testCommand';
import {
  runsStraight,
  scriptCalls,
  scriptResult,
  scriptYieldMs,
  type ScriptCall,
} from './codexScript';
import {
  DEFAULT_SCRIPT_YIELD_MS,
  DEFAULT_YIELD_MS,
  UNKNOWN_POLICY,
  askPolicy,
  possibleScriptWait,
  possibleWait,
  type AskPolicy,
  type ScriptTurn,
} from './codexWaits';
import {
  isInjectedPrompt,
  type MonitorItem,
  type MonitorParser,
  type ParserWait,
} from './monitorTypes';

const MAX_TEXT = 20_000;
const SAME_RESET_MS = 10 * 60_000;

interface OpenCall {
  tool: CrewTool;
  // The test command it runs, when it is one.
  test?: string;
  calls: readonly ScriptCall[];
  script?: ScriptTurn;
  noted?: boolean;
  /** When it was written (ms since epoch); null until known */
  at: number | null;
  cell?: string;
}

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

/** A rollout tool call in Crew's words */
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

export function scriptTool(
  source: string,
  calls: readonly ScriptCall[],
  workspace: string,
): CrewTool {
  if (calls.some((c) => c.name === 'apply_patch')) {
    const inline = calls.map((c) => asString(c.args.input) ?? '').join('\n');
    // the patch may stand in a variable: its headers are found in the program's text
    const files = patchFiles(inline.includes('*** ') ? inline : source.replace(/\\n/g, '\n'));
    // (what was really written comes from patch_apply_end, not from the program)
    return { ...codexFileChange(files, workspace), writes: [] };
  }
  const commands = calls.flatMap((c) =>
    c.name === 'exec_command' || c.name === 'shell_command' || c.name === 'shell'
      ? [rolloutTool(c.name, c.args, workspace)]
      : [],
  );
  const first = commands[0];
  if (first) {
    const more = commands.length > 1 ? ` (+${commands.length - 1} more)` : '';
    return { ...first, ...(first.target !== undefined ? { target: first.target + more } : {}) };
  }
  const other = calls.find((c) => c.name !== 'update_plan') ?? calls[0];
  return other
    ? rolloutTool(other.name, other.args, workspace)
    : { tool: 'Script', kind: 'other', reads: [], writes: [] };
}

export function exitCodeIn(text: string): number | undefined {
  const m = text.match(
    /(?:Exit code|Process exited with code):?\s*(-?\d+)|"exit_code"\s*:\s*(-?\d+)/i,
  );
  return m ? Number(m[1] ?? m[2]) : undefined;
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
  private readonly open = new Map<string, OpenCall>();
  private readonly cells = new Map<string, OpenCall>();
  private metaSeen = false;
  private policy: AskPolicy = UNKNOWN_POLICY;
  private limits: LimitSnapshot | null = null;
  private toldLimit: LimitReport | null = null;
  private limitDue: LimitReport | null = null;
  // the time of the line being read (ms since epoch).
  private at: number | null = null;
  private model: string | null = null;
  // The cumulative total of the last token_count seen (only to tell a repeated event from a new
  // model call)
  private total: TokenUsage | undefined;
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

  waiting(now: number): ParserWait | null {
    if (!this.turnOpen) return null;
    let first: ParserWait | null = null;
    let oldest = true;
    for (const [id, call] of this.open) {
      const direct = call.calls[0];
      const possible = call.script
        ? possibleScriptWait(call.calls, this.policy, call.script)
        : direct
          ? possibleWait(direct, this.policy)
          : null;
      const since = (call.at ??= now);
      // (behind another open call it may be done already: its answer is only written after that
      // one's)
      if (possible && (oldest || possible.kind === 'question') && now - since >= possible.afterMs) {
        first = { waitId: id, kind: possible.kind, text: possible.text, since };
        break;
      }
      oldest = false;
    }
    return first;
  }

  skipped(): MonitorItem[] {
    const out: MonitorItem[] = [];
    for (const [id] of this.open)
      this.ev(out, { type: 'tool_result', payload: { toolUseId: id, ok: true } });
    this.open.clear();
    this.cells.clear();
    return out;
  }

  closeTurn(reason: 'done' | 'stopped' = 'done'): MonitorItem[] {
    const out: MonitorItem[] = [];
    this.endTurn(reason, out);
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
    const due = this.limitDue;
    this.limitDue = null;
    if (due) this.tellLimit(due, out);
  }

  // Say a limit once: Codex repeats its report after every model call.
  private tellLimit(limit: LimitReport, out: MonitorItem[]): void {
    const told = this.toldLimit;
    if (
      told &&
      told.status === limit.status &&
      told.limitType === limit.limitType &&
      Math.abs((told.resetsAt ?? 0) - (limit.resetsAt ?? 0)) < SAME_RESET_MS
    )
      return;
    if (!this.turnOpen) {
      this.limitDue = limit; // an event belongs to a turn
      return;
    }
    this.toldLimit = limit;
    this.ev(out, { type: 'usage_limit', payload: limit });
  }

  // The turn could not go on: a plan limit, or another error Codex names.
  private failTurn(error: Record<string, unknown> | null, out: MonitorItem[]): void {
    this.inside(out);
    const message = asString(error?.message);
    if (error === null || isLimitError(error)) {
      const known = this.limits?.rejected;
      const resetsAt =
        known?.resetsAt ??
        (message !== undefined ? codexResetTime(message, this.at ?? Date.now()) : undefined);
      this.toldLimit = null; // a refusal is always said, whatever was warned before
      this.tellLimit(
        { status: 'rejected', ...known, ...(resetsAt !== undefined ? { resetsAt } : {}) },
        out,
      );
    } else {
      this.ev(out, {
        type: 'error',
        payload: { message: clip(message ?? 'Codex stopped with an error.', 600) },
      });
    }
    this.endTurn('error', out);
  }

  private endTurn(reason: 'done' | 'stopped' | 'error', out: MonitorItem[]): void {
    if (!this.turnOpen && !this.pendingTurn) return;
    if (!this.turnOpen) this.inside(out);
    for (const [id] of this.open)
      this.ev(out, { type: 'tool_result', payload: { toolUseId: id, ok: reason === 'done' } });
    this.open.clear();
    this.cells.clear();
    this.limits = null;
    const usage = this.turnUsage;
    this.turnUsage = undefined;
    out.push({ kind: 'turn_end', reason, ...(usage ? { usage } : {}) });
    this.turnOpen = false;
    this.pendingTurn = false;
  }

  private record(record: Record<string, unknown>, out: MonitorItem[]): void {
    const payload = asRecord(record.payload) ?? {};
    const at = typeof record.timestamp === 'string' ? Date.parse(record.timestamp) : NaN;
    this.at = Number.isFinite(at) ? at : null;
    switch (record.type) {
      case 'session_meta': {
        // The first one is this file's own. A fork copies its parent's history, the parent's line
        // included.
        if (this.metaSeen) return;
        this.metaSeen = true;
        const source = payload.source;
        const originator = asString(payload.originator) ?? '';
        // a helper thread, or one of Codex's own (its approval reviewer, its memory)
        const helper =
          asRecord(source)?.subagent !== undefined || asRecord(source)?.internal !== undefined;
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
        this.policy = askPolicy(payload) ?? this.policy;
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
        const error = asRecord(p.error);
        if (error) this.failTurn(error, out);
        // an older CLI ends a refused turn without saying why: the report just before it does
        else if (this.limits?.reached === true && !last && !this.replied && this.inTurn)
          this.failTurn(null, out);
        else this.endTurn('done', out);
        return;
      }
      case 'thread_settings_applied':
        this.policy = askPolicy(asRecord(p.thread_settings) ?? {}) ?? this.policy;
        return;
      case 'patch_apply_end':
        // a patch inside a script (a direct one reports through its own call)
        if (p.success === true) this.nestedWrites(asString(p.call_id), p.changes, out);
        return;
      case 'item_completed':
        this.itemCompleted(asRecord(p.item) ?? {}, out);
        return;
      case 'turn_aborted':
        // stopped by an error, not by the user
        if (asRecord(p.error)) this.failTurn(asRecord(p.error), out);
        else this.endTurn('stopped', out);
        return;
      case 'token_count': {
        // Written once every call of the reply has its answer
        for (const [id, call] of this.open) {
          if (!call.noted) continue;
          this.open.delete(id);
          this.ev(out, { type: 'tool_result', payload: { toolUseId: id, ok: false } });
        }
        const info = asRecord(p.info);
        this.tokenCount(info);
        const last = asRecord(info?.last_token_usage);
        const window = asNumber(info?.model_context_window);
        const used = asNumber(last?.input_tokens);
        if (window && used !== undefined && this.inTurn) {
          this.inside(out);
          this.ev(out, { type: 'context_usage', payload: { used, window } });
        }
        const limits = readRateLimits(p.rate_limits);
        if (limits) {
          this.limits = limits;
          // only a warning: work may go on (paid credits). The turn's own end says whether the
          // limit stopped it.
          if (limits.warning) this.tellLimit(limits.warning, out);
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

  /** Files a patch inside a script changed */
  private nestedWrites(callId: string | undefined, changes: unknown, out: MonitorItem[]): void {
    if (!this.turnOpen || (callId !== undefined && this.open.has(callId))) return;
    const paths = Object.keys(asRecord(changes) ?? {}).slice(0, 50);
    const tool = codexFileChange(
      paths.map((path) => ({ path, kind: 'update' })),
      this.workspace(),
    );
    for (const path of tool.writes) this.ev(out, { type: 'file_write', payload: { path } });
  }

  private itemCompleted(item: Record<string, unknown>, out: MonitorItem[]): void {
    if (item.type === 'UserMessage') {
      const text = contentText(item.content);
      if (!isInjectedPrompt(text)) this.prompt(text, out);
      return;
    }
    const id = asString(item.id);
    if (!this.turnOpen || id === undefined || this.open.has(id)) return;
    if (item.type === 'FileChange') {
      if (item.status === undefined || item.status === null || item.status === 'completed')
        this.nestedWrites(id, item.changes, out);
      return;
    }
    if (item.type !== 'CommandExecution' || !Array.isArray(item.command)) return;
    const exit = asNumber(item.exit_code);
    const command = codexCommand(item.command as string[]).command ?? '';
    if (exit === undefined || !isTestCommand(command, '')) return;
    this.ev(out, {
      type: 'test_result',
      payload: { toolUseId: id, command: clip(command, 500), passed: exit === 0 },
    });
  }

  private reply(text: string, out: MonitorItem[]): void {
    this.replied = true;
    const t = clip(text, MAX_TEXT);
    this.ev(out, { type: 'message_delta', payload: { text: t } });
    this.ev(out, { type: 'message_done', payload: { text: t } });
  }

  private openCall(name: string, args: Record<string, unknown>): OpenCall {
    const at = this.at;
    const cell = name === 'wait' ? asString(args.cell_id) : undefined;
    const behind = cell !== undefined ? this.cells.get(cell) : undefined;
    // waiting for a script that went to the background: the same work goes on
    if (cell !== undefined && behind) {
      const yieldMs = asNumber(args.yield_time_ms) ?? DEFAULT_YIELD_MS;
      return { ...behind, at, cell, script: { yieldMs, straight: false, polled: true } };
    }
    const source = asString(args.input);
    if (/^ex(?:ec)$/.test(name) && args.cmd === undefined && args.command === undefined && source) {
      const calls = scriptCalls(source);
      const tool = scriptTool(source, calls, this.workspace());
      // one command, so its exit code is the script's
      const single = calls.filter((c) => c.name !== 'update_plan').length === 1;
      const test = single && tool.command !== undefined && isTestCommand(tool.command, '');
      const turn: ScriptTurn = {
        yieldMs: scriptYieldMs(source) ?? DEFAULT_SCRIPT_YIELD_MS,
        straight: runsStraight(source),
        polled: false,
      };
      return { tool, calls, script: turn, at, ...(test ? { test: tool.command as string } : {}) };
    }
    const tool = rolloutTool(name, args, this.workspace());
    return {
      tool,
      calls: [{ name: /^ex(?:ec)$/.test(name) ? 'exec_command' : name, args }],
      at,
      ...(tool.command !== undefined && isTestCommand(tool.command, '')
        ? { test: tool.command }
        : {}),
    };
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
        const call = this.openCall(name, args);
        const { tool } = call;
        this.inside(out);
        this.replied = false;
        this.open.set(id, call);
        this.ev(out, {
          type: 'tool_start',
          payload: {
            toolUseId: id,
            tool: tool.tool,
            kind: tool.kind,
            ...(tool.target !== undefined ? { target: tool.target } : {}),
          },
        });
        const plan =
          call.cell === undefined ? call.calls.find((c) => c.name === 'update_plan') : null;
        // (a plan a script builds from variables is not readable: the list stays as it was)
        if (plan && Array.isArray(plan.args.plan)) {
          this.ev(out, { type: 'todos_update', payload: { todos: todosFrom(plan.args.plan) } });
        }
        return;
      }
      case 'function_call_output':
      case 'custom_tool_call_output': {
        const id = asString(p.call_id);
        const call = id ? this.open.get(id) : undefined;
        if (!id || !call) return;
        const { tool } = call;
        let { ok, text } = outputStatus(p.output);
        let running = /^(?:.*\n){0,6}Process running with session ID/.test(text);
        if (call.script || call.cell !== undefined) {
          const result = scriptResult(text);
          if (call.cell === undefined && !result) {
            call.noted = true;
            return;
          }
          if (result) {
            running = result.status === 'running';
            ok = result.status !== 'failed';
            text = result.body;
            if (running && result.cell !== null) {
              if (call.cell === undefined) this.cells.set(result.cell, call);
            } else if (call.cell !== undefined) this.cells.delete(call.cell);
          }
        }
        this.open.delete(id);
        if (ok)
          for (const path of tool.writes) this.ev(out, { type: 'file_write', payload: { path } });
        if (tool.kind === 'command' && text.trim() !== '') {
          this.ev(out, {
            type: 'tool_output',
            payload: { toolUseId: id, tail: outputTail(text), tool: tool.tool, isError: !ok },
          });
        }
        // a test that still runs, or a script that does not say how it went, has no result to tell
        const exit = call.script ? exitCodeIn(text) : undefined;
        if (call.test !== undefined && !running && (exit !== undefined || !call.script)) {
          this.ev(out, {
            type: 'test_result',
            payload: {
              toolUseId: id,
              command: clip(call.test, 500),
              passed: ok && (exit === undefined || exit === 0),
            },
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
