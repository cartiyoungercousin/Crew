// normalized agent events

export type ToolKind = 'read' | 'edit' | 'command' | 'web' | 'subagent' | 'other';

export type ApprovalDecision = 'allow_once' | 'deny' | 'always_allow';

export type TurnEndReason = 'done' | 'error' | 'denied' | 'stopped';

export type TodoStatus = 'pending' | 'in_progress' | 'completed';

export interface TodoItem {
  content: string;
  status: TodoStatus;
  activeForm?: string;
  id?: string;
}

export type UsageLimitStatus = 'warning' | 'rejected';

export interface SubagentWho {
  // The `subagent_type` the Task / Agent call named.
  agentType?: string;
  name?: string;
  definition?: { name: string; description: string };
  model?: string;
  /** When it started (ms since epoch), when the session's files say */
  startedAt?: number;
  background?: boolean;
  // The helper (its tool call id) that started this one, when it is a nested helper and the parent
  // is still known
  parentId?: string;
}

// Payloads, keyed by event type. Add new event types here and nowhere else.
export interface AgentEventPayloads {
  turn_start: { userMessage: string };
  thinking: Record<string, never>;
  // The agent wants to use a tool and is waiting for the user. The turn is paused.
  tool_request: {
    requestId: string;
    toolUseId: string;
    tool: string;
    kind: ToolKind;
    /** Exact command, file path or URL the tool will touch */
    target: string;
    workspace: string;
    alwaysAllowKey: string | null;
    /** set for risky requests (delete, push, install, network, outside the workspace) */
    dangerReason?: string;
    detail?: string;
  };
  approval_resolved: { requestId: string; decision: ApprovalDecision };
  tool_start: { toolUseId: string; tool: string; kind: ToolKind; target?: string };
  tool_result: { toolUseId: string; ok: boolean; error?: string };
  file_read: { path: string };
  file_write: { path: string };
  subagent_start: {
    subagentId: string;
    description: string;
    who?: SubagentWho;
  };
  subagent_end: { subagentId: string; ok: boolean };
  message_delta: { text: string };
  // The full assistant reply for this message (after all deltas).
  message_done: { text: string };
  error: { message: string; file?: string; command?: string };
  todos_update: { todos: TodoItem[] };
  tool_output: {
    toolUseId: string;
    tail: string;
    tool?: string;
    isError?: boolean;
    command?: string;
    target?: string;
  };
  turn_usage: { usage: TokenUsage };
  model_info: { model: string };
  context_usage: { used: number; window: number };
  compaction: { phase: 'start' | 'end'; preTokens?: number };
  usage_limit: { status: UsageLimitStatus; resetsAt?: number; limitType?: string };
  /** A test command (the project's, or an auto-detected one) finished. `passed` = exit code 0. */
  test_result: { toolUseId: string; command: string; passed: boolean };
  instructions_loaded: { path: string; memory: string; reason: string };
  note: { text: string; notificationType?: string };
  terminal_wait:
    | { waiting: true; waitId: string; kind: TerminalWaitKind; text: string; since?: number }
    | { waiting: false };
  guard_block: { ruleId: string; reason: string; tool: string; target: string };
  turn_end: {
    reason: TurnEndReason;
    usage?: TokenUsage;
    contextWindow?: number;
  };
}

/** What a watched session waits for: an answer to its question, or a yes to something it wants to do */
export type TerminalWaitKind = 'question' | 'approval';

export type AgentEventType = keyof AgentEventPayloads;

export interface TokenUsage {
  input: number;
  cacheRead: number;
  cacheWrite: number;
  output: number;
}

/** Envelope fields every event has */
export interface AgentEventEnvelope {
  seq: number;
  agentId: string;
  // Every event belongs to one turn; a turn traces back to one user action.
  turnId: string;
  ts: number;
  parentId?: string;
  replay?: true;
}

// The discriminated union: switch on `event.type` and TypeScript narrows `event.payload`.
export type AgentEvent = {
  [K in AgentEventType]: AgentEventEnvelope & { type: K; payload: AgentEventPayloads[K] };
}[AgentEventType];

/** What an adapter emits; the EventBus adds `seq` and `ts` */
export type RawAgentEvent = {
  [K in AgentEventType]: Omit<AgentEventEnvelope, 'seq' | 'ts'> & {
    type: K;
    payload: AgentEventPayloads[K];
  };
}[AgentEventType];
