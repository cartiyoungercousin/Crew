import { isExternalAgent, type AgentState, type PendingApproval, type TerminalWait, type VisualState } from './agent';
import {
  attentionOf,
  approvalSummary,
  tokenSummary,
  todoProgress,
  type TodoProgress,
} from './monitor';
import { helperRows, type HelperRow } from './helpers';
import { engineLabel } from './engines';
import { folderName, roomOfAgent, type Room } from './rooms';
import { contextLabel, contextLevel, contextPercent, type ContextLevel } from './sessionMonitor';
import { isTestCommand } from './testCommand';
import { TIMELINE_CAPACITY, type TimelineEntry } from './timeline';
import type { ReviewItem } from './review';
import type { OffTrackAlert } from './offTrack';

export type DashStatus = 'waiting' | 'error' | 'working' | 'thinking' | 'done' | 'idle' | 'blocked';

export const DASH_STATUS_TEXT: Readonly<Record<DashStatus, string>> = {
  waiting: 'Waiting for you',
  error: 'Error',
  working: 'Working',
  thinking: 'Thinking',
  done: 'Done',
  idle: 'Idle',
  blocked: 'Blocked',
};

export function dashStatusOf(agent: Pick<AgentState, 'visual' | 'pendingApprovals'>): DashStatus {
  if (attentionOf(agent) === 'approval') return 'waiting';
  switch (agent.visual) {
    case 'error':
      return 'error';
    case 'blocked':
      return 'blocked';
    case 'thinking':
      return 'thinking';
    case 'reading':
    case 'editing':
    case 'running':
    case 'web':
    case 'subagent':
      return 'working';
    case 'done':
      return 'done';
    case 'needs_approval':
      return 'waiting';
    default:
      return 'idle';
  }
}

export type DashBucket = 0 | 1 | 2;

export function bucketOf(status: DashStatus): DashBucket {
  if (status === 'waiting' || status === 'error') return 0;
  if (status === 'working' || status === 'thinking') return 1;
  return 2;
}

const lowerFirst = (text: string): string => text.charAt(0).toLowerCase() + text.slice(1);

const clean = (text: string): string => text.replace(/\s+/g, ' ').trim();

const clip = (text: string, max: number): string => {
  const c = clean(text);
  return c.length <= max ? c : `${c.slice(0, max - 1).trimEnd()}…`;
};

const slashes = (path: string): string => path.replace(/\\/g, '/');

const baseOf = (path: string): string => {
  const p = slashes(path).replace(/\/+$/, '');
  return p.slice(p.lastIndexOf('/') + 1);
};

export function relativePath(path: string, workspace: string): string {
  const p = slashes(path);
  const root = slashes(workspace).replace(/\/+$/, '');
  if (root !== '' && p.toLowerCase().startsWith(`${root.toLowerCase()}/`))
    return p.slice(root.length + 1);
  return p;
}

const unique = (list: readonly string[] | undefined): string[] => [
  ...new Set((list ?? []).map(slashes)),
];

function expandName(name: string, paths: readonly string[], workspace: string): string {
  const match = paths.find((p) => baseOf(p).toLowerCase() === name.toLowerCase());
  return match ? relativePath(match, workspace) : name;
}

export function terminalWaitText(wait: Pick<TerminalWait, 'kind' | 'text'>): string {
  const text = clip(wait.text, 120);
  if (text === '')
    return wait.kind === 'question' ? 'Asks you something' : 'Waits for your approval';
  return wait.kind === 'question' ? `Asks: ${text}` : `Wants a yes to: ${text}`;
}

export type ActivityAgent = Pick<
  AgentState,
  | 'visual'
  | 'label'
  | 'pendingApprovals'
  | 'filesRead'
  | 'filesWritten'
  | 'compacting'
  | 'subagents'
  | 'config'
> &
  Partial<Pick<AgentState, 'terminalWait'>>;

