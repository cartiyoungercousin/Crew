import type { AgentEvent, ApprovalDecision, TokenUsage, ToolKind } from './events';
import { foldAsked, foldFacts, type AskedCall, type TurnFacts } from './turnFacts';
import {
  baseName,
  clipLine,
  exitCodeOf,
  failedTestCount,
  firstLineOf,
  kindOfTool,
  outputFacts,
  plainLabel,
  redactSecrets,
  safeError,
  safeInput,
  safePreview,
  safePrompt,
  shortPath,
} from './runSafe';

export type RunOutcome = 'running' | 'done' | 'error' | 'denied' | 'stopped' | 'interrupted';

export const MAX_RUN_STEPS = 1200;
export const MAX_RUN_FILES = 60;
/** At most this many "note" marks per turn (a terminal can be chatty) */
const MAX_NOTES = 30;

export interface RunAsk {
  // when the card went up.
  at: number;
  // When it was answered (missing = never answered).
  answered?: number;
  decision?: ApprovalDecision;
  danger?: string;
}

// Counts read from a tool's result. The output itself is never kept.
export interface RunFacts {
  // Lines seen in the output (a Read: the file's line count).
  lines?: number;
  more?: boolean;
  exit?: number;
  tests?: 'passed' | 'failed';
  failed?: number;
}

export type RunMarkKind = 'error' | 'compaction' | 'limit' | 'instructions' | 'note';

export interface RunStep {
  /** Unique within the turn: the tool_use id for a tool, "m<seq>" / "k<seq>" / "g<seq>" otherwise */
  id: string;
  type: 'tool' | 'message' | 'mark';
  parent?: string;
  // First moment: when the agent asked for the tool (or started it, when nothing was asked).
  at: number;
  /** When the tool really started running (after an approval) */
  began?: number;
  end?: number;
  tool?: string;
  kind?: ToolKind;
  /** The SAFE input summary (a path, a command's first line, a URL's host and path) */
  input?: string;
  label: string;
  ok?: boolean;
  error?: string;
  denied?: boolean;
  blocked?: string;
  ask?: RunAsk;
  facts?: RunFacts;
  /** For a helper's Agent step: when the helper reported back, and whether it went well */
  helper?: { end?: number; ok?: boolean };
  mark?: RunMarkKind;
  /** For a reply: how long it was */
  chars?: number;
}

export interface RunTurn {
  v: 1;
  agentId: string;
  turnId: string;
  agentName: string;
  roomId: string | null;
  // A session in the user's terminal (read-only monitoring), not one of Crew's own agents.
  terminal: boolean;
  startedAt: number;
  endedAt?: number;
  outcome: RunOutcome;
  title: string;
  prompt: string;
  steps: RunStep[];
  dropped: number;
  /** Files the turn changed (workspace-relative where the agent said so) */
  files: string[];
  model?: string;
  usage?: TokenUsage;
  engine?: string;
  context?: { used: number; window: number };
  // the strongest plan-limit event the turn saw ('rejected' wins over 'warning').
  limit?: 'warning' | 'rejected';
}

export interface TurnSummary {
  agentId: string;
  turnId: string;
  agentName: string;
  roomId: string | null;
  terminal: boolean;
  title: string;
  startedAt: number;
  endedAt?: number;
  outcome: RunOutcome;
  durationMs: number;
  toolCount: number;
  failedCount: number;
  helperCount: number;
  fileCount: number;
  files: string[];
  extra?: RunExtras;
}

export const RUN_TITLE_MAX = 140;

export interface RunMeta {
  agentName: string;
  roomId: string | null;
  terminal: boolean;
  engine?: string;
}

type TurnStart = Extract<AgentEvent, { type: 'turn_start' }>;

export class RunBuilder {
  readonly turn: RunTurn;
  private readonly byId = new Map<string, RunStep>();
  private readonly requests = new Map<string, RunStep>();
  private readonly helpers = new Map<string, string>();
  private readonly unclaimed: RunStep[] = [];
  // Allowed requests whose tool_start has not come yet (the mock names the call twice).
  private readonly awaiting: RunStep[] = [];
  private seq = 0;
  private notes = 0;

