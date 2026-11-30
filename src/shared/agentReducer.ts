// The pure state machine: (AgentState, AgentEvent) -> AgentState

import type {
  AgentConfig,
  AgentState,
  ChatMessage,
  PendingApproval,
  SubagentInfo,
  VisualState,
} from './agent';
import type { AgentEvent, TerminalWaitKind, TokenUsage, ToolKind } from './events';
import { MAX_FINISHED_SUBAGENTS } from './agent';
import { splitAttachmentTrailer } from './attachments';
import { withInstructionsRead } from './instructions';
import { usageLimitLabel } from './usageLimit';
import { isUnseenPrompt } from './unseenPrompt';

export const MAX_LABEL_LENGTH = 40;
export const MAX_TASK_TITLE_LENGTH = 60;

const THINKING = 'Thinking…';

/** Add one turn's usage to the running totals (null = nothing yet) */
export function addUsage(total: TokenUsage | null, add: TokenUsage): TokenUsage {
  return {
    input: (total?.input ?? 0) + add.input,
    cacheRead: (total?.cacheRead ?? 0) + add.cacheRead,
    cacheWrite: (total?.cacheWrite ?? 0) + add.cacheWrite,
    output: (total?.output ?? 0) + add.output,
  };
}

// The tokens that cost full price: fresh input plus what was written to the cache.
export function newTokens(usage: TokenUsage): number {
  return usage.input + usage.cacheWrite;
}

export function truncate(text: string, max: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  return clean.slice(0, Math.max(1, max - 1)).trimEnd() + '…';
}

export function baseName(path: string): string {
  const trimmed = path.replace(/[\\/]+$/, '');
  const cut = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'));
  return cut >= 0 ? trimmed.slice(cut + 1) : trimmed || path;
}