export function activityOf(agent: ActivityAgent): string {
  const label = clean(agent.label);
  const workspace = agent.config.workspacePath;
  const approvals = [...agent.pendingApprovals].sort((a, b) => a.ts - b.ts);
  const first = approvals[0];
  if (first) {
    const more = approvals.length > 1 ? ` (+${approvals.length - 1} more)` : '';
    return `Asking to ${lowerFirst(approvalSummary(first))}${more}`;
  }
  switch (agent.visual) {
    case 'needs_approval':
      return agent.terminalWait ? terminalWaitText(agent.terminalWait) : 'Waiting for you';
    case 'error': {
      if (label === '' || /^error$/i.test(label)) return 'Stopped with an error';
      return clip(label.replace(/`/g, ''), 90);
    }
    case 'blocked': {
      if (label === '' || /^blocked$/i.test(label)) return 'Stopped after a request was denied';
      return clip(label.replace(/`/g, ''), 90);
    }
    case 'editing': {
      const name = /^(?:Editing|Writing) (.+)$/.exec(label)?.[1];
      if (!name || /^files$/i.test(name)) return 'Editing files';
      return `Editing ${expandName(name, unique(agent.filesWritten), workspace)}`;
    }
    case 'reading': {
      const read = unique(agent.filesRead);
      if (read.length >= 2) return `Reading ${read.length} files`;
      const name = /^Reading (.+)$/.exec(label)?.[1];
      if (!name || /^files$/i.test(name)) return 'Reading files';
      return `Reading ${expandName(name, read, workspace)}`;
    }
    case 'running': {
      const command = /^Running `(.*)`$/.exec(label)?.[1];
      if (command === undefined) return 'Running a command';
      return isTestCommand(command) ? 'Running tests' : `Running ${command}`;
    }
    case 'web': {
      const host = /^Fetching (.+)$/.exec(label)?.[1];
      return host ? `Fetching ${host}` : 'Searching the web';
    }
    case 'subagent': {
      const helpers = agent.subagents;
      const one = helpers[0];
      if (one) {
        const lead =
          helpers.length === 1 ? 'A helper is working' : `${helpers.length} helpers are working`;
        return `${lead}: ${clip(one.description, 60)}`;
      }
      return label !== '' ? clip(label, 90) : 'Delegating a task';
    }
    case 'thinking': {
      if (agent.compacting) return 'Compacting the conversation';
      if (/^Writing reply/i.test(label)) return 'Writing a reply';
      if (/^Planning/i.test(label)) return 'Planning the work';
      if (label === '' || /^Thinking/i.test(label)) return 'Thinking';
      return clip(label, 90); // a note the agent printed
    }
    case 'done':
      return 'Finished the turn';
    default:
      return /^Stopped$/i.test(label) ? 'Stopped by you' : 'Waiting for a message';
  }
}

