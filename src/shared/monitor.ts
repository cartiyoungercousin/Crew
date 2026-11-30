import { isExternalAgent, type AgentState, type PendingApproval } from './agent';
import { toolLabel } from './approvalText';
import type { TokenUsage } from './events';
import { contextLabel, contextLevel, contextPercent } from './sessionMonitor';

/** The slice of an agent these helpers read (so tests need not build a whole AgentState) */
export type MonitorAgent = Pick<AgentState, 'config' | 'visual' | 'pendingApprovals'> &
  Partial<
    Pick<
      AgentState,
      | 'label'
      | 'busy'
      | 'taskTitle'
      | 'todos'
      | 'outputTail'
      | 'model'
      | 'context'
      | 'limit'
      | 'lastTest'
      | 'filesWritten'
      | 'tokens'
      | 'lastTurnUsage'
      | 'turnCount'
      | 'activeTool'
      | 'compacting'
    >
  >;

export type Attention = 'approval' | 'error';

export function attentionOf(
  agent: Pick<MonitorAgent, 'visual' | 'pendingApprovals'>,
): Attention | null {
  if (agent.pendingApprovals.length > 0 || agent.visual === 'needs_approval') return 'approval';
  if (agent.visual === 'error') return 'error';
  return null;
}

export const needsAttention = (agent: Pick<MonitorAgent, 'visual' | 'pendingApprovals'>): boolean =>
  attentionOf(agent) !== null;

export const needYouWords = (count: number): string => (count === 1 ? 'needs you' : 'need you');

export interface NeedsYouEntry {
  agentId: string;
  name: string;
  color: string;
  terminal: boolean;
  approval: PendingApproval;
  count: number;
  /** ms since epoch the oldest request was raised */
  since: number;
}

export function needsYouQueue(agents: readonly MonitorAgent[]): NeedsYouEntry[] {
  const entries: NeedsYouEntry[] = [];
  for (const agent of agents) {
    const oldest = oldestFirst(agent.pendingApprovals)[0];
    if (!oldest) continue;
    entries.push({
      agentId: agent.config.id,
      name: agent.config.name,
      color: agent.config.color,
      terminal: isExternalAgent(agent),
      approval: oldest,
      count: agent.pendingApprovals.length,
      since: oldest.ts,
    });
  }
  return stableSort(entries, (a, b) => a.since - b.since);
}

export interface PendingEntry {
  agentId: string;
  name: string;
  color: string;
  terminal: boolean;
  approval: PendingApproval;
}

// Every pending request of every agent (terminal sessions included), oldest first.
export function pendingApprovalsOldestFirst(agents: readonly MonitorAgent[]): PendingEntry[] {
  const all: PendingEntry[] = [];
  for (const agent of agents) {
    for (const approval of agent.pendingApprovals) {
      all.push({
        agentId: agent.config.id,
        name: agent.config.name,
        color: agent.config.color,
        terminal: isExternalAgent(agent),
        approval,
      });
    }
  }
  return stableSort(all, (a, b) => a.approval.ts - b.approval.ts);
}

function oldestFirst(list: readonly PendingApproval[]): PendingApproval[] {
  return stableSort([...list], (a, b) => a.ts - b.ts);
}

function stableSort<T>(items: T[], compare: (a: T, b: T) => number): T[] {
  return items
    .map((item, index) => ({ item, index }))
    .sort((a, b) => compare(a.item, b.item) || a.index - b.index)
    .map((x) => x.item);
}

export const waitedMs = (since: number, now: number): number => Math.max(0, now - since);

