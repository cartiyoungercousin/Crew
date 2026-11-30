// Agent configuration and the per-agent state that main reduces from events and sends to windows

import type { CharacterSource } from './character';
import type { SubagentWho, TodoItem, TokenUsage, ToolKind, UsageLimitStatus } from './events';
import type { InstructionsState } from './instructions';
import type { EngineKind } from './engines';
import type { HelperOf } from './helperAgents';

export type VisualState =
  | 'idle'
  | 'thinking'
  | 'reading'
  | 'editing'
  | 'running'
  | 'web'
  | 'needs_approval'
  | 'error'
  | 'blocked'
  | 'done'
  | 'subagent';

export const VISUAL_STATES: readonly VisualState[] = [
  'idle',
  'thinking',
  'reading',
  'editing',
  'running',
  'web',
  'needs_approval',
  'error',
  'blocked',
  'done',
  'subagent',
];

export const URGENT_STATES: readonly VisualState[] = ['needs_approval', 'error'];

export type AdapterKind = 'mock' | EngineKind | 'external';

export type PermissionProfile = 'ask' | 'read_only' | 'plan' | 'accept_edits' | 'auto';

export const PERMISSION_PROFILES: readonly PermissionProfile[] = [
  'ask',
  'read_only',
  'plan',
  'accept_edits',
  'auto',
];

export type EffortLevel = 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max';

export const EFFORT_LEVELS: readonly EffortLevel[] = [
  'minimal',
  'low',
  'medium',
  'high',
  'xhigh',
  'max',
];

export function isEffortLevel(value: unknown): value is EffortLevel {
  return typeof value === 'string' && (EFFORT_LEVELS as readonly string[]).includes(value);
}
export const DEFAULT_PERMISSION_PROFILE: PermissionProfile = 'ask';

export const MAX_AGENTS_PER_ROOM = 12;
/** Kept for the desks of one office: a room has this many */
export const MAX_AGENTS = MAX_AGENTS_PER_ROOM;
/** The lounge: places (sofa, beanbag, coffee bar, window ledge) where characters without a desk sit */
export const LOUNGE_SPOTS = 4;
export const MAX_RENDERED_PER_ROOM = MAX_AGENTS_PER_ROOM + LOUNGE_SPOTS;
/** A sanity ceiling over every room together (a lot of rooms is fine; this only stops a runaway) */
export const MAX_AGENTS_TOTAL = 64;
export const MAX_DESK_BUDDIES = 10;
export const MAX_NAME_LENGTH = 40;
export const MAX_ROLE_LENGTH = 40;
export const MAX_ROLE_EDIT_LENGTH = 60;

export const AGENT_COLORS: readonly string[] = [
  '#f28b82', // coral
  '#f6b26b', // apricot
  '#e8c547',
  '#7cc9a2', // mint
  '#74b9e8', // sky
  '#8e9bea', // periwinkle
  '#c19be0',
  '#ee8fb8', // rose
];

export interface NewAgentInput {
  name: string;
  role: string;
  // Accent color as "#rrggbb".
  color: string;
  voice: string | null;
  adapter: AdapterKind;
  model: string | null;
  effort?: EffortLevel | null;
  permissionProfile: PermissionProfile;
  workspacePath?: string;
  isolate?: boolean;
  roomId?: string;
  // A roster character id picked by the window (it knows the roster); null/missing = the usual
  // random draw.
  characterId?: string | null;
}

export interface AgentConfig {
  id: string;
  name: string;
  role: string;
  color: string;
  voice: string | null;
  /** True = this agent's narration is silent (and shows no caption). Stored in the agents table. */
  voiceMuted: boolean;
  workspacePath: string;
  model: string | null;
  effort?: EffortLevel | null;
  adapter: AdapterKind;
  permissionProfile: PermissionProfile;
  characterId?: string | null;
  characterSource?: CharacterSource | null;
  roomId?: string | null;
  // set when the workspace is a Crew worktree: the repository's main checkout it was made from.
  worktreeOf?: string;
  baseBranch?: string;
  external?: ExternalInfo;
  helper?: HelperOf;
}

/** What identifies a terminal session. External agents live in memory only; they are never saved. */
export interface ExternalInfo {
  sessionId: string;
  engine?: EngineKind;
  // The folder the session runs in (its cwd).
  cwd: string;
  seen?: 'hook' | 'transcript';
  /** Where the character's name came from */
  nameSource?: 'alias' | 'title' | 'prompt' | 'folder';
  team?: { name: string; agentType?: string }[];
  entrypoint?: string;
  // Background shell commands the session has running (from its transcript; transcript-only
  // sessions)
  background?: { id: string; description: string; startedAt: number }[];
}

export function isExternalAgent(agent: { config: { adapter: AdapterKind } }): boolean {
  return agent.config.adapter === 'external';
}