export function previewOf(messages: readonly { role: string; text: string }[], max = 240): string {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i]!;
    if (m.role !== 'assistant') continue;
    const text = m.text
      .replace(/```[\s\S]*?```/g, ' ')
      .replace(/^\s{0,3}#{1,6}\s+/gm, '')
      .replace(/[*_`>]+/g, '')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
    const flat = clean(text);
    if (flat !== '') return clip(flat, max);
  }
  return '';
}

export const isTurnStart = (e: TimelineEntry): boolean =>
  e.kind === 'turn' && e.text.startsWith('Started');
export const isTurnEnd = (e: TimelineEntry): boolean =>
  e.kind === 'turn' && !e.text.startsWith('Started');

// What the user can see of an agent's timing.
export interface AgentTiming {
  stateSince: number | null;
  /** When the current (or latest) turn started */
  turnStartedAt: number | null;
  /** When the latest turn ended; null while it runs */
  turnEndedAt: number | null;
}

export interface ObservedClock {
  visual: VisualState;
  /** When the visual state last changed, as an event's timestamp; null when only a snapshot was seen */
  since: number | null;
  turnStartedAt: number | null;
  turnEndedAt: number | null;
}

export function resolveTiming(
  agent: Pick<AgentState, 'busy' | 'pendingApprovals' | 'visual'>,
  observed: ObservedClock | undefined,
  agentTimeline: readonly TimelineEntry[],
): AgentTiming {
  const newest = (pick: (e: TimelineEntry) => boolean): number | null =>
    agentTimeline.find(pick)?.ts ?? null; // newest first
  const turnStartedAt = observed?.turnStartedAt ?? newest(isTurnStart);
  const lastEnd = observed?.turnEndedAt ?? newest(isTurnEnd);
  // an end that is older than the start belongs to the turn before
  const turnEndedAt =
    agent.busy || (turnStartedAt !== null && lastEnd !== null && lastEnd < turnStartedAt)
      ? null
      : lastEnd;
  const oldestApproval = [...agent.pendingApprovals].sort((a, b) => a.ts - b.ts)[0]?.ts ?? null;
  const live =
    observed && observed.visual === agent.visual && observed.since !== null ? observed.since : null;
  const stateSince = oldestApproval ?? live ?? (agent.busy ? turnStartedAt : turnEndedAt);
  return { stateSince, turnStartedAt, turnEndedAt };
}

export function startOfDay(now: number): number {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export function turnsStartedToday(
  timeline: readonly TimelineEntry[],
  agentId: string,
  dayStart: number,
): { count: number; atLeast: boolean } {
  const count = timeline.filter(
    (e) => e.agentId === agentId && e.ts >= dayStart && isTurnStart(e),
  ).length;
  const oldest = timeline[timeline.length - 1];
  const atLeast =
    timeline.length >= TIMELINE_CAPACITY && oldest !== undefined && oldest.ts >= dayStart;
  return { count, atLeast };
}

// Approvals answered today ("You allowed / always allowed / denied"), with the same "at least"
// caveat.
export function approvalsAnsweredToday(
  timeline: readonly TimelineEntry[],
  dayStart: number,
): { count: number; atLeast: boolean } {
  const count = timeline.filter(
    (e) =>
      e.kind === 'approval' &&
      e.ts >= dayStart &&
      /^You (allowed|always allowed|denied)/.test(e.text),
  ).length;
  const oldest = timeline[timeline.length - 1];
  const atLeast =
    timeline.length >= TIMELINE_CAPACITY && oldest !== undefined && oldest.ts >= dayStart;
  return { count, atLeast };
}

export function recentEvents(
  timeline: readonly TimelineEntry[],
  agentId: string,
  max = 10,
): TimelineEntry[] {
  const out: TimelineEntry[] = [];
  for (const e of timeline) {
    if (e.agentId !== agentId) continue;
    out.push(e);
    if (out.length >= max) break;
  }
  return out;
}

export function formatSpan(ms: number): string {
  const total = Math.floor(Math.max(0, ms) / 1000);
  if (total < 60) return `${total}s`;
  const minutes = Math.floor(total / 60);
  if (minutes < 10) return `${minutes}:${String(total % 60).padStart(2, '0')}`;
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ${String(minutes % 60).padStart(2, '0')}m`;
  return `${Math.floor(hours / 24)}d`;
}

export type RowOrigin = { kind: 'mine' };

export interface DashRow {
  key: string;
  origin: RowOrigin;
  // A row that can only be looked at: no Stop, no Allow / Deny. Always false for the user's own
  // agents.
  readOnly: boolean;
  agentId: string;
  name: string;
  role: string;
  color: string;
  characterId: string | null;
  terminal: boolean;
  engine: string;
  roomId: string | null;
  roomName: string;
  status: DashStatus;
  statusText: string;
  visual: VisualState;
  activity: string;
  task: string;
  // The agent's own task list progress, or null when it has none.
  steps: TodoProgress | null;
  timing: AgentTiming;
  // What the agent said last, flattened (1-2 lines when drawn).
  preview: string;
  filesChanged: string[];
  filesRead: string[];
  turnsToday: { count: number; atLeast: boolean };
  usage: string | null;
  context: { percent: number; label: string; level: ContextLevel } | null;
  model: string | null;
  isolated: { baseBranch: string | null; folder: string } | null;
  folder: string;
  approvals: PendingApproval[];
  busy: boolean;
  // Stop makes sense: a turn is running and it is not a terminal session.
  canStop: boolean;
  bucket: DashBucket;
  helpers: HelperRow[];
  /** Why the agent looks off track (the alert of the agent itself, not a helper's), or absent */
  offTrack?: { id: string; reason: string };
  order: number;
}

export interface DashInputs {
  agents: readonly AgentState[];
  rooms: readonly Room[];
  timeline: readonly TimelineEntry[];
  reviews: readonly ReviewItem[];
  observed: ReadonlyMap<string, ObservedClock>;
  /** The agents that look off track (main's list; absent = none) */
  offTrack?: readonly OffTrackAlert[];
  dayStart: number;
}

export function activityWithReason(
  agent: ActivityAgent,
  agentTimeline: readonly TimelineEntry[],
): string {
  const plain = activityOf(agent);
  const generic =
    agent.visual === 'error' ? 'Stopped with an error' : 'Stopped after a request was denied';
  if ((agent.visual !== 'error' && agent.visual !== 'blocked') || plain !== generic) return plain;
  const kinds: readonly TimelineEntry['kind'][] =
    agent.visual === 'error' ? ['error', 'limit'] : ['guard'];
  const why = agentTimeline.find((e) => kinds.includes(e.kind));
  return why ? clip(why.text, 90) : plain;
}

function rowOf(
  agent: AgentState,
  index: number,
  roomName: string,
  roomId: string | null,
  inputs: DashInputs,
  agentTimeline: readonly TimelineEntry[],
): DashRow {
  const terminal = isExternalAgent(agent);
  const status = dashStatusOf(agent);
  const workspace = agent.config.workspacePath;
  const changed = unique(agent.filesWritten).map((p) => relativePath(p, workspace));
  const read = unique(agent.filesRead).map((p) => relativePath(p, workspace));
  const todos = todoProgress(agent.todos);
  const worktree = agent.config.worktreeOf;
  return {
    key: `mine:${agent.config.id}`,
    origin: { kind: 'mine' },
    readOnly: false,
    agentId: agent.config.id,
    name: agent.config.name,
    role: agent.config.role,
    color: agent.config.color,
    characterId: agent.config.characterId ?? null,
    terminal,
    engine: engineLabel(agent.config),
    roomId,
    roomName,
    status,
    statusText: DASH_STATUS_TEXT[status],
    visual: agent.visual,
    activity: activityWithReason(agent, agentTimeline),
    task: agent.taskTitle,
    steps: todos.total > 0 ? todos : null,
    timing: resolveTiming(agent, inputs.observed.get(agent.config.id), agentTimeline),
    preview: previewOf(agent.messages),
    filesChanged: changed,
    filesRead: read,
    turnsToday: turnsStartedToday(inputs.timeline, agent.config.id, inputs.dayStart),
    usage: tokenSummary(agent.lastTurnUsage),
    context: agent.context
      ? {
          percent: contextPercent(agent.context),
          label: contextLabel(agent.context),
          level: contextLevel(agent.context),
        }
      : null,
    model: agent.model,
    isolated: worktree ? { baseBranch: agent.config.baseBranch ?? null, folder: workspace } : null,
    folder: terminal ? (agent.config.external?.cwd ?? workspace) : workspace,
    approvals: [...agent.pendingApprovals].sort((a, b) => a.ts - b.ts),
    busy: agent.busy,
    canStop: agent.busy && !terminal,
    bucket: bucketOf(status),
    helpers: helperRows(agent),
    order: index,
  };
}

export function sortRows(rows: readonly DashRow[]): DashRow[] {
  return [...rows].sort((a, b) => a.bucket - b.bucket || a.order - b.order);
}

export interface GroupCounts {
  agents: number;
  helpers?: number;
  // Working or thinking.
  working: number;
  needsYou: number;
  /** Idle, done or blocked */
  resting: number;
}

export interface DashGroup {
  // A room id, or "sessions" for terminal sessions no room claims.
  id: string;
  name: string;
  kind: 'room' | 'sessions';
  folder: string | null;
  rows: DashRow[];
  counts: GroupCounts;
}

const countRows = (rows: readonly DashRow[]): GroupCounts => ({
  agents: rows.length,
  helpers: rows.reduce((n, r) => n + r.helpers.filter((h) => h.state === 'running').length, 0),
  working: rows.filter((r) => r.bucket === 1).length,
  needsYou: rows.filter((r) => r.bucket === 0).length,
  resting: rows.filter((r) => r.bucket === 2).length,
});

// One thing that waits for the user.
export interface NeedsItem {
  id: string;
  kind: 'approval' | 'terminal' | 'error' | 'review' | 'offtrack';
  agentId: string;
  name: string;
  color: string;
  terminal: boolean;
  roomName: string;
  /** When it started waiting (ms since epoch); null when unknown */
  since: number | null;
  summary: string;
  tool?: string;
  target?: string;
  danger?: string;
  approval?: PendingApproval;
  reviewId?: string;
  offTrack?: { id: string; alertKind: OffTrackAlert['kind']; helperId?: string };
  canStop?: boolean;
}

export interface DashSummary {
  agents: number;
  working: number;
  waiting: number;
  errors: number;
  resting: number;
  reviewsWaiting: number;
}

export interface Dashboard {
  needs: NeedsItem[];
  groups: DashGroup[];
  summary: DashSummary;
}

const SESSIONS_GROUP = 'sessions';

export function buildDashboard(inputs: DashInputs): Dashboard {
  const mine = inputs.agents;
  const roomsById = new Map(inputs.rooms.map((r) => [r.id, r]));
  const byRoom = new Map<string, DashRow[]>();
  const sessions: DashRow[] = [];
  const rowById = new Map<string, DashRow>();

  const timelineByAgent = new Map<string, TimelineEntry[]>();
  for (const e of inputs.timeline) {
    const list = timelineByAgent.get(e.agentId);
    if (list) list.push(e);
    else timelineByAgent.set(e.agentId, [e]);
  }

  mine.forEach((agent, index) => {
    const roomId = roomOfAgent(agent, inputs.rooms);
    const room = roomId !== null ? roomsById.get(roomId) : undefined;
    const roomName =
      room?.name ?? folderName(agent.config.external?.cwd ?? agent.config.workspacePath);
    const row = rowOf(
      agent,
      index,
      roomName,
      room ? room.id : null,
      inputs,
      timelineByAgent.get(agent.config.id) ?? [],
    );
    rowById.set(agent.config.id, row);
    if (room) {
      const list = byRoom.get(room.id);
      if (list) list.push(row);
      else byRoom.set(room.id, [row]);
    } else sessions.push(row);
  });

  const groups: DashGroup[] = [];
  for (const room of [...inputs.rooms].sort((a, b) => a.sort - b.sort)) {
    const rows = byRoom.get(room.id);
    if (!rows || rows.length === 0) continue;
    const sorted = sortRows(rows);
    groups.push({
      id: room.id,
      name: room.name,
      kind: 'room',
      folder: room.folder,
      rows: sorted,
      counts: countRows(sorted),
    });
  }
  if (sessions.length > 0) {
    const sorted = sortRows(sessions);
    groups.push({
      id: SESSIONS_GROUP,
      name: 'Terminal sessions',
      kind: 'sessions',
      folder: null,
      rows: sorted,
      counts: countRows(sorted),
    });
  }

  const needs: NeedsItem[] = [];
  for (const row of rowById.values()) {
    for (const approval of row.approvals) {
      needs.push({
        id: `approval:${approval.requestId}`,
        kind: 'approval',
        agentId: row.agentId,
        name: row.name,
        color: row.color,
        terminal: row.terminal,
        roomName: row.roomName,
        since: approval.ts,
        summary: approvalSummary(approval),
        tool: approval.tool,
        target: approval.target,
        ...(approval.dangerReason ? { danger: approval.dangerReason } : {}),
        approval,
      });
    }
  }
  for (const agent of mine) {
    if (!agent.terminalWait || agent.pendingApprovals.length > 0) continue;
    const row = rowById.get(agent.config.id)!;
    needs.push({
      id: `terminal:${agent.config.id}:${agent.terminalWait.waitId}`,
      kind: 'terminal',
      agentId: row.agentId,
      name: row.name,
      color: row.color,
      terminal: row.terminal,
      roomName: row.roomName,
      since: agent.terminalWait.ts,
      summary: terminalWaitText(agent.terminalWait),
    });
  }
  needs.sort((a, b) => (a.since ?? 0) - (b.since ?? 0));
  const errors: NeedsItem[] = [];
  for (const agent of mine) {
    if (attentionOf(agent) !== 'error') continue;
    const row = rowById.get(agent.config.id)!;
    errors.push({
      id: `error:${agent.config.id}`,
      kind: 'error',
      agentId: row.agentId,
      name: row.name,
      color: row.color,
      terminal: row.terminal,
      roomName: row.roomName,
      since: row.timing.stateSince,
      summary: row.activity,
    });
  }
  const reviews: NeedsItem[] = [];
  for (const review of inputs.reviews) {
    if (review.status !== 'pending') continue;
    const row = rowById.get(review.agentId);
    if (!row) continue;
    const count = review.files.length;
    reviews.push({
      id: `review:${review.id}`,
      kind: 'review',
      agentId: row.agentId,
      name: row.name,
      color: row.color,
      terminal: row.terminal,
      roomName: row.roomName,
      since: review.createdAt,
      summary: `${count} ${count === 1 ? 'file' : 'files'} changed${review.title ? `: ${clip(review.title, 70)}` : ''}`,
      reviewId: review.id,
    });
  }
  reviews.sort((a, b) => (a.since ?? 0) - (b.since ?? 0));

  // Off track: a quieter kind of "needs you" that comes after what waits for an answer.
  const offTrack: NeedsItem[] = [];
  for (const alert of inputs.offTrack ?? []) {
    const row = rowById.get(alert.agentId);
    if (!row) continue;
    if (alert.helperId === undefined) row.offTrack = { id: alert.id, reason: alert.reason };
    offTrack.push({
      id: `offtrack:${alert.id}`,
      kind: 'offtrack',
      agentId: row.agentId,
      name: row.name,
      color: row.color,
      terminal: row.terminal,
      roomName: row.roomName,
      since: alert.since,
      summary: alert.reason,
      offTrack: {
        id: alert.id,
        alertKind: alert.kind,
        ...(alert.helperId !== undefined ? { helperId: alert.helperId } : {}),
      },
      canStop: row.canStop,
    });
  }
  offTrack.sort((a, b) => (a.since ?? 0) - (b.since ?? 0));

  const all = [...rowById.values()];
  const summary: DashSummary = {
    agents: all.length,
    working: all.filter((r) => r.status === 'working' || r.status === 'thinking').length,
    waiting: all.filter((r) => r.status === 'waiting').length,
    errors: all.filter((r) => r.status === 'error').length,
    resting: all.filter((r) => r.bucket === 2).length,
    reviewsWaiting: reviews.length,
  };
  return { needs: [...needs, ...errors, ...offTrack, ...reviews], groups, summary };
}

export function filterGroups(groups: readonly DashGroup[], roomId: string | null): DashGroup[] {
  return roomId === null ? [...groups] : groups.filter((g) => g.id === roomId);
}

/** The needs-you items of the groups that stay (a filter hides the other rooms' items too) */
export function filterNeeds(
  needs: readonly NeedsItem[],
  groups: readonly DashGroup[],
): NeedsItem[] {
  const ids = new Set(groups.flatMap((g) => g.rows.map((r) => r.agentId)));
  return needs.filter((n) => ids.has(n.agentId));
}