  constructor(start: TurnStart, meta: RunMeta) {
    const first = firstLineOf(start.payload.userMessage);
    this.turn = {
      v: 1,
      agentId: start.agentId,
      turnId: start.turnId,
      agentName: clipLine(meta.agentName, 60),
      roomId: meta.roomId,
      terminal: meta.terminal,
      ...(meta.engine ? { engine: meta.engine } : {}),
      startedAt: start.ts,
      outcome: 'running',
      title: clipLine(redactSecrets(first), RUN_TITLE_MAX) || 'A new turn',
      prompt: safePrompt(start.payload.userMessage),
      steps: [],
      dropped: 0,
      files: [],
    };
  }

  private newStep(step: RunStep): RunStep | null {
    if (this.turn.steps.length >= MAX_RUN_STEPS) {
      this.turn.dropped += 1;
      return null;
    }
    this.turn.steps.push(step);
    this.byId.set(step.id, step);
    return step;
  }

  private parentOf(event: AgentEvent): string | undefined {
    if (event.parentId === undefined) return undefined;
    return this.helpers.get(event.parentId) ?? event.parentId;
  }

  private newTool(
    id: string,
    tool: string,
    kind: ToolKind,
    target: string | undefined,
    parent: string | undefined,
    ts: number,
  ): RunStep | null {
    const input = safeInput(tool, kind, target);
    const step = this.newStep({
      id,
      type: 'tool',
      ...(parent !== undefined ? { parent } : {}),
      at: ts,
      tool,
      kind,
      ...(input !== '' ? { input } : {}),
      label: plainLabel(tool, kind, input),
    });
    if (step && kind === 'subagent') this.unclaimed.push(step);
    return step;
  }

