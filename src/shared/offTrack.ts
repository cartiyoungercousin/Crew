import type { ToolKind, TokenUsage, AgentEvent } from './events';
import {
  CIRCLE_CALL_COUNT,
  CIRCLE_WINDOW_MS,
  EDIT_LOOP_COUNT,
  EDIT_LOOP_MIN_FAILURES,
  EDIT_LOOP_WINDOW_MS,
  LONG_RUNNING_TOOLS,
  OFF_TRACK_HISTORY,
  POLLING_TOOLS,
  REPEAT_FAIL_COUNT,
  REPEAT_FAIL_COUNT_WITH_PROGRESS,
  REPEAT_FAIL_PROGRESS_FILES,
  REPEAT_FAIL_WINDOW_MS,
  STALL_QUIET_MS,
  STALL_TOOL_MS,
  TOKEN_ALERT_LINGER_MS,
  TOKEN_HISTORY_TURNS,
  TOKEN_RATE_FLOOR_PER_MIN,
  TOKEN_RATE_MIN_MS,
  TOKEN_RATE_MIN_TOKENS,
  TOKEN_RATE_MIN_TURNS,
  TOKEN_RATE_MULTIPLE,
  TOKEN_TURN_ABSOLUTE,
} from './offTrackConfig';

export type OffTrackKind = 'failing' | 'circles' | 'stalled' | 'tokens';

export interface OffTrackFinding {
  kind: OffTrackKind;
  // Names the episode: the same trouble keeps its key while it lasts (the count in `reason` may
  // grow).
  key: string;
  reason: string;
  since: number;
}

export interface OffTrackAlert {
  /** Stable for the episode; what Dismiss names */
  id: string;
  agentId: string;
  helperId?: string;
  kind: OffTrackKind;
  reason: string;
  since: number;
}

export interface OffTrackContext {
  now: number;
  busy: boolean;
  waitingForOwner: boolean;
  usageLimited: boolean;
  compacting: boolean;
  helpersRunning: number;
  backgroundCommands: number;
  // the usual token rate of the room, when the agent has no history of its own (tokens a minute);
  // null = unknown
  typicalRatePerMin: number | null;
  stallQuietMs?: number;
  stallToolMs?: number;
}

const clean = (text: string): string => text.replace(/\s+/g, ' ').trim();

const clip = (text: string, max: number): string => {
  const c = clean(text);
  return c.length <= max ? c : `${c.slice(0, max - 1).trimEnd()}…`;
};

const slashes = (path: string): string => path.replace(/\\/g, '/');

export function baseOf(path: string): string {
  const p = slashes(path).replace(/\/+$/, '');
  return p.slice(p.lastIndexOf('/') + 1);
}

export function minutesText(ms: number): string {
  const minutes = Math.max(1, Math.round(ms / 60_000));
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m === 0 ? `${h} h` : `${h} h ${m} min`;
}

export function tokensText(tokens: number): string {
  if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (tokens >= 1000) return `${Math.round(tokens / 1000)}k`;
  return String(Math.round(tokens));
}

export function normalizeCommand(command: string): string {
  return clean(command)
    .replace(/^cd\s+\S+\s*(?:&&|;)\s*/i, '')
    .replace(/\s*2>&1\s*$/, '')
    .replace(/\d+/g, '#')
    .slice(0, 200);
}

function normalizeTarget(target: string): string {
  return slashes(clean(target)).toLowerCase();
}

export function failureSignature(tail: string): string {
  const lines = tail
    .split(/\r?\n/)
    .map((l) => clean(l))
    .filter((l) => l !== '' && !/^exit code \d+$/i.test(l));
  return lines
    .slice(-3)
    .join(' | ')
    .replace(/\d+/g, '#')
    .replace(/[a-z]:[\\/][^\s|]+|\/[\w.-]+(?:\/[\w.-]+)+/gi, '<path>')
    .slice(0, 160);
}

const TEST_FILE = String.raw`[^\s>:'"|()]+\.(?:test|spec)\.[cm]?[jt]sx?`;