/** Host of a URL (or of a bare "example.com/path"), or null if the text is not a URL */
export function hostOf(target: string): string | null {
  const text = target.trim();
  try {
    return new URL(text).hostname || null;
  } catch {
    // fall through: maybe a bare domain without a scheme
  }
  if (/^[\w-]+(\.[\w-]+)*\.[a-z]{2,}(?:[/:?#]|$)/i.test(text)) {
    try {
      return new URL(`https://${text}`).hostname || null;
    } catch {
      return null;
    }
  }
  return null;
}

/** prefix + subject + suffix, with the subject truncated so the whole label fits */
function fit(prefix: string, subject: string, suffix = ''): string {
  const room = Math.max(2, MAX_LABEL_LENGTH - prefix.length - suffix.length);
  return prefix + truncate(subject, room) + suffix;
}

function shortTarget(kind: ToolKind, tool: string, target: string | undefined): string {
  if (!target) return tool;
  switch (kind) {
    case 'read':
    case 'edit':
      return baseName(target);
    case 'web':
      return hostOf(target) ?? truncate(target, MAX_LABEL_LENGTH);
    default:
      return target;
  }
}

function toolStartLabel(kind: ToolKind, tool: string, target: string | undefined): string {
  switch (kind) {
    case 'read':
      return target ? fit('Reading ', baseName(target)) : 'Reading files';
    case 'edit':
      return target ? fit('Editing ', baseName(target)) : 'Editing files';
    case 'command':
      return target ? fit('Running `', target, '`') : 'Running a command';
    case 'web': {
      const host = target ? hostOf(target) : null;
      return host ? fit('Fetching ', host) : 'Searching the web';
    }
    case 'subagent':
      return target ? fit('Delegating: ', target) : 'Delegating a task';
    default:
      return tool === 'TodoWrite' ? 'Planning the work' : fit('Using ', tool);
  }
}

function toolRequestLabel(kind: ToolKind, tool: string, target: string | undefined): string {
  switch (kind) {
    case 'read':
      return target ? fit('Read ', baseName(target), '?') : 'Read files?';
    case 'edit': {
      const verb = tool === 'Write' ? 'Write ' : 'Edit ';
      return target ? fit(verb, baseName(target), '?') : `${verb}files?`;
    }
    case 'command':
      return target ? fit('Run ', target, '?') : 'Run a command?';
    case 'web': {
      const host = target ? hostOf(target) : null;
      return host ? fit('Fetch ', host, '?') : 'Search the web?';
    }
    case 'subagent':
      return target ? fit('Delegate ', target, '?') : 'Delegate a task?';
    default:
      return fit('Use ', tool, '?');
  }
}

function errorLabel(payload: { message: string; file?: string; command?: string }): string {
  if (payload.command) return fit('Command failed: `', payload.command, '`');
  if (payload.file) return fit('Hit an error in ', baseName(payload.file));
  return fit('Error: ', payload.message);
}

const firstLine = (text: string) => {
  const { body, files } = splitAttachmentTrailer(text);
  const words =
    body === '' && files.length > 0 ? `Files: ${files.map((f) => f.name).join(', ')}` : body;
  return words.split(/\r?\n/).find((line) => line.trim()) ?? '';
};

/** A fresh idle agent, optionally with chat history loaded from storage */
export function createAgentState(
  config: AgentConfig,
  history: ChatMessage[] = [],
  turnCount: number = history.filter((m) => m.role === 'user').length,
): AgentState {
  return {
    config,
    visual: 'idle',
    label: 'Idle',
    busy: false,
    currentTurnId: null,
    taskTitle: '',
    turnCount,
    tokens: null,
    pendingApprovals: [],
    activeTool: null,
    subagents: [],
    filesWritten: [],
    filesRead: [],
    todos: [],
    outputTail: null,
    model: null,
    context: null,
    compacting: false,
    lastCompactionTs: null,
    limit: null,
    lastTest: null,
    messages: history,
    lastEventSeq: 0,
  };
}

function handUp(state: AgentState): boolean {
  return state.pendingApprovals.length > 0;
}

function withActivity(
  state: AgentState,
  event: AgentEvent,
  visual: VisualState,
  label: string,
): AgentState {
  if (event.parentId === undefined) {
    if (visual !== 'needs_approval' && handUp(state)) return state;
    return { ...state, visual, label };
  }
  const index = state.subagents.findIndex((s) => s.id === event.parentId);
  if (index < 0) return state;
  return {
    ...state,
    subagents: state.subagents.map((s, i): SubagentInfo =>
      i === index ? { ...s, visual, label } : s,
    ),
  };
}

// The head label while a session waits at its own prompt: "Asks: Which database?" / "Approve: npm
// publish".
export function terminalWaitLabel(kind: TerminalWaitKind, text: string): string {
  const line = firstLine(text).trim();
  if (line === '') return kind === 'question' ? 'Asks you something' : 'Needs your approval';
  return fit(kind === 'question' ? 'Asks: ' : 'Approve: ', line);
}

function restingActivity(state: AgentState): { visual: VisualState; label: string } {
  const pending = state.pendingApprovals[0];
  if (pending) {
    return {
      visual: 'needs_approval',
      label: toolRequestLabel(pending.kind, pending.tool, pending.target),
    };
  }
  if (state.terminalWait) {
    const { kind, text } = state.terminalWait;
    return { visual: 'needs_approval', label: terminalWaitLabel(kind, text) };
  }
  const sub = state.subagents[0];
  if (sub) return { visual: 'subagent', label: fit('Delegating: ', sub.description) };
  return { visual: 'thinking', label: THINKING };
}

function appendUnique(list: string[], path: string): string[] {
  return list.includes(path) ? list : [...list, path];
}

function lastStreamingIndex(messages: ChatMessage[]): number {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m && m.role === 'assistant' && m.streaming) return i;
  }
  return -1;
}

const VISUAL_BY_KIND: Record<ToolKind, VisualState> = {
  read: 'reading',
  edit: 'editing',
  command: 'running',
  web: 'web',
  subagent: 'subagent',
  other: 'thinking',
};