/** "0:07", "12:03", "1:02:03": the wait timer */
export function formatClock(ms: number): string {
  const total = Math.floor(Math.max(0, ms) / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const two = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`;
}

export function approvalSummary(
  approval: Pick<PendingApproval, 'tool' | 'kind' | 'target'>,
): string {
  const target = approval.target.replace(/\s+/g, ' ').trim();
  const short = target.length > 44 ? `${target.slice(0, 43).trimEnd()}…` : target;
  switch (approval.kind) {
    case 'command':
      return `Run ${short}`;
    case 'edit':
      return `${approval.tool === 'Write' ? 'Write' : 'Edit'} ${baseName(target)}`;
    case 'read':
      return `Read ${baseName(target)}`;
    case 'web':
      return approval.tool === 'WebSearch' ? `Search ${short}` : `Fetch ${hostOrText(target)}`;
    case 'subagent':
      return `Delegate ${short}`;
    default:
      return `${toolLabel(approval.tool)} ${short}`.trim();
  }
}

const MAX_CARD_OUTPUT_LINES = 8;
const MAX_LINE_CHARS = 200;
const MAX_CARD_FILES = 4;

/** the last `max` non-empty lines of an output tail, each cut to a sane width (the card wraps them) */
export function tailLines(
  text: string,
  max = MAX_CARD_OUTPUT_LINES,
  maxChars = MAX_LINE_CHARS,
): string[] {
  const lines = text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.replace(/\s+$/, ''))
    .filter((line) => line.trim() !== '');
  return lines
    .slice(-max)
    .map((line) => (line.length > maxChars ? `${line.slice(0, maxChars - 1)}…` : line));
}

const baseName = (path: string): string => {
  const trimmed = path.replace(/[\\/]+$/, '');
  const cut = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'));
  return cut >= 0 ? trimmed.slice(cut + 1) || trimmed : trimmed;
};

const hostOrText = (url: string): string => {
  try {
    return new URL(url).hostname || url;
  } catch {
    return url;
  }
};

export function filesChangedSummary(
  filesWritten: readonly string[] | undefined,
  max = MAX_CARD_FILES,
): { names: string[]; extra: number; total: number } {
  const unique = [...new Set((filesWritten ?? []).map((p) => p.replace(/\\/g, '/')))];
  const names = unique.slice(0, max).map((p) => baseName(p));
  return { names, extra: Math.max(0, unique.length - names.length), total: unique.length };
}

export function compactTokens(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '0';
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/.0$/, '')}M`;
  if (n >= 100_000) return `${Math.round(n / 1000)}k`;
  if (n >= 1000) return `${(n / 1000).toFixed(1).replace(/.0$/, '')}k`;
  return String(Math.round(n));
}

export function tokenSummary(usage: TokenUsage | null | undefined): string | null {
  if (!usage) return null;
  const fresh = usage.input + usage.cacheWrite;
  const total = fresh + usage.cacheRead + usage.output;
  if (total <= 0) return null;
  return `${compactTokens(total)} tokens · ${compactTokens(fresh)} new`;
}

export type TestLight = 'pass' | 'fail' | 'none';
export const testLight = (agent: Pick<MonitorAgent, 'lastTest'>): TestLight =>
  agent.lastTest ? (agent.lastTest.passed ? 'pass' : 'fail') : 'none';

export interface TodoProgress {
  done: number;
  total: number;
  percent: number;
}

export function todoProgress(todos: readonly { status: string }[] | undefined): TodoProgress {
  const total = todos?.length ?? 0;
  const done = todos?.filter((t) => t.status === 'completed').length ?? 0;
  return { done, total, percent: total === 0 ? 0 : Math.round((done / total) * 100) };
}

// What the hover card shows for one agent (everything is data the app already has).
export interface HoverCardModel {
  agentId: string;
  name: string;
  role: string;
  color: string;
  terminal: boolean;
  visual: AgentState['visual'];
  action: string;
  /** The first line of the user's last message */
  task: string;
  progress: TodoProgress;
  output: { lines: string[]; tool: string; isError: boolean } | null;
  files: { names: string[]; extra: number; total: number };
  test: TestLight;
  testCommand: string | null;
  context: { percent: number; label: string; level: 'ok' | 'warn' | 'high' } | null;
  tokens: string | null;
  model: string | null;
  waitingSince: number | null;
  approvals: PendingApproval[];
}

export function hoverCardModel(agent: AgentState): HoverCardModel {
  const approvals = oldestFirst(agent.pendingApprovals);
  return {
    agentId: agent.config.id,
    name: agent.config.name,
    role: agent.config.role,
    color: agent.config.color,
    terminal: isExternalAgent(agent),
    visual: agent.visual,
    action: agent.label,
    task: agent.taskTitle,
    progress: todoProgress(agent.todos),
    output: agent.outputTail
      ? {
          lines: tailLines(agent.outputTail.tail),
          tool: agent.outputTail.tool,
          isError: agent.outputTail.isError,
        }
      : null,
    files: filesChangedSummary(agent.filesWritten),
    test: testLight(agent),
    testCommand: agent.lastTest?.command ?? null,
    context: agent.context
      ? {
          percent: contextPercent(agent.context),
          label: contextLabel(agent.context),
          level: contextLevel(agent.context),
        }
      : null,
    tokens: tokenSummary(agent.lastTurnUsage),
    model: agent.model,
    waitingSince: approvals[0]?.ts ?? null,
    approvals,
  };
}

export interface UsageRow {
  agentId: string;
  name: string;
  color: string;
  terminal: boolean;
  turns: number;
  newTokens: number;
  cachedTokens: number;
  outputTokens: number;
  context: { percent: number; label: string; level: 'ok' | 'warn' | 'high' } | null;
  model: string | null;
  limit: {
    status: 'warning' | 'rejected';
    limitType: string | undefined;
    resetsAt: number | undefined;
  } | null;
}

export function usageRows(agents: readonly AgentState[]): UsageRow[] {
  return agents.map((a) => ({
    agentId: a.config.id,
    name: a.config.name,
    color: a.config.color,
    terminal: isExternalAgent(a),
    turns: a.turnCount,
    newTokens: (a.tokens?.input ?? 0) + (a.tokens?.cacheWrite ?? 0),
    cachedTokens: a.tokens?.cacheRead ?? 0,
    outputTokens: a.tokens?.output ?? 0,
    context: a.context
      ? {
          percent: contextPercent(a.context),
          label: contextLabel(a.context),
          level: contextLevel(a.context),
        }
      : null,
    model: a.model,
    limit: a.limit
      ? { status: a.limit.status, limitType: a.limit.limitType, resetsAt: a.limit.resetsAt }
      : null,
  }));
}

/** Total of every row (for the footer of the usage tab) */
export function usageTotals(rows: readonly UsageRow[]): {
  turns: number;
  newTokens: number;
  cachedTokens: number;
  outputTokens: number;
} {
  return rows.reduce(
    (sum, r) => ({
      turns: sum.turns + r.turns,
      newTokens: sum.newTokens + r.newTokens,
      cachedTokens: sum.cachedTokens + r.cachedTokens,
      outputTokens: sum.outputTokens + r.outputTokens,
    }),
    { turns: 0, newTokens: 0, cachedTokens: 0, outputTokens: 0 },
  );
}

export function defaultFocusAgent(agents: readonly MonitorAgent[]): string | null {
  const queue = needsYouQueue(agents);
  if (queue[0]) return queue[0].agentId;
  const errored = agents.find((a) => attentionOf(a) === 'error');
  if (errored) return errored.config.id;
  const busy = agents.find((a) => a.busy);
  return (busy ?? agents[0])?.config.id ?? null;
}