  push(event: AgentEvent): void {
    const ts = event.ts;
    switch (event.type) {
      case 'tool_request': {
        const p = event.payload;
        const known = this.byId.get(p.toolUseId);
        const step =
          known ?? this.newTool(p.toolUseId, p.tool, p.kind, p.target, this.parentOf(event), ts);
        if (!step) return;
        step.ask = {
          at: ts,
          ...(p.dangerReason ? { danger: clipLine(redactSecrets(p.dangerReason), 100) } : {}),
        };
        this.requests.set(p.requestId, step);
        return;
      }
      case 'approval_resolved': {
        const step = this.requests.get(event.payload.requestId);
        if (!step?.ask) return;
        step.ask.answered = ts;
        step.ask.decision = event.payload.decision;
        if (event.payload.decision === 'deny') {
          step.denied = true;
          step.ok = false;
          step.end = ts;
        } else {
          this.awaiting.push(step);
          if (this.awaiting.length > 20) this.awaiting.shift();
        }
        return;
      }
      case 'tool_start': {
        const p = event.payload;
        const parent = this.parentOf(event);
        let step = this.byId.get(p.toolUseId);
        if (!step) {
          step = this.adoptAnswered(p.tool, safeInput(p.tool, p.kind, p.target), parent);
          if (step) this.byId.set(p.toolUseId, step);
        }
        if (!step)
          step = this.newTool(p.toolUseId, p.tool, p.kind, p.target, parent, ts) ?? undefined;
        if (!step) return;
        const answered = step.ask?.answered;
        if (
          step.began === undefined ||
          (answered !== undefined && ts >= answered && step.began < answered)
        ) {
          step.began = ts;
        }
        if (step.at > ts) step.at = ts;
        return;
      }
      case 'tool_output': {
        const step = this.byId.get(event.payload.toolUseId);
        if (!step) return;
        const facts = outputFacts(event.payload.tool ?? step.tool ?? '', event.payload.tail);
        step.facts = {
          ...step.facts,
          lines: facts.lines,
          ...(facts.truncated ? { more: true } : {}),
        };
        if (step.kind === 'command') {
          const failed = failedTestCount(event.payload.tail);
          if (failed !== undefined) step.facts.failed = failed;
        }
        if (event.payload.isError && step.error === undefined) {
          const error = safeError(
            event.payload.tail
              .split(/\r?\n/)
              .filter((l) => l.trim() !== '')
              .at(-1),
          );
          if (error) step.error = error;
        }
        return;
      }
      case 'tool_result': {
        const step = this.byId.get(event.payload.toolUseId);
        if (!step) return;
        step.end = ts;
        step.ok = event.payload.ok;
        if (!event.payload.ok) {
          const error = safeError(event.payload.error);
          if (error) step.error = error;
          const exit = exitCodeOf(event.payload.error);
          if (exit !== undefined) step.facts = { ...step.facts, exit };
        }
        return;
      }
      case 'test_result': {
        const step = this.byId.get(event.payload.toolUseId);
        if (step) step.facts = { ...step.facts, tests: event.payload.passed ? 'passed' : 'failed' };
        return;
      }
      case 'file_write': {
        const path = shortPath(redactSecrets(event.payload.path), 200);
        const files = this.turn.files;
        if (path !== '' && !files.includes(path) && files.length < MAX_RUN_FILES) files.push(path);
        return;
      }
      case 'subagent_start': {
        const { subagentId, description } = event.payload;
        let step = this.byId.get(subagentId);
        if (!step || step.kind !== 'subagent') {
          // A helper named apart from its tool call (the practice agent)
          const wanted = clipLine(redactSecrets(description), 120);
          step = this.unclaimed.find((s) => s.input === wanted) ?? this.unclaimed[0] ?? undefined;
          if (!step) {
            step =
              this.newTool(
                subagentId,
                'Agent',
                'subagent',
                description,
                this.parentOf(event),
                ts,
              ) ?? undefined;
          }
        }
        if (!step) return;
        const at = this.unclaimed.indexOf(step);
        if (at >= 0) this.unclaimed.splice(at, 1);
        this.helpers.set(subagentId, step.id);
        step.helper = { ...step.helper };
        if (step.input === undefined || step.input === '') {
          const input = clipLine(redactSecrets(description), 120);
          if (input !== '') {
            step.input = input;
            step.label = plainLabel(step.tool ?? 'Agent', 'subagent', input);
          }
        }
        return;
      }
      case 'subagent_end': {
        const id = this.helpers.get(event.payload.subagentId) ?? event.payload.subagentId;
        const step = this.byId.get(id);
        if (!step) return;
        step.helper = { ...step.helper, end: ts, ok: event.payload.ok };
        return;
      }
      case 'message_done': {
        if (event.parentId !== undefined) return;
        const text = event.payload.text;
        if (text.trim() === '') return;
        const last = this.turn.steps.at(-1);
        const label = safePreview(text);
        if (last?.type === 'message' && last.label === label && last.chars === text.length) return;
        this.newStep({
          id: `m${++this.seq}`,
          type: 'message',
          at: ts,
          end: ts,
          label,
          chars: text.length,
        });
        return;
      }
      case 'error': {
        const label = safePreview(event.payload.message, 120) || 'Something went wrong';
        this.newStep({
          id: `k${++this.seq}`,
          type: 'mark',
          mark: 'error',
          ...(this.parentOf(event) !== undefined ? { parent: this.parentOf(event) } : {}),
          at: ts,
          end: ts,
          ok: false,
          label,
        });
        return;
      }
      case 'guard_block': {
        const p = event.payload;
        const kind = kindOfTool(p.tool);
        const input = safeInput(p.tool, kind, p.target);
        const parent = this.parentOf(event);
        this.newStep({
          id: `g${++this.seq}`,
          type: 'tool',
          ...(parent !== undefined ? { parent } : {}),
          at: ts,
          end: ts,
          tool: p.tool,
          kind,
          ...(input !== '' ? { input } : {}),
          label: plainLabel(p.tool, kind, input),
          ok: false,
          blocked: clipLine(redactSecrets(p.reason), 120) || 'Blocked by a guard rule',
        });
        return;
      }
      case 'compaction':
        if (event.payload.phase === 'end') {
          this.newStep({
            id: `k${++this.seq}`,
            type: 'mark',
            mark: 'compaction',
            at: ts,
            end: ts,
            label: 'Context compacted',
          });
        }
        return;
      case 'context_usage': {
        if (event.parentId !== undefined) return;
        const { used, window } = event.payload;
        if (window > 0 && used >= 0) {
          const had = this.turn.context;
          // the fullest moment, measured against its own window
          if (!had || used / window >= had.used / had.window) this.turn.context = { used, window };
        }
        return;
      }
      case 'usage_limit':
        if (this.turn.limit !== 'rejected') this.turn.limit = event.payload.status;
        if (event.payload.status === 'rejected') {
          this.newStep({
            id: `k${++this.seq}`,
            type: 'mark',
            mark: 'limit',
            at: ts,
            end: ts,
            ok: false,
            label: 'Usage limit reached',
          });
        }
        return;
      case 'instructions_loaded':
        this.newStep({
          id: `k${++this.seq}`,
          type: 'mark',
          mark: 'instructions',
          at: ts,
          end: ts,
          label: `Read ${baseName(event.payload.path)}`,
        });
        return;
      case 'note': {
        if (this.notes >= MAX_NOTES) return;
        this.notes += 1;
        this.newStep({
          id: `k${++this.seq}`,
          type: 'mark',
          mark: 'note',
          at: ts,
          end: ts,
          label: safePreview(event.payload.text, 90),
        });
        return;
      }
      case 'terminal_wait':
        if (!event.payload.waiting || this.notes >= MAX_NOTES) return;
        this.notes += 1;
        this.newStep({
          id: `k${++this.seq}`,
          type: 'mark',
          mark: 'note',
          at: ts,
          end: ts,
          label: safePreview(`Waited for you: ${event.payload.text}`, 90),
        });
        return;
      case 'model_info':
        if (this.turn.model === undefined) this.turn.model = clipLine(event.payload.model, 60);
        return;
      case 'turn_end':
        this.turn.outcome = event.payload.reason;
        this.turn.endedAt = ts;
        // a session seen through its transcript reports usage along the way (turn_usage), not on
        // its end
        if (event.payload.usage) this.turn.usage = event.payload.usage;
        return;
      case 'turn_usage':
        // the running total of the prompt (each event replaces the last)
        if (event.parentId !== undefined) return;
        this.turn.usage = { ...event.payload.usage };
        return;
      default:
        return;
    }
  }