export function failingTestFiles(tail: string): string[] {
  const found = new Set<string>();
  for (const m of tail.matchAll(
    new RegExp(String.raw`\bFAIL\s+(?:\|[^|\s]+\|\s+)?(${TEST_FILE})`, 'g'),
  )) {
    found.add(slashes(m[1] as string));
  }
  for (const m of tail.matchAll(/^(?:FAILED|ERROR)\s+([^\s:]+\.py)(?:::|\s)/gm)) {
    found.add(slashes(m[1] as string));
  }
  for (const m of tail.matchAll(/^FAIL\s+([\w./-]+)\s+[\d.]+s\s*$/gm)) {
    found.add(m[1] as string);
  }
  return [...found].slice(0, 6);
}

export function namesTestFile(command: string): boolean {
  return /(?:\.(?:test|spec)\.[cm]?[jt]sx?|(?:^|[\s/\\])test_\w+\.py|_test\.go)\b/i.test(command);
}

const LONG_RUNNING_COMMAND: readonly RegExp[] = [
  /\b(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?(?:dev|start|serve|watch|storybook|preview)\b/i,
  /(?:^|[\s;&|(])(?:vite|nodemon|ts-node-dev|webpack-dev-server|storybook|http-server|live-server|serve|ngrok|cloudflared|electron-vite\s+dev)(?=\s|$)/i,
  /--watch\b|\bwatch(?:man)?\b|\bnext\s+dev\b|\bwebpack\s+serve\b|\bflask\s+run\b|\buvicorn\b|\bgunicorn\b|\brails\s+s(?:erver)?\b/i,
  /\bdocker[\s-]compose\s+up\b|\btail\s+-f\b|\bsleep\s+\d|\bpython3?\s+-m\s+http\.server\b|\bnpx\s+serve\b|\bssh\b/i,
  /\bgh\s+run\s+watch\b|\bkubectl\s+(?:logs\s+-f|port-forward)\b|\bjournalctl\s+-f\b|\bcargo\s+watch\b/i,
];

export function isLongRunningCommand(command: string): boolean {
  return LONG_RUNNING_COMMAND.some((p) => p.test(command));
}

const POLLING_COMMAND =
  /^(?:sleep|git\s+(?:status|log|diff)|tail|gh\s+(?:run|pr|workflow)|ls|pwd|echo|date)\b/i;

const NOT_A_FAILURE =
  /doesn'?t want to proceed|user (?:rejected|denied|declined)|request interrupted|permission (?:to use .+ )?(?:has been )?denied|was blocked by|denied by (?:a )?(?:hook|guard|rule)|blocked by (?:a )?(?:hook|guard)/i;

export function kindOfTool(tool: string): ToolKind {
  switch (tool) {
    case 'Bash':
    case 'PowerShell':
      return 'command';
    case 'Edit':
    case 'Write':
    case 'MultiEdit':
    case 'NotebookEdit':
      return 'edit';
    case 'Read':
    case 'Glob':
    case 'Grep':
    case 'LS':
    case 'NotebookRead':
      return 'read';
    case 'WebFetch':
    case 'WebSearch':
      return 'web';
    case 'Task':
    case 'Agent':
      return 'subagent';
    default:
      return 'other';
  }
}

type Outcome = 'open' | 'ok' | 'failed' | 'skipped';

interface Call {
  id: string;
  tool: string;
  kind: ToolKind;
  target: string;
  // Same-call identity: tool + normalised target; null when the target is unknown (such a call
  // cannot repeat)
  key: string | null;
  startedAt: number;
  endedAt: number | null;
  outcome: Outcome;
  signature: string;
  isTest: boolean;
  testPassed: boolean | null;
  testFiles: string[];
}

function keyOf(kind: ToolKind, tool: string, target: string): string | null {
  if (target === '') return null;
  return kind === 'command'
    ? `cmd|${normalizeCommand(target)}`
    : `${tool}|${normalizeTarget(target)}`;
}

const LIFE: ReadonlySet<AgentEvent['type']> = new Set([
  'turn_start',
  'thinking',
  'tool_start',
  'tool_result',
  'tool_output',
  'file_read',
  'file_write',
  'subagent_start',
  'subagent_end',
  'message_delta',
  'message_done',
  'todos_update',
  'test_result',
  'error',
  'compaction',
]);

interface TurnFacts {
  id: string;
  startedAt: number;
  usage: TokenUsage | null;
  endedAt: number | null;
}

export function burnOf(usage: TokenUsage): number {
  return usage.input + usage.cacheWrite + usage.output;
}

const median = (values: readonly number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? (sorted[mid] as number)
    : ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2;
};

export class OffTrackTracker {
  private calls: Call[] = [];
  private readonly byId = new Map<string, Call>();
  private lastLifeAt: number | null = null;
  private turn: TurnFacts | null = null;
  private rates: number[] = [];

  get lastActivityAt(): number | null {
    return this.lastLifeAt;
  }

  get usualRatePerMin(): number | null {
    return this.rates.length >= TOKEN_RATE_MIN_TURNS ? median(this.rates) : null;
  }

  get turnRates(): readonly number[] {
    return this.rates;
  }

  observe(event: AgentEvent): void {
    if (LIFE.has(event.type)) this.lastLifeAt = event.ts;
    switch (event.type) {
      case 'turn_start':
        // A new prompt is the user stepping in: whatever pattern there was starts over
        if (event.parentId === undefined) {
          this.calls = [];
          this.byId.clear();
          this.turn = { id: event.turnId, startedAt: event.ts, usage: null, endedAt: null };
        }
        return;
      case 'turn_end':
        if (event.parentId === undefined) this.endTurn(event);
        return;
      case 'turn_usage':
        if (event.parentId === undefined) {
          this.turn ??= { id: event.turnId, startedAt: event.ts, usage: null, endedAt: null };
          this.turn.usage = event.payload.usage;
        }
        return;
      case 'tool_start': {
        const { toolUseId, tool, kind, target } = event.payload;
        if (this.byId.has(toolUseId)) return;
        this.add({
          id: toolUseId,
          tool,
          kind,
          target: target ?? '',
          startedAt: event.ts,
          outcome: 'open',
        });
        return;
      }
      case 'tool_output': {
        const p = event.payload;
        let call = this.byId.get(p.toolUseId);
        if (!call) {
          if (p.tool === undefined) return;
          // A transcript-read call: no start was seen, so it began and ended with its output.
          call = this.add({
            id: p.toolUseId,
            tool: p.tool,
            kind: kindOfTool(p.tool),
            target: p.command ?? p.target ?? '',
            startedAt: event.ts,
            outcome: 'open',
          });
        } else if (call.target === '' && (p.command ?? p.target) !== undefined) {
          call.target = (p.command ?? p.target) as string;
          call.key = keyOf(call.kind, call.tool, call.target);
        }
        call.endedAt = call.endedAt ?? event.ts;
        if (call.signature === '' && p.tail !== '') call.signature = failureSignature(p.tail);
        if (p.isError === true) this.fail(call, p.tail);
        else if (call.outcome !== 'failed') call.outcome = 'ok';
        if (call.isTest && p.isError === true) call.testFiles = failingTestFiles(p.tail);
        else if (p.isError === true && call.kind === 'command') {
          const files = failingTestFiles(p.tail);
          if (files.length > 0) {
            call.isTest = true;
            call.testPassed = false;
            call.testFiles = files;
            call.signature = `files:${[...files].sort().join(',')}`;
          }
        }
        return;
      }
      case 'tool_result': {
        const call = this.byId.get(event.payload.toolUseId);
        if (!call) return;
        call.endedAt = event.ts;
        if (!event.payload.ok) this.fail(call, event.payload.error ?? '');
        else if (call.outcome === 'open') call.outcome = 'ok';
        return;
      }
      case 'test_result': {
        const call = this.byId.get(event.payload.toolUseId);
        if (!call) return;
        call.isTest = true;
        call.testPassed = event.payload.passed;
        if (event.payload.passed && call.outcome !== 'skipped') call.outcome = 'ok';
        return;
      }
      default:
        return;
    }
  }

  private add(c: Pick<Call, 'id' | 'tool' | 'kind' | 'target' | 'startedAt' | 'outcome'>): Call {
    const call: Call = {
      ...c,
      key: keyOf(c.kind, c.tool, c.target),
      endedAt: null,
      signature: '',
      isTest: false,
      testPassed: null,
      testFiles: [],
    };
    this.calls.push(call);
    this.byId.set(call.id, call);
    while (this.calls.length > OFF_TRACK_HISTORY) {
      const old = this.calls.shift() as Call;
      this.byId.delete(old.id);
    }
    return call;
  }

  /** A failed result; one the user or a guard caused is skipped, not counted */
  private fail(call: Call, text: string): void {
    if (call.outcome === 'skipped' || NOT_A_FAILURE.test(text)) {
      call.outcome = 'skipped';
      return;
    }
    call.outcome = 'failed';
    if (call.signature === '' && text !== '') call.signature = failureSignature(text);
  }

  private endTurn(event: Extract<AgentEvent, { type: 'turn_end' }>): void {
    const turn = this.turn ?? {
      id: event.turnId,
      startedAt: event.ts,
      usage: null,
      endedAt: null,
    };
    turn.endedAt = event.ts;
    if (event.payload.usage) turn.usage = event.payload.usage;
    this.turn = turn;
    if (turn.usage) {
      const minutes = (event.ts - turn.startedAt) / 60_000;
      const burn = burnOf(turn.usage);
      // A turn with no length, or none that used anything, says nothing about how fast this agent
      // usually goes.
      if (minutes > 0.1 && burn > 0) {
        this.rates.push(burn / minutes);
        if (this.rates.length > TOKEN_HISTORY_TURNS) this.rates.shift();
      }
    }
  }

  evaluate(ctx: OffTrackContext): OffTrackFinding[] {
    const out: OffTrackFinding[] = [];
    const failing = this.repeatingFailure() ?? this.repeatingTestFile();
    if (failing) out.push(failing);
    const circles = this.callCircle(ctx.now) ?? this.editLoop(ctx.now);
    if (circles) out.push(circles);
    const tokens = this.tokenBurn(ctx);
    if (tokens) out.push(tokens);
    const stalled = this.stalled(ctx);
    if (stalled) out.push(stalled);
    return out;
  }

  // ---- 1. repeating failure

  /** Files edited (successfully) between two moments: what the agent changed while it kept failing */
  private editedBetween(from: number, to: number): Set<string> {
    const files = new Set<string>();
    for (const c of this.calls) {
      if (c.kind !== 'edit' || c.outcome === 'failed' || c.outcome === 'skipped') continue;
      if (c.startedAt >= from && c.startedAt <= to && c.target !== '')
        files.add(normalizeTarget(c.target));
    }
    return files;
  }

  private needed(streak: readonly Call[]): number {
    const oldest = streak[streak.length - 1] as Call;
    const newest = streak[0] as Call;
    const changed = this.editedBetween(oldest.startedAt, newest.startedAt);
    return changed.size >= REPEAT_FAIL_PROGRESS_FILES
      ? REPEAT_FAIL_COUNT_WITH_PROGRESS
      : REPEAT_FAIL_COUNT;
  }

  private repeatingFailure(): OffTrackFinding | null {
    // the keys of the latest few failed calls (a run that alternates between two commands is still
    // found)
    const keys: string[] = [];
    for (let i = this.calls.length - 1; i >= 0 && keys.length < 4; i--) {
      const c = this.calls[i] as Call;
      if (c.outcome === 'failed' && c.key !== null && !keys.includes(c.key)) keys.push(c.key);
    }
    let best: { streak: Call[]; need: number } | null = null;
    for (const key of keys) {
      const streak: Call[] = [];
      let newest: Call | null = null;
      for (let i = this.calls.length - 1; i >= 0; i--) {
        const c = this.calls[i] as Call;
        if (c.key !== key) continue;
        if (c.outcome === 'ok') break;
        if (c.outcome !== 'failed') continue; // still open, or skipped
        newest ??= c;
        const at = c.endedAt ?? c.startedAt;
        if ((newest.endedAt ?? newest.startedAt) - at > REPEAT_FAIL_WINDOW_MS) break;
        // it reads differently now: that is another failure, not the same one again
        if (c.signature !== '' && newest.signature !== '' && c.signature !== newest.signature)
          break;
        streak.push(c);
      }
      if (streak.length === 0) continue;
      const need = this.needed(streak);
      if (streak.length >= need && (best === null || streak.length > best.streak.length))
        best = { streak, need };
    }
    if (!best) return null;
    const first = best.streak[best.streak.length - 1] as Call;
    const latest = best.streak[0] as Call;
    const command = latest.kind === 'command';
    const what = command
      ? `\`${clip(latest.target, 48)}\``
      : `${latest.tool} ${clip(baseOf(latest.target), 40)}`;
    return {
      kind: 'failing',
      key: `failing:${first.key}`,
      reason: `${what} failed ${best.streak.length} times in a row`,
      since: first.endedAt ?? first.startedAt,
    };
  }

  private repeatingTestFile(): OffTrackFinding | null {
    const tests = this.calls.filter(
      (c) => c.isTest && (c.outcome === 'failed' || c.testPassed === true),
    );
    const latest = tests[tests.length - 1];
    if (!latest || latest.outcome !== 'failed') return null;
    let best: { file: string; streak: Call[] } | null = null;
    for (const file of latest.testFiles) {
      const streak: Call[] = [];
      for (let i = tests.length - 1; i >= 0; i--) {
        const c = tests[i] as Call;
        const lists = c.testFiles.includes(file);
        const whole = !namesTestFile(c.target);
        if (c.outcome === 'failed' && lists) {
          if (
            (latest.endedAt ?? latest.startedAt) - (c.endedAt ?? c.startedAt) >
            REPEAT_FAIL_WINDOW_MS
          )
            break;
          streak.push(c);
        } else if (c.outcome === 'failed') {
          if (whole) break;
        } else if (whole || c.target.toLowerCase().includes(baseOf(file).toLowerCase())) {
          break; // a passing run that covers the file
        }
      }
      if (
        streak.length >= this.needed(streak) &&
        (best === null || streak.length > best.streak.length)
      ) {
        best = { file, streak };
      }
    }
    if (!best) return null;
    const first = best.streak[best.streak.length - 1] as Call;
    return {
      kind: 'failing',
      key: `failing:file:${normalizeTarget(best.file)}`,
      reason: `${baseOf(best.file)} failed ${best.streak.length} runs in a row`,
      since: first.endedAt ?? first.startedAt,
    };
  }

  // ---- 2. going in circles

  private callCircle(now: number): OffTrackFinding | null {
    const keys: string[] = [];
    for (let i = this.calls.length - 1; i >= 0 && keys.length < 6; i--) {
      const c = this.calls[i] as Call;
      if (c.key !== null && !keys.includes(c.key) && this.canRepeat(c)) keys.push(c.key);
    }
    let best: Call[] | null = null;
    for (const key of keys) {
      const run: Call[] = [];
      let newest: Call | null = null;
      for (let i = this.calls.length - 1; i >= 0; i--) {
        const c = this.calls[i] as Call;
        // an edit or a passing test is progress: whatever came before it is another story
        if (c.kind === 'edit' && c.outcome !== 'failed' && c.outcome !== 'skipped') break;
        if (c.isTest && c.testPassed === true) break;
        if (c.key !== key) continue;
        if (c.outcome === 'failed') break;
        if (now - c.startedAt > CIRCLE_WINDOW_MS) break;
        newest ??= c;
        // the same call that printed something new is not going in circles
        if (c.signature !== '' && newest.signature !== '' && c.signature !== newest.signature)
          break;
        run.push(c);
      }
      if (run.length >= CIRCLE_CALL_COUNT && (best === null || run.length > best.length))
        best = run;
    }
    if (!best) return null;
    const latest = best[0] as Call;
    const first = best[best.length - 1] as Call;
    const what =
      latest.kind === 'command'
        ? `\`${clip(latest.target, 48)}\` ran`
        : latest.kind === 'read'
          ? `${latest.tool === 'Read' ? 'Read' : latest.tool} ${clip(baseOf(latest.target), 40)}`
          : `${latest.tool} ${clip(latest.target, 40)}`;
    return {
      kind: 'circles',
      key: `circles:${latest.key}`,
      reason:
        latest.kind === 'command'
          ? `${what} ${best.length} times with nothing new`
          : `${what} ${best.length} times with nothing new in between`,
      since: first.startedAt,
    };
  }

  /** A call that makes sense to repeat is not bookkeeping, not a helper, and not a polling command */
  private canRepeat(c: Call): boolean {
    if (c.kind === 'subagent' || c.kind === 'edit') return false;
    if (POLLING_TOOLS.has(c.tool)) return false;
    return !(c.kind === 'command' && POLLING_COMMAND.test(clean(c.target)));
  }

  private editLoop(now: number): OffTrackFinding | null {
    const edits = this.calls.filter(
      (c) =>
        c.kind === 'edit' &&
        c.outcome !== 'failed' &&
        c.outcome !== 'skipped' &&
        c.target !== '' &&
        now - c.startedAt <= EDIT_LOOP_WINDOW_MS,
    );
    if (edits.length < EDIT_LOOP_COUNT) return null;
    const byFile = new Map<string, Call[]>();
    for (const c of edits) {
      const k = normalizeTarget(c.target);
      byFile.set(k, [...(byFile.get(k) ?? []), c]);
    }
    for (const [file, list] of byFile) {
      // the file is what the agent is working on: nearly every edit of the span is to it
      if (list.length < EDIT_LOOP_COUNT || list.length < edits.length * 0.75) continue;
      const first = list[0] as Call;
      const failures = this.calls.filter(
        (c) => c.outcome === 'failed' && c.kind !== 'edit' && c.startedAt >= first.startedAt,
      ).length;
      if (failures < EDIT_LOOP_MIN_FAILURES) continue;
      return {
        kind: 'circles',
        key: `circles:edits:${file}`,
        reason: `${baseOf(first.target)} edited ${list.length} times in ${minutesText(now - first.startedAt)}, still failing`,
        since: first.startedAt,
      };
    }
    return null;
  }

  // ---- 3. stalled

  private stalled(ctx: OffTrackContext): OffTrackFinding | null {
    if (!ctx.busy || ctx.waitingForOwner || ctx.usageLimited || ctx.compacting) return null;
    // waiting on helpers or background commands is waiting, not stalling (they are judged on their
    // own)
    if (ctx.helpersRunning > 0 || ctx.backgroundCommands > 0) return null;
    const open = this.calls.filter((c) => c.outcome === 'open');
    if (open.length === 0) {
      if (
        this.lastLifeAt === null ||
        ctx.now - this.lastLifeAt < (ctx.stallQuietMs ?? STALL_QUIET_MS)
      ) {
        return null;
      }
      return {
        kind: 'stalled',
        key: 'stalled:quiet',
        reason: `No progress for ${minutesText(ctx.now - this.lastLifeAt)}`,
        since: this.lastLifeAt,
      };
    }
    // a call open far longer than usual, unless it is meant to run for a long time
    const slow = open
      .filter(
        (c) =>
          ctx.now - c.startedAt >= (ctx.stallToolMs ?? STALL_TOOL_MS) &&
          c.kind !== 'subagent' &&
          !LONG_RUNNING_TOOLS.has(c.tool) &&
          !(c.kind === 'command' && isLongRunningCommand(c.target)),
      )
      .sort((a, b) => a.startedAt - b.startedAt)[0];
    if (!slow) return null;
    const what =
      slow.kind === 'command' && slow.target !== '' ? `\`${clip(slow.target, 48)}\`` : slow.tool;
    return {
      kind: 'stalled',
      key: `stalled:tool:${slow.id}`,
      reason: `${what} has been running for ${minutesText(ctx.now - slow.startedAt)}`,
      since: slow.startedAt,
    };
  }

  // ---- 4. burning tokens

  private tokenBurn(ctx: OffTrackContext): OffTrackFinding | null {
    const turn = this.turn;
    if (!turn || turn.usage === null) return null; // unknown usage is never guessed
    if (turn.endedAt !== null && ctx.now - turn.endedAt > TOKEN_ALERT_LINGER_MS) return null;
    const burn = burnOf(turn.usage);
    if (burn >= TOKEN_TURN_ABSOLUTE) {
      return {
        kind: 'tokens',
        key: `tokens:${turn.id}`,
        reason:
          turn.endedAt === null
            ? `This turn has used ${tokensText(burn)} tokens`
            : `That turn used ${tokensText(burn)} tokens`,
        since: turn.startedAt,
      };
    }
    const usual = this.usualRatePerMin ?? ctx.typicalRatePerMin;
    const ms = (turn.endedAt ?? ctx.now) - turn.startedAt;
    if (usual === null || ms < TOKEN_RATE_MIN_MS || burn < TOKEN_RATE_MIN_TOKENS) return null;
    const rate = burn / (ms / 60_000);
    const baseline = Math.max(usual, TOKEN_RATE_FLOOR_PER_MIN);
    if (rate < baseline * TOKEN_RATE_MULTIPLE) return null;
    return {
      kind: 'tokens',
      key: `tokens:${turn.id}`,
      reason: `Using tokens ${Math.round(rate / baseline)}x faster than usual (${tokensText(burn)} so far)`,
      since: turn.startedAt,
    };
  }
}