function apply(state: AgentState, event: AgentEvent): AgentState {
  switch (event.type) {
    case 'turn_start': {
      const text = event.payload.userMessage;
      const user: ChatMessage = {
        id: `${event.turnId}:user`,
        role: 'user',
        text,
        ts: event.ts,
      };
      return {
        ...state,
        busy: true,
        currentTurnId: event.turnId,
        turnCount: event.replay ? state.turnCount : state.turnCount + 1, // (a replay only shows the last reply: it is no turn)
        visual: 'thinking',
        label: THINKING,
        // an empty message is a turn that begins with no prompt to show (a terminal session seen
        // busy again): no bubble
        messages: text === '' ? state.messages : [...state.messages, user],
        // (Crew's own line for a prompt it did not see explains the gap in the chat; it is no task)
        taskTitle:
          text === ''
            ? state.taskTitle
            : isUnseenPrompt(text)
              ? ''
              : truncate(firstLine(text), MAX_TASK_TITLE_LENGTH),
        filesRead: [],
        filesWritten: [],
        pendingApprovals: [],
        ...(state.terminalWait ? { terminalWait: null } : {}),
        activeTool: null,
        subagents: [],
        compacting: false,
        limit:
          state.limit?.resetsAt !== undefined && state.limit.resetsAt > event.ts
            ? { ...state.limit, heldBy: event.turnId }
            : null,
      };
    }

    case 'thinking':
      return withActivity(state, event, 'thinking', THINKING);

    case 'tool_request': {
      const {
        requestId,
        toolUseId,
        tool,
        kind,
        target,
        workspace,
        alwaysAllowKey,
        dangerReason,
        detail,
      } = event.payload;
      const label = toolRequestLabel(kind, tool, target);
      const approval: PendingApproval = {
        requestId,
        toolUseId,
        tool,
        kind,
        target,
        workspace,
        alwaysAllowKey,
        ...(dangerReason !== undefined ? { dangerReason } : {}),
        ...(detail !== undefined && detail !== '' ? { detail } : {}),
        ts: event.ts,
      };
      const pending = state.pendingApprovals.some((p) => p.requestId === requestId)
        ? state.pendingApprovals
        : [...state.pendingApprovals, approval];
      let next = withActivity(
        { ...state, pendingApprovals: pending },
        event,
        'needs_approval',
        label,
      );
      // The approval card lives on the agent
      if (event.parentId !== undefined) next = { ...next, visual: 'needs_approval', label };
      return next;
    }

    case 'approval_resolved': {
      const { requestId, decision } = event.payload;
      const resolved = state.pendingApprovals.find((p) => p.requestId === requestId);
      const remaining = state.pendingApprovals.filter((p) => p.requestId !== requestId);
      const denied = decision === 'deny';
      const blockedLabel = resolved
        ? fit('Blocked: ', shortTarget(resolved.kind, resolved.tool, resolved.target))
        : 'Blocked';
      const next = withActivity(
        // A denied tool never ran, so nothing is "active" any more
        { ...state, pendingApprovals: remaining, ...(denied ? { activeTool: null } : {}) },
        event,
        denied ? 'blocked' : 'thinking',
        denied ? blockedLabel : THINKING,
      );
      if (event.parentId !== undefined) {
        // The agent was showing "needs approval" on behalf of the subagent; settle it.
        if (next.visual === 'needs_approval') return { ...next, ...restingActivity(next) };
        return next;
      }
      // Another request is still waiting: the hand stays raised
      if (remaining.length > 0) return { ...next, ...restingActivity(next) };
      return next;
    }

    case 'tool_start': {
      const { kind, tool, target, toolUseId } = event.payload;
      // A tool that is still waiting for the user has not started: keep the hand raised.
      if (state.pendingApprovals.some((p) => p.toolUseId === toolUseId)) return state;
      const started = withActivity(
        state,
        event,
        VISUAL_BY_KIND[kind],
        toolStartLabel(kind, tool, target),
      );
      // Only the agent's own tools count (a subagent's tool says nothing about where the agent is)
      return event.parentId === undefined
        ? { ...started, activeTool: { toolUseId, tool, kind } }
        : started;
    }

    case 'tool_result':
      // Failures arrive as a separate `error` event
      return event.parentId === undefined && state.activeTool?.toolUseId === event.payload.toolUseId
        ? { ...state, activeTool: null }
        : state;

    case 'file_read':
      return { ...state, filesRead: appendUnique(state.filesRead, event.payload.path) };

    case 'file_write':
      return { ...state, filesWritten: appendUnique(state.filesWritten, event.payload.path) };

    case 'subagent_start': {
      const { subagentId, description, who } = event.payload;
      if (state.subagents.some((s) => s.id === subagentId)) {
        // Said again with more (the project's definition of it was found): merge, change nothing
        // else.
        if (!who) return state;
        return {
          ...state,
          subagents: state.subagents.map((s) => (s.id === subagentId ? { ...s, who } : s)),
        };
      }
      const info: SubagentInfo = {
        id: subagentId,
        description,
        visual: 'thinking',
        label: THINKING,
        startedAt: event.ts,
        ...(who ? { who } : {}),
      };
      return {
        ...state,
        subagents: [...state.subagents, info],
        ...(handUp(state) ? {} : { visual: 'subagent', label: fit('Delegating: ', description) }),
      };
    }

    case 'subagent_end': {
      const subagents = state.subagents.filter((s) => s.id !== event.payload.subagentId);
      const ended = state.subagents.find((s) => s.id === event.payload.subagentId);
      const finishedSubagents = ended
        ? [
            ...(state.finishedSubagents ?? []).filter((f) => f.id !== ended.id),
            { ...ended, endedAt: event.ts, ok: event.payload.ok },
          ].slice(-MAX_FINISHED_SUBAGENTS)
        : state.finishedSubagents;
      const next = { ...state, subagents, ...(finishedSubagents ? { finishedSubagents } : {}) };
      // Others still running keep the agent in "subagent"; otherwise it resumes thinking.
      return { ...next, ...restingActivity(next) };
    }

    case 'message_delta': {
      if (event.parentId !== undefined) {
        return withActivity(state, event, 'thinking', 'Writing…'); // subagent text is not chat
      }
      const index = lastStreamingIndex(state.messages);
      const messages =
        index >= 0
          ? state.messages.map((m, i) =>
              i === index ? { ...m, text: m.text + event.payload.text } : m,
            )
          : [
              ...state.messages,
              {
                id: `${event.turnId}:a${event.seq}`,
                role: 'assistant' as const,
                text: event.payload.text,
                ts: event.ts,
                streaming: true,
              },
            ];
      return {
        ...state,
        messages,
        ...(handUp(state) ? {} : { visual: 'thinking', label: 'Writing reply…' }),
      };
    }

    case 'message_done': {
      if (event.parentId !== undefined) return state;
      const index = lastStreamingIndex(state.messages);
      if (index >= 0) {
        return {
          ...state,
          messages: state.messages.map((m, i) =>
            i === index ? { ...m, text: event.payload.text, streaming: false } : m,
          ),
        };
      }
      const message: ChatMessage = {
        id: `${event.turnId}:a${event.seq}`,
        role: 'assistant',
        text: event.payload.text,
        ts: event.ts,
        streaming: false,
      };
      return { ...state, messages: [...state.messages, message] };
    }

    case 'error':
      return withActivity(state, event, 'error', errorLabel(event.payload));

    case 'todos_update':
      // A subagent's own list is not the agent's plan
      return event.parentId === undefined ? { ...state, todos: event.payload.todos } : state;

    case 'tool_output': {
      if (event.parentId !== undefined) return state;
      const { toolUseId, tail, tool, isError } = event.payload;
      return {
        ...state,
        outputTail: { toolUseId, tool: tool ?? '', tail, isError: isError === true, ts: event.ts },
      };
    }

    case 'turn_usage':
      return state;

    case 'model_info':
      return event.parentId === undefined ? { ...state, model: event.payload.model } : state;

    case 'context_usage':
      return event.parentId === undefined
        ? { ...state, context: { used: event.payload.used, window: event.payload.window } }
        : state;

    case 'instructions_loaded':
      return event.parentId === undefined
        ? {
            ...state,
            instructions: withInstructionsRead(state.instructions, event.turnId, event.ts, {
              path: event.payload.path,
              memory: event.payload.memory,
              reason: event.payload.reason,
            }),
          }
        : state;

    case 'compaction':
      return event.payload.phase === 'start'
        ? { ...state, compacting: true }
        : { ...state, compacting: false, lastCompactionTs: event.ts };

    case 'usage_limit': {
      const { status, resetsAt, limitType } = event.payload;
      const limit = {
        status,
        ...(resetsAt !== undefined ? { resetsAt } : {}),
        ...(limitType !== undefined ? { limitType } : {}),
        turnId: event.turnId,
        ts: event.ts,
      };
      const next = { ...state, limit };
      // A warning changes nothing visible on the character; a rejection is a clear state
      return status === 'rejected' && event.parentId === undefined
        ? { ...next, visual: 'error', label: usageLimitLabel(resetsAt, event.ts) }
        : next;
    }

    case 'test_result': {
      const { toolUseId, command, passed } = event.payload;
      // the output arrives just before the result: keep it with the test so the traffic light can
      // show it.
      const output = state.outputTail?.toolUseId === toolUseId ? state.outputTail.tail : undefined;
      return {
        ...state,
        lastTest: { passed, command, ts: event.ts, toolUseId, ...(output ? { output } : {}) },
      };
    }

    case 'note': {
      if (event.parentId !== undefined) return state;
      const note: ChatMessage = {
        id: `${event.turnId}:n${event.seq}`,
        role: 'system',
        text: event.payload.text,
        ts: event.ts,
      };
      // A waiting approval keeps its label; anything else shows the note over the head.
      return {
        ...state,
        messages: [...state.messages, note],
        ...(state.pendingApprovals.length > 0
          ? {}
          : { label: truncate(event.payload.text, MAX_LABEL_LENGTH) }),
      };
    }

    case 'terminal_wait': {
      if (!event.payload.waiting) {
        if (!state.terminalWait) return state;
        const next = { ...state, terminalWait: null };
        // Only the raised hand goes down; whatever it does by now stays shown
        return state.visual === 'needs_approval' ? { ...next, ...restingActivity(next) } : next;
      }
      const { waitId, kind, text, since } = event.payload;
      const same = state.terminalWait?.waitId === waitId;
      const next: AgentState = {
        ...state,
        terminalWait: same ? state.terminalWait : { waitId, kind, text, ts: since ?? event.ts },
      };
      return { ...next, ...restingActivity(next) };
    }

    case 'guard_block': {
      if (event.parentId !== undefined) return state;
      const text = `Blocked by a guard rule: ${event.payload.reason}`;
      const note: ChatMessage = {
        id: `${event.turnId}:g${event.seq}`,
        role: 'system',
        text,
        ts: event.ts,
      };
      return {
        ...state,
        messages: [...state.messages, note],
        ...(state.pendingApprovals.length > 0
          ? {}
          : { label: truncate(`Blocked: ${event.payload.reason}`, MAX_LABEL_LENGTH) }),
      };
    }

    case 'turn_end': {
      const { reason, usage, contextWindow } = event.payload;
      const byReason: Record<typeof reason, { visual: VisualState; label: string }> = {
        done: { visual: 'done', label: 'Done' },
        error: { visual: 'error', label: 'Error' },
        denied: { visual: 'blocked', label: 'Blocked' },
        stopped: { visual: 'idle', label: 'Stopped' },
      };
      // A turn that ended on a usage limit keeps its clear "Usage limit reached" state (not
      // "Error").
      const limitHit =
        state.limit?.status === 'rejected' && state.limit.turnId === event.turnId
          ? state.limit
          : null;
      const ending =
        reason === 'error' && limitHit
          ? { visual: 'error' as const, label: usageLimitLabel(limitHit.resetsAt, event.ts) }
          : byReason[reason];
      return {
        ...state,
        ...ending,
        busy: false,
        currentTurnId: null,
        pendingApprovals: [],
        ...(state.terminalWait ? { terminalWait: null } : {}),
        activeTool: null,
        subagents: [],
        compacting: false,
        // The turn went on after all (e.g. paid-for extra usage, a new account, a reset)
        limit:
          reason === 'done' &&
          state.limit?.status === 'rejected' &&
          (limitHit !== null || state.limit.heldBy === event.turnId)
            ? null
            : state.limit,
        // A reply cut off by Stop/error is no longer streaming.
        messages: state.messages.some((m) => m.streaming)
          ? state.messages.map((m) => (m.streaming ? { ...m, streaming: false } : m))
          : state.messages,
        tokens: usage ? addUsage(state.tokens, usage) : state.tokens,
        ...(usage ? { lastTurnUsage: usage } : {}),
        ...(contextWindow !== undefined
          ? { contextWindow }
          : state.contextWindow !== undefined
            ? { contextWindow: state.contextWindow }
            : {}),
      };
    }
  }
}

export function withoutLimit(state: AgentState): AgentState {
  if (!state.limit) return state;
  const showing = state.limit.status === 'rejected' && !state.busy && state.visual === 'error';
  return { ...state, limit: null, ...(showing ? { visual: 'idle' as const, label: 'Idle' } : {}) };
}

export function reduceAgent(state: AgentState, event: AgentEvent): AgentState {
  return { ...apply(state, event), lastEventSeq: event.seq };
}