  // an allowed request whose tool has not started: the call this tool_start belongs to, when it is
  // the same tool
  private adoptAnswered(
    tool: string,
    input: string,
    parent: string | undefined,
  ): RunStep | undefined {
    const at = this.awaiting.findIndex(
      (s) =>
        s.tool === tool &&
        (s.input ?? '') === input &&
        s.parent === parent &&
        s.began === undefined,
    );
    if (at < 0) return undefined;
    const [step] = this.awaiting.splice(at, 1);
    return step;
  }
}

const KEEP_PER_AGENT = 3;

export class RunTracker {
  private readonly builders = new Map<string, RunBuilder>();
  private readonly order = new Map<string, string[]>();

  constructor(private readonly describe: (agentId: string) => RunMeta | null) {}

  handle(event: AgentEvent): RunBuilder | null {
    const key = `${event.agentId}\u0000${event.turnId}`;
    if (event.type === 'turn_start') {
      const meta = this.describe(event.agentId) ?? {
        agentName: event.agentId,
        roomId: null,
        terminal: false,
      };
      const builder = new RunBuilder(event, meta);
      this.builders.set(key, builder);
      const list = [...(this.order.get(event.agentId) ?? []), key];
      while (list.length > KEEP_PER_AGENT) {
        const old = list.shift();
        if (old) this.builders.delete(old);
      }
      this.order.set(event.agentId, list);
      return builder;
    }
    const builder = this.builders.get(key);
    if (!builder) return null;
    builder.push(event);
    return builder;
  }

  get(agentId: string, turnId: string): RunBuilder | null {
    return this.builders.get(`${agentId}\u0000${turnId}`) ?? null;
  }

  running(): RunBuilder[] {
    return this.recent().filter((b) => b.turn.outcome === 'running');
  }

  recent(): RunBuilder[] {
    return [...this.builders.values()];
  }

  forgetTurn(agentId: string, turnId: string): void {
    const key = `${agentId}\u0000${turnId}`;
    this.builders.delete(key);
    const list = this.order.get(agentId);
    if (list)
      this.order.set(
        agentId,
        list.filter((k) => k !== key),
      );
  }

  forgetAgent(agentId: string): void {
    for (const key of this.order.get(agentId) ?? []) this.builders.delete(key);
    this.order.delete(agentId);
  }
}

// When a step stopped being busy: its end, or (for a helper) when the helper reported back,
// whichever is later
export function stepEnd(step: RunStep): number | undefined {
  const ends = [step.end, step.helper?.end].filter((t): t is number => t !== undefined);
  return ends.length === 0 ? undefined : Math.max(...ends);
}

export function stepFailed(step: RunStep): boolean {
  if (step.type === 'message') return false;
  if (step.type === 'mark') return step.mark === 'error';
  return step.ok === false && step.denied !== true && step.blocked === undefined;
}

export function lastActivity(turn: RunTurn): number {
  let last = turn.startedAt;
  for (const s of turn.steps) {
    last = Math.max(last, s.at, stepEnd(s) ?? 0, s.ask?.answered ?? 0);
  }
  return last;
}