export function splitSeats<T extends { config: { adapter: AdapterKind } }>(
  agents: readonly T[],
): { seated: T[]; overflow: T[] } {
  const ordered = [
    ...agents.filter((a) => !isExternalAgent(a)),
    ...agents.filter((a) => isExternalAgent(a)),
  ];
  return {
    seated: ordered.slice(0, MAX_AGENTS_PER_ROOM),
    overflow: ordered.slice(MAX_AGENTS_PER_ROOM),
  };
}

export const MAX_RENDERED_AGENTS = 24;

export function houseResidents<T extends { config: { adapter: AdapterKind } }>(
  agents: readonly T[],
): T[] {
  return [
    ...agents.filter((a) => !isExternalAgent(a)),
    ...agents.filter((a) => isExternalAgent(a)),
  ];
}

export function pickDeskBuddies<T extends { config: { adapter: AdapterKind } }>(
  agents: readonly T[],
  needsYou: (agent: T) => boolean,
  max: number = MAX_DESK_BUDDIES,
): { shown: T[]; hidden: T[] } {
  if (agents.length <= max) return { shown: [...agents], hidden: [] };
  const rank = (a: T): number => (needsYou(a) ? 0 : isExternalAgent(a) ? 2 : 1);
  const chosen = new Set(
    agents
      .map((agent, index) => ({ agent, index }))
      .sort((x, y) => rank(x.agent) - rank(y.agent) || x.index - y.index)
      .slice(0, max)
      .map((e) => e.agent),
  );
  return {
    shown: agents.filter((a) => chosen.has(a)),
    hidden: agents.filter((a) => !chosen.has(a)),
  };
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  text: string;
  ts: number;
  streaming?: boolean;
}

export interface PendingApproval {
  requestId: string;
  toolUseId: string;
  tool: string;
  kind: ToolKind;
  target: string;
  workspace: string;
  // The rule "Always allow" would store (e.g. "Edit"), or null when always-allow is not offered.
  alwaysAllowKey: string | null;
  dangerReason?: string;
  ts: number;
}

export interface SubagentInfo {
  id: string;
  description: string;
  /** Visual state of the subagent itself (from events with parentId = id) */
  visual: VisualState;
  label: string;
  who?: SubagentWho;
  startedAt?: number;
}

export interface FinishedSubagent extends SubagentInfo {
  endedAt: number;
  ok: boolean;
}

// How many finished helpers an agent remembers.
export const MAX_FINISHED_SUBAGENTS = 12;

export interface OutputTail {
  toolUseId: string;
  tool: string;
  tail: string;
  isError: boolean;
  ts: number;
}

export interface ContextInfo {
  used: number;
  window: number;
}

/** A plan usage limit the agent ran into (or is close to) */
export interface UsageLimitInfo {
  status: UsageLimitStatus;
  resetsAt?: number;
  limitType?: string;
  /** The turn the limit was reported in */
  turnId: string;
  ts: number;
}

export interface LastTest {
  passed: boolean;
  command: string;
  ts: number;
  toolUseId: string;
  /** What the command printed (the last ~4 KB), when the output arrived with the result */
  output?: string;
}

export interface ActiveTool {
  toolUseId: string;
  tool: string;
  kind: ToolKind;
}

export interface AgentState {
  config: AgentConfig;
  visual: VisualState;
  label: string;
  busy: boolean;
  currentTurnId: string | null;
  taskTitle: string;
  turnCount: number;
  tokens: TokenUsage | null;
  // What the latest finished turn that reported usage used (the monitor's "this turn" figure).
  lastTurnUsage?: TokenUsage | null;
  // The model's context window in tokens, once the CLI has reported it.
  contextWindow?: number;
  workspaceWarning?: string;
  pendingApprovals: PendingApproval[];
  activeTool: ActiveTool | null;
  /** Active subagents (removed on subagent_end) */
  subagents: SubagentInfo[];
  // Helpers that ended (newest last; at most MAX_FINISHED_SUBAGENTS). Absent = none.
  finishedSubagents?: FinishedSubagent[];
  filesWritten: string[];
  filesRead: string[];
  todos: TodoItem[];
  /** the last top-level tool's output tail (null until a tool printed something) */
  outputTail: OutputTail | null;
  /** The model the CLI reports it is running (null until known) */
  model: string | null;
  context: ContextInfo | null;
  // True while the CLI is compacting the conversation.
  compacting: boolean;
  // When the last compaction finished (ms since epoch), or null.
  lastCompactionTs: number | null;
  limit: UsageLimitInfo | null;
  // the last test command that finished, or null.
  lastTest: LastTest | null;
  /** The instruction files (CLAUDE.md...) the agent's latest turn read, when the CLI reported them */
  instructions?: InstructionsState;
  messages: ChatMessage[];
  lastEventSeq: number;
}

/** AgentState without the chat history: what travels with every event (see shared/agentMerge.ts) */
export type AgentStateLite = Omit<AgentState, 'messages'>;
