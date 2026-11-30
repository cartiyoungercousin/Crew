// Agent configuration and the per-agent state that main reduces from events and sends to windows

import type { CharacterSource } from './character';
import type {
  SubagentWho,
  TerminalWaitKind,
  TodoItem,
  TokenUsage,
  ToolKind,
  UsageLimitStatus,
} from './events';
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
// Kept for the desks of one office: a room has this many.
export const MAX_AGENTS = MAX_AGENTS_PER_ROOM;
export const LOUNGE_SPOTS = 4;
export const MAX_RENDERED_PER_ROOM = MAX_AGENTS_PER_ROOM + LOUNGE_SPOTS;
export const MAX_AGENTS_TOTAL = 64;
export const MAX_DESK_BUDDIES = 10;
export const MAX_NAME_LENGTH = 40;
export const MAX_ROLE_LENGTH = 40;
/** A role edited later may be empty and up to this long (a new agent still needs 1..MAX_ROLE_LENGTH) */
export const MAX_ROLE_EDIT_LENGTH = 60;

export const AGENT_COLORS: readonly string[] = [
  '#f28b82', // coral
  '#f6b26b', // apricot
  '#e8c547', // butter
  '#7cc9a2',
  '#74b9e8', // sky
  '#8e9bea', // periwinkle
  '#c19be0',
  '#ee8fb8', // rose
];

/** What the user chooses in the "New agent" form. Everything is validated in main. */
export interface NewAgentInput {
  name: string;
  role: string;
  color: string;
  voice: string | null;
  adapter: AdapterKind;
  model: string | null;
  /** null / missing = the engine's default effort */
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
  /** Accent color, CSS hex like "#4f8cff" */
  color: string;
  voice: string | null;
  voiceMuted: boolean;
  workspacePath: string;
  model: string | null;
  effort?: EffortLevel | null;
  adapter: AdapterKind;
  permissionProfile: PermissionProfile;
  characterId?: string | null;
  /** How it got that character: the random draw or the user's pick (null / missing: never recorded) */
  characterSource?: CharacterSource | null;
  // The room (project) this agent belongs to (UTILITY_PASS B7).
  roomId?: string | null;
  worktreeOf?: string;
  baseBranch?: string;
  external?: ExternalInfo;
  helper?: HelperOf;
}

// What identifies a terminal session. External agents live in memory only; they are never saved.
export interface ExternalInfo {
  sessionId: string;
  engine?: EngineKind;
  cwd: string;
  seen?: 'hook' | 'transcript';
  nameSource?: 'alias' | 'title' | 'prompt' | 'folder';
  // Agent-team members of this session (the lead and its teammates), by name, when its team file
  // lists them
  team?: { name: string; agentType?: string }[];
  entrypoint?: string;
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
  // Why always-allow is not offered / why this deserves a second look (deletes, push, installs...).
  dangerReason?: string;
  detail?: string;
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

/** A helper that has finished (or failed), kept for a while so the lists can show it fade out */
export interface FinishedSubagent extends SubagentInfo {
  endedAt: number;
  ok: boolean;
}

export const MAX_FINISHED_SUBAGENTS = 12;

/** What the last tool printed (tail of its tool_result), for the desk monitor */
export interface OutputTail {
  toolUseId: string;
  /** Tool name ("Bash", "Read"...), or "" when unknown */
  tool: string;
  tail: string;
  isError: boolean;
  ts: number;
}

export interface ContextInfo {
  used: number;
  window: number;
}

export interface ChatSessionInfo {
  name?: string;
  /** Codex: the exact command that opens this session in a terminal */
  resume?: string;
  earlier?: { engine: EngineKind; name: string | null; folder: string; resume: string };
}

export interface TerminalWait {
  waitId: string;
  kind: TerminalWaitKind;
  text: string;
  ts: number;
}

/** A plan usage limit the agent ran into (or is close to) */
export interface UsageLimitInfo {
  status: UsageLimitStatus;
  // ms since epoch, when the CLI said when the limit resets.
  resetsAt?: number;
  limitType?: string;
  turnId: string;
  ts: number;
  heldBy?: string;
}

/** The last test command the agent ran */
export interface LastTest {
  passed: boolean;
  command: string;
  ts: number;
  toolUseId: string;
  /** What the command printed (the last ~4 KB), when the output arrived with the result */
  output?: string;
}

export interface ActiveTool {
  /** Pairs the tool_start with its tool_result */
  toolUseId: string;
  tool: string;
  kind: ToolKind;
}

export interface AgentState {
  config: AgentConfig;
  visual: VisualState;
  /** short text over the head, e.g. "Editing src/app.ts" */
  label: string;
  /** True between turn_start and turn_end */
  busy: boolean;
  currentTurnId: string | null;
  taskTitle: string;
  turnCount: number;
  tokens: TokenUsage | null;
  lastTurnUsage?: TokenUsage | null;
  contextWindow?: number;
  workspaceWarning?: string;
  away?: boolean;
  chatSession?: ChatSessionInfo;
  pendingApprovals: PendingApproval[];
  // Set while a session Crew only watches waits at a prompt in its own window.
  terminalWait?: TerminalWait | null;
  activeTool: ActiveTool | null;
  subagents: SubagentInfo[];
  // Helpers that ended (newest last; at most MAX_FINISHED_SUBAGENTS). Absent = none.
  finishedSubagents?: FinishedSubagent[];
  filesWritten: string[];
  filesRead: string[];
  /** The agent's own task list (replaced by each todos_update) */
  todos: TodoItem[];
  // The last top-level tool's output tail (null until a tool printed something).
  outputTail: OutputTail | null;
  model: string | null;
  context: ContextInfo | null;
  // True while the CLI is compacting the conversation.
  compacting: boolean;
  lastCompactionTs: number | null;
  limit: UsageLimitInfo | null;
  lastTest: LastTest | null;
  instructions?: InstructionsState;
  messages: ChatMessage[];
  lastEventSeq: number;
}

export type AgentStateLite = Omit<AgentState, 'messages'>;