export function summarizeRun(turn: RunTurn, now: number): TurnSummary {
  let toolCount = 0;
  let failedCount = 0;
  let helperCount = 0;
  for (const s of turn.steps) {
    if (s.type === 'tool') {
      toolCount += 1;
      if (s.kind === 'subagent') helperCount += 1;
      // Only tool calls count: an error mark is usually the same failure said a second time
      if (stepFailed(s)) failedCount += 1;
    }
  }
  const end = turn.endedAt ?? (turn.outcome === 'running' ? now : lastActivity(turn));
  return {
    agentId: turn.agentId,
    turnId: turn.turnId,
    agentName: turn.agentName,
    roomId: turn.roomId,
    terminal: turn.terminal,
    title: turn.title,
    startedAt: turn.startedAt,
    ...(turn.endedAt !== undefined ? { endedAt: turn.endedAt } : {}),
    outcome: turn.outcome,
    durationMs: Math.max(0, end - turn.startedAt),
    toolCount,
    failedCount,
    helperCount,
    fileCount: turn.files.length,
    files: turn.files.slice(0, 8),
  };
}

export function runSearchText(turn: RunTurn): string {
  const parts = new Set<string>();
  parts.add(turn.title);
  parts.add(turn.prompt.slice(0, 300));
  for (const file of turn.files) parts.add(file);
  for (const s of turn.steps) {
    if (s.tool) parts.add(s.tool);
    if (s.input && s.type === 'tool') parts.add(s.input);
    if (parts.size > 240) break;
  }
  return [...parts].join('\n').toLowerCase().slice(0, 2400);
}

export function stepDuration(step: RunStep): number | undefined {
  const end = stepEnd(step);
  if (end === undefined) return undefined;
  return Math.max(0, end - (step.began ?? step.at));
}

export function stepWait(step: RunStep): number | undefined {
  const ask = step.ask;
  if (!ask || ask.answered === undefined) return undefined;
  return Math.max(0, ask.answered - ask.at);
}

export interface RunTests {
  // how many test commands finished.
  runs: number;
  failedRuns: number;
  // What the LAST test command said: a turn that fixed its tests ends on "passed".
  last: 'passed' | 'failed';
  failedTests?: number;
  command?: string;
}

export interface RunExtras {
  usage?: TokenUsage;
  model?: string;
  tests?: RunTests;
  reply?: string;
  /** For a turn that went wrong: the first line of the failure */
  error?: string;
  facts?: TurnFacts;
  asked?: AskedCall[];
  engine?: string;
}

export function runExtras(turn: RunTurn): RunExtras {
  const extra: RunExtras = {};
  if (turn.usage) extra.usage = turn.usage;
  if (turn.model) extra.model = turn.model;
  if (turn.engine) extra.engine = turn.engine;
  extra.facts = foldFacts(turn);
  const asked = foldAsked(turn);
  if (asked.length > 0) extra.asked = asked;
  let runs = 0;
  let failedRuns = 0;
  let lastTest: RunStep | undefined;
  let lastFailed: RunStep | undefined;
  let reply: string | undefined;
  let error: string | undefined;
  for (const s of turn.steps) {
    if (s.type === 'message') {
      if (s.parent === undefined && s.label !== '') reply = s.label;
      continue;
    }
    if (s.type === 'mark') {
      if (s.mark === 'error' && s.label !== '') error = s.label;
      continue;
    }
    if (s.facts?.tests !== undefined) {
      runs += 1;
      lastTest = s;
      if (s.facts.tests === 'failed') {
        failedRuns += 1;
        lastFailed = s;
      }
    }
    if (stepFailed(s) && (s.error ?? s.label) !== '') error = s.error ?? s.label;
  }
  if (lastTest) {
    const lastFailedNow = lastTest.facts?.tests === 'failed';
    const pick = lastFailedNow ? lastTest : (lastFailed ?? lastTest);
    const failedTests = lastFailedNow ? pick.facts?.failed : undefined;
    extra.tests = {
      runs,
      failedRuns,
      last: lastFailedNow ? 'failed' : 'passed',
      ...(failedTests !== undefined ? { failedTests } : {}),
      ...(pick.input ? { command: pick.input } : {}),
    };
  }
  if (reply !== undefined) extra.reply = reply;
  if (error !== undefined && turn.outcome !== 'done') extra.error = error;
  return extra;
}
