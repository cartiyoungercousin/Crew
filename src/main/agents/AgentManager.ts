// Owns every agent: its adapter, its AgentState and its chat history

import { isAbsolute, join, parse, resolve, sep } from 'node:path';
import { randomUUID } from 'node:crypto';
import {
  MAX_AGENTS_PER_ROOM,
  MAX_AGENTS_TOTAL,
  type AdapterKind,
  type AgentConfig,
  type AgentState,
  type ChatMessage,
  type ExternalInfo,
  type NewAgentInput,
} from '@shared/agent';
import { makeEventMessage } from '@shared/agentMerge';
import {
  defaultProfileFor,
  effortsFor,
  engineHasProfile,
  isEngine,
  isOtherEngine,
  type OtherEngineKind,
} from '@shared/engines';
import { EXTERNAL_READ_ONLY_NOTE } from '@shared/external';
import { createAgentState, reduceAgent, withoutLimit } from '@shared/agentReducer';
import { isModelLimit } from '@shared/usageLimit';
import type { AgentEvent, ApprovalDecision, RawAgentEvent } from '@shared/events';
import type {
  AgentEventMessage,
  CreateAgentResult,
  SendMessageResult,
  SimpleResult,
  UpdateAgentResult,
} from '@shared/ipc';
import { comparablePath, isDisallowedWorkspace, type WorkspaceRules } from '@shared/paths';
import { log, logError } from '../log';
import type { Db } from '../storage';
import {
  countUserMessages,
  deleteAgentRows,
  getSessionId,
  getSetting,
  insertAgent,
  listAgents,
  loadRecentMessages,
  migrateRetiredEngines,
  otherWorkspaces,
  saveMessage,
  setCharacterId,
  setSessionId,
  setSetting,
  updateAgentConfig,
} from '../storage/agents';
import { setAgentRoom } from '../storage/rooms';
import { parseAgentPatch, parseNewAgent } from '../ipcValidation';
import type { IsolatedWorkspace } from '../git/worktrees';
import {
  addAlwaysAllow,
  isAlwaysAllowed,
  listAlwaysAllow,
  normalizeWorkspace,
  revokeAlwaysAllow,
} from '../storage/toolPermissions';
import type { AdapterFactory, AgentAdapter } from './AgentAdapter';
import type { ExternalHandle } from '../external/ExternalSessionManager';
import {
  ClaudeCodeCLIAdapter,
  killProcessTree,
  type ApprovalSupport,
  type KillTreeFn,
  type SpawnFn,
} from './cli/ClaudeCodeCLIAdapter';
import { SESSION_ID_PATTERN } from './cli/buildArgs';
import { SessionGuard, type TakeBackResult } from '../handoff/SessionGuard';
import type { HolderOptions, LiveRegistry } from '../handoff/liveRegistry';
import { SESSION_PAUSED_NOTE, type SessionHolder } from '@shared/sessionHandoff';
import { EngineCliAdapter } from './engines/EngineCliAdapter';
import {
  chatSessionOf,
  keepNameBeforeRename,
  leaveSession,
  rememberSessionName,
} from './chatSessions';
import type { LimitReport } from './engines/codexLimits';
import type { EngineLaunch } from './engines/launch';
import { EventBus } from './EventBus';
import { MockAdapter } from './MockAdapter';
import { realScheduler, type Scheduler } from './Scheduler';
import { spendTicket, type UserActionTicket } from './tickets';
import type { UsageMeter } from './UsageMeter';

export const HISTORY_LIMIT = 200;
export const MAX_MESSAGE_LENGTH = 50_000;

export type ActionResult = { ok: true } | { ok: false; error: string };

export interface AgentManagerOptions {
  db: Db;
  meter: UsageMeter;
  onEvent: (message: AgentEventMessage) => void;
  workspaceRoot: string;
  bus?: EventBus;
  adapterFactory?: AdapterFactory;
  scheduler?: Scheduler;
  ensureWorkspace?: (path: string) => void;
  workspaceRules?: WorkspaceRules;
  newTurnId?: () => string;
  historyLimit?: number;
  cli?: {
    /** Where the claude executable is (null = not installed). Read at the start of every turn. */
    getCliPath: () => string | null;
    // The user's test command for a workspace folder ('' = auto-detect). Read at each turn.
    getTestCommand?: (workspacePath: string) => string;
    getAllowApiKey?: () => boolean;
    onAuthProblem?: () => void;
    spawn?: SpawnFn;
    killTree?: KillTreeFn;
    approvals?: Pick<
      ApprovalSupport,
      | 'registerTurn'
      | 'url'
      | 'token'
      | 'hookCommand'
      | 'hookSetsRunAsNode'
      | 'settingsDir'
      | 'writeFile'
      | 'removeFile'
    >;
  };
  engines?: {
    getLaunch: (engine: OtherEngineKind) => EngineLaunch | null;
    onAuthProblem?: (engine: OtherEngineKind) => void;
    readLimits?: (engine: OtherEngineKind, sessionId: string) => Promise<LimitReport | null>;
  };
  onAgentUpdated?: (agent: AgentState) => void;
  // Called after an agent is created or removed, with every agent in desk order.
  onAgentsChanged?: (agents: AgentState[]) => void;
  onExternalRename?: (agentId: string, name: string) => ActionResult;
  onSessionCopied?: (sessionId: string) => void;
  newAgentId?: () => string;
  rooms?: {
    has: (roomId: string) => boolean;
    // The folder of a room (null when it is gone): "Move to room" can put the agent to work there.
    folderOf?: (roomId: string) => string | null;
    peekFor?: (config: {
      adapter: string;
      workspacePath: string;
      worktreeOf?: string | null;
    }) => string | null;
    resolveFor: (config: {
      adapter: string;
      workspacePath: string;
      worktreeOf?: string | null;
    }) => string | null;
  };
  isolate?: (pickedFolder: string, slug: string) => Promise<IsolatedWorkspace>;
  beforeTurn?: {
    applies: (config: AgentConfig) => boolean;
    run: (info: BeforeTurnInfo) => Promise<unknown>;
    capMs?: number;
  };
  liveRegistry?: Pick<LiveRegistry, 'holderOf'>;
  /** How often a running turn looks at the registry (default 2 s) */
  yieldPollMs?: number;
  isWorkspaceLocked?: (workspacePath: string) => boolean;
  turnGate?: {
    check: (agentId: string) => { ok: true } | { ok: false; error: string };
    sessionReset?: (agentId: string) => void;
  };
}

export interface BeforeTurnInfo {
  agentId: string;
  turnId: string;
  workspacePath: string;
  signal: AbortSignal;
}

// Longest the user waits for the pre-turn snapshot before the turn starts without one.
export const BEFORE_TURN_CAP_MS = 4000;

// Folder names Windows will not create (CON, NUL, COM1...).
const RESERVED_FOLDER_NAMES = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/;

export function slugify(name: string, fallback = 'agent'): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/g, '');
  if (!slug) return fallback;
  return RESERVED_FOLDER_NAMES.test(slug) ? `${slug}-agent` : slug;
}

export const EXTERNAL_SETTINGS_NOTE =
  'This session runs in your terminal, so its settings live there.';
export const PICK_FOLDER_FIRST = 'Pick a project folder for this agent first.';
export const ROOM_FULL = `This room holds ${MAX_AGENTS_PER_ROOM} agents. Hire into another room, or start a new project.`;
export const DISALLOWED_FOLDER =
  'This folder is temporary or belongs to Crew. Pick one of your project folders.';

function withWorkspaceWarning(state: AgentState, warning: string | null): AgentState {
  const { workspaceWarning: _old, ...rest } = state;
  void _old;
  return warning ? { ...rest, workspaceWarning: warning } : rest;
}

/** Said when the user answers a card whose hook already ended in Claude */
export const EXPIRED_REQUEST = 'This request already timed out in Claude; answer it there.';

// What belongs to a conversation and not to the agent: gone when the next message starts a new
// session
const FRESH_SESSION: Pick<AgentState, 'context' | 'todos'> = { context: null, todos: [] };

const withIdentity = (config: AgentConfig, patch: Partial<AgentConfig>): AgentConfig => ({
  ...config,
  ...(patch.name !== undefined ? { name: patch.name } : {}),
  ...(patch.role !== undefined ? { role: patch.role } : {}),
  ...(patch.color !== undefined ? { color: patch.color } : {}),
  ...(patch.voice !== undefined ? { voice: patch.voice } : {}),
  ...(patch.voiceMuted !== undefined ? { voiceMuted: patch.voiceMuted } : {}),
});

export class AgentManager {
  private readonly bus: EventBus;
  private readonly states = new Map<string, AgentState>();
  private readonly adapters = new Map<string, AgentAdapter>();
  private readonly externals = new Map<string, ExternalHandle>();
  private readonly unsubscribe: () => void;
  private turnCounter = 0;
  private disposed = false;
  private readonly starting = new Map<string, { controller: AbortController }>();
  private readonly guard: SessionGuard;
  private readonly routed = new Map<string, ExternalHandle>();
  private readonly routedBusy = new Set<string>();

  constructor(private readonly options: AgentManagerOptions) {
    this.bus = options.bus ?? new EventBus();
    this.unsubscribe = this.bus.subscribe((event) => this.handleEvent(event));
    this.guard = this.makeGuard();
    this.loadAgents();
  }

  list(): AgentState[] {
    return [...this.states.values()];
  }

  get(agentId: string): AgentState | undefined {
    return this.states.get(agentId);
  }

  has(agentId: string): boolean {
    return this.states.has(agentId);
  }

  canStartNow(
    agentId: string,
  ): { ok: true } | { ok: false; error: string; transient: boolean; held?: true } {
    const state = this.states.get(agentId);
    if (!state) return { ok: false, error: 'Unknown agent.', transient: false };
    if (state.config.adapter === 'external') {
      return { ok: false, error: EXTERNAL_READ_ONLY_NOTE, transient: false };
    }
    if (state.busy) {
      return { ok: false, error: `${state.config.name} is busy.`, transient: true };
    }
    if (this.options.isWorkspaceLocked?.(state.config.workspacePath)) {
      return { ok: false, error: 'A rewind is running in this folder.', transient: true };
    }
    const writer = this.checkWriter(state);
    if (writer && !writer.ok) return writer;
    if (!this.adapters.has(agentId)) {
      return {
        ok: false,
        error: `No adapter available for "${state.config.adapter}".`,
        transient: false,
      };
    }
    return { ok: true };
  }

  startTurn(
    agentId: string,
    text: string,
    ticket: UserActionTicket | null | undefined,
  ): SendMessageResult {
    const state = this.states.get(agentId);
    if (!state) return { ok: false, error: 'Unknown agent.' };
    // A terminal session cannot receive anything from Crew. Refused before any ticket is looked at.
    if (state.config.adapter === 'external') return { ok: false, error: EXTERNAL_READ_ONLY_NOTE };

    if (!spendTicket(ticket)) {
      this.options.meter.recordAppInitiatedCall(agentId, 'no valid user-action ticket');
      return { ok: false, error: 'Refused: a turn can only start from an owner action.' };
    }

    const message = text.trim();
    if (!message) return { ok: false, error: 'Message is empty.' };
    if (message.length > MAX_MESSAGE_LENGTH) return { ok: false, error: 'Message is too long.' };
    if (state.busy)
      return { ok: false, error: `${state.config.name} is busy. Stop the current turn first.` };
    if (this.options.isWorkspaceLocked?.(state.config.workspacePath)) {
      return { ok: false, error: 'A rewind is running in this folder. Try again in a moment.' };
    }

    const writer = this.checkWriter(state);
    if (writer && !writer.ok) return { ok: false, error: writer.error };

    const gate = this.options.turnGate?.check(agentId);
    if (gate && !gate.ok) return { ok: false, error: gate.error };

    const adapter = this.adapters.get(agentId);
    if (!adapter)
      return { ok: false, error: `No adapter available for "${state.config.adapter}".` };

    const turnId =
      this.options.newTurnId?.() ?? `turn-${Date.now().toString(36)}-${++this.turnCounter}`;
    this.options.meter.recordUserTurn(agentId);

    // turn_start is emitted by the manager (not the adapter) so `busy` flips before anything runs.
    this.bus.publish({ type: 'turn_start', agentId, turnId, payload: { userMessage: message } });
    const user = this.states.get(agentId)?.messages.at(-1);
    if (user) this.persist(agentId, user);

    const hook = this.options.beforeTurn;
    if (hook?.applies(state.config)) {
      // Save the restore point first (capped, never blocking the turn for long), then send.
      void this.dispatchAfterHook(hook, agentId, turnId, message, adapter);
    } else {
      this.dispatch(adapter, agentId, turnId, message);
    }
    if (state.config.adapter === 'claude-cli') this.guard.watch(agentId);
    return { ok: true, turnId };
  }

  // Answer an approval card. Only requests that are actually pending are forwarded.
  answerApproval(agentId: string, requestId: string, decision: ApprovalDecision): ActionResult {
    const state = this.states.get(agentId);
    if (!state) return { ok: false, error: 'Unknown agent.' };
    if (!state.pendingApprovals.some((p) => p.requestId === requestId)) {
      return { ok: false, error: 'That approval is not pending.' };
    }
    const external =
      this.externals.get(agentId) ??
      (this.runsOwnTurn(state) ? undefined : this.routed.get(agentId));
    if (external) {
      // Answers the terminal session's own hook; starts nothing
      if (external.approve(requestId, decision) === false)
        return { ok: false, error: EXPIRED_REQUEST };
      return { ok: true };
    }
    const adapter = this.adapters.get(agentId);
    if (!adapter) return { ok: false, error: 'No adapter available.' };
    adapter.approve(requestId, decision); // does not start a turn: it answers one already running
    return { ok: true };
  }

  listAlwaysAllow(agentId: string): string[] {
    const state = this.states.get(agentId);
    if (!state) return [];
    try {
      return listAlwaysAllow(this.options.db, state.config.workspacePath);
    } catch (error) {
      logError('could not list always-allow rules:', error);
      return [];
    }
  }

  revokeAlwaysAllow(agentId: string, key: string): ActionResult {
    const state = this.states.get(agentId);
    if (!state) return { ok: false, error: 'Unknown agent.' };
    try {
      revokeAlwaysAllow(this.options.db, state.config.workspacePath, key);
    } catch (error) {
      logError('could not revoke an always-allow rule:', error);
      return { ok: false, error: 'Could not remove that permission.' };
    }
    return { ok: true };
  }

  stop(agentId: string): ActionResult {
    const state = this.states.get(agentId);
    if (!state) return { ok: false, error: 'Unknown agent.' };
    if (!state.busy) return { ok: true }; // nothing to stop
    if (state.config.adapter === 'external') return { ok: false, error: EXTERNAL_READ_ONLY_NOTE };
    if (this.routed.has(agentId) && !this.runsOwnTurn(state)) {
      return { ok: false, error: 'This session is running in Claude. Stop it there.' };
    }
    const waiting = this.starting.get(agentId);
    if (waiting) {
      // Stopped before send() was called (still saving the restore point): nothing ever runs.
      this.starting.delete(agentId);
      waiting.controller.abort();
      const turnId = state.currentTurnId;
      if (turnId) {
        this.bus.publish({ type: 'turn_end', agentId, turnId, payload: { reason: 'stopped' } });
      }
      return { ok: true };
    }
    this.adapters.get(agentId)?.stop();
    return { ok: true };
  }

  updateAgent(agentId: string, rawPatch: unknown): UpdateAgentResult {
    const state = this.states.get(agentId);
    if (!state) return { ok: false, error: 'Unknown agent.' };
    if (state.config.adapter === 'external') {
      // The one thing a terminal session lets the user change is its name in Crew (an alias kept in
      // Crew's settings).
      const keys =
        typeof rawPatch === 'object' && rawPatch !== null ? Object.keys(rawPatch as object) : [];
      const name = (rawPatch as { name?: unknown } | null)?.name;
      if (
        keys.length === 1 &&
        keys[0] === 'name' &&
        typeof name === 'string' &&
        this.options.onExternalRename
      ) {
        const renamed = this.options.onExternalRename(agentId, name);
        if (!renamed.ok) return renamed;
        const next = this.states.get(agentId);
        return next ? { ok: true, agent: next } : { ok: false, error: 'Unknown agent.' };
      }
      return { ok: false, error: EXTERNAL_SETTINGS_NOTE };
    }

    const parsed = parseAgentPatch(rawPatch);
    if (!parsed.ok) return parsed;
    const patch = { ...parsed.patch };

    const IDENTITY_KEYS = ['name', 'role', 'color', 'voice', 'voiceMuted'];
    const identityOnly = Object.keys(patch).every((key) => IDENTITY_KEYS.includes(key));
    if (state.busy && !identityOnly)
      return { ok: false, error: `${state.config.name} is busy. Stop the current turn first.` };
    if (identityOnly) {
      const config = withIdentity(state.config, patch);
      try {
        if (patch.name !== undefined && patch.name !== state.config.name)
          keepNameBeforeRename(this.options.db, agentId, state.config.name);
        updateAgentConfig(this.options.db, agentId, patch);
      } catch (error) {
        logError('could not save agent settings:', error);
        return { ok: false, error: 'Could not save the settings.' };
      }
      const next: AgentState = this.withChatSession({ ...state, config });
      this.states.set(agentId, next);
      this.options.onAgentUpdated?.(next);
      const warning = this.duplicateNameWarning(agentId, patch.name);
      return { ok: true, agent: next, ...(warning ? { warning } : {}) };
    }
    const before = state.config;

    const nextAdapter = patch.adapter ?? before.adapter;
    if (
      isEngine(patch.adapter) &&
      !isEngine(before.adapter) &&
      patch.workspacePath === undefined &&
      (this.isInsideAppWorkspaces(before.workspacePath) ||
        this.isDisallowedFor(patch.adapter, before.workspacePath))
    ) {
      return { ok: false, error: PICK_FOLDER_FIRST };
    }
    if (patch.workspacePath !== undefined) {
      if (!isAbsolute(patch.workspacePath))
        return { ok: false, error: 'Workspace must be an absolute path.' };
      patch.workspacePath = resolve(patch.workspacePath);
      if (parse(patch.workspacePath).root === patch.workspacePath) {
        return { ok: false, error: 'Pick a folder, not a whole drive.' };
      }
      if (this.isDisallowedFor(nextAdapter, patch.workspacePath)) {
        return { ok: false, error: DISALLOWED_FOLDER };
      }
      try {
        this.options.ensureWorkspace?.(patch.workspacePath);
      } catch (error) {
        return {
          ok: false,
          error: `Could not create that folder: ${error instanceof Error ? error.message : String(error)}`,
        };
      }
      // The folder it already works in, picked again: nothing moves (its session and its link to
      // the project stay)
      if (normalizeWorkspace(patch.workspacePath) === normalizeWorkspace(before.workspacePath))
        delete patch.workspacePath;
    }

    // A new folder is no longer the worktree the agent was created with (the stored row drops it
    // too)
    const base: AgentConfig = { ...before };
    if (patch.workspacePath !== undefined) {
      delete base.worktreeOf;
      delete base.baseBranch;
    }
    // The permission mode and the effort must be ones the (new) engine has
    if (
      patch.permissionProfile !== undefined &&
      !engineHasProfile(nextAdapter, patch.permissionProfile)
    ) {
      return { ok: false, error: 'That engine does not have this permission mode.' };
    }
    if (patch.effort != null && !effortsFor(nextAdapter).includes(patch.effort)) {
      return { ok: false, error: 'That engine does not take this effort level.' };
    }
    if (
      patch.permissionProfile === undefined &&
      !engineHasProfile(nextAdapter, before.permissionProfile)
    ) {
      patch.permissionProfile = defaultProfileFor(nextAdapter);
    }
    if (
      patch.effort === undefined &&
      before.effort != null &&
      !effortsFor(nextAdapter).includes(before.effort)
    ) {
      patch.effort = null;
    }
    const config: AgentConfig = {
      ...withIdentity(base, patch), // a name changed together with the engine shows at once too
      ...(patch.adapter !== undefined ? { adapter: patch.adapter } : {}),
      ...(patch.model !== undefined ? { model: patch.model } : {}),
      ...(patch.effort !== undefined ? { effort: patch.effort } : {}),
      ...(patch.permissionProfile !== undefined
        ? { permissionProfile: patch.permissionProfile }
        : {}),
      ...(patch.workspacePath !== undefined ? { workspacePath: patch.workspacePath } : {}),
    };
    const sessionMoved =
      config.adapter !== before.adapter || config.workspacePath !== before.workspacePath;

    try {
      if (patch.name !== undefined && patch.name !== before.name)
        keepNameBeforeRename(this.options.db, agentId, before.name);
      updateAgentConfig(this.options.db, agentId, patch);
      if (sessionMoved) {
        leaveSession(this.options.db, agentId, before);
        setSessionId(this.options.db, agentId, null);
      }
    } catch (error) {
      logError('could not save agent settings:', error);
      return { ok: false, error: 'Could not save the settings.' };
    }

    // rebuild the adapter so it sees the new config.
    this.adapters.get(agentId)?.dispose();
    this.adapters.delete(agentId);
    try {
      this.adapters.set(agentId, this.createAdapter(config));
    } catch (error) {
      logError(`no adapter for ${config.name} (${config.adapter}):`, error);
    }

    // A refusal for a usage limit belongs to the account of the engine that got it
    const limitEnds =
      config.adapter !== before.adapter ||
      (config.model !== before.model && isModelLimit(state.limit?.limitType));
    const switched: AgentState = { ...state, config, ...(sessionMoved ? FRESH_SESSION : {}) };
    const moved: AgentState = withWorkspaceWarning(
      this.withChatSession(limitEnds ? withoutLimit(switched) : switched),
      this.workspaceWarningFor(config),
    );
    this.states.set(agentId, moved);
    if (sessionMoved) this.guard.setAway(agentId, false);
    const next = this.states.get(agentId) ?? moved;
    this.options.onAgentUpdated?.(next);
    return { ok: true, agent: next };
  }

  moveToRoom(agentId: string, roomId: unknown, options: unknown = {}): UpdateAgentResult {
    const state = this.states.get(agentId);
    if (!state) return { ok: false, error: 'Unknown agent.' };
    const rooms = this.options.rooms;
    if (!rooms || typeof roomId !== 'string' || roomId === '' || !rooms.has(roomId)) {
      return { ok: false, error: 'That room is gone.' };
    }
    if (state.config.adapter === 'external') {
      // A terminal session that no room claims ("Not in a room yet"): the user puts it in one.
      const next: AgentState = { ...state, config: { ...state.config, roomId } };
      this.states.set(agentId, next);
      log(`terminal session put in a room: ${next.config.name}`);
      this.options.onAgentUpdated?.(next);
      this.options.onAgentsChanged?.(this.list());
      return { ok: true, agent: next };
    }
    const wantsFolder =
      typeof options === 'object' &&
      options !== null &&
      (options as { useRoomFolder?: unknown }).useRoomFolder === true;
    if (state.busy) {
      return { ok: false, error: `${state.config.name} is busy. Stop the current turn first.` };
    }
    if ((state.config.roomId ?? null) === roomId) {
      return { ok: false, error: `${state.config.name} is already in that room.` };
    }
    if (this.roomIsFull(roomId)) return { ok: false, error: ROOM_FULL };

    const roomFolder = rooms.folderOf?.(roomId) ?? null;
    const sameProject =
      roomFolder !== null &&
      [state.config.workspacePath, state.config.worktreeOf].some(
        (p) => p !== undefined && comparablePath(p) === comparablePath(roomFolder),
      );
    let warning: string | undefined;
    if (wantsFolder && roomFolder !== null && !sameProject) {
      const moved = this.updateAgent(agentId, { workspacePath: roomFolder });
      if (!moved.ok) return moved;
    } else if (roomFolder !== null && !sameProject) {
      warning = `${state.config.name} keeps working in ${state.config.workspacePath}, not in this room's folder (${roomFolder}).`;
    }

    try {
      setAgentRoom(this.options.db, agentId, roomId);
    } catch (error) {
      logError('could not move the agent to another room:', error);
      return { ok: false, error: 'Could not save the move.' };
    }
    const current = this.states.get(agentId) ?? state;
    const next: AgentState = { ...current, config: { ...current.config, roomId } };
    this.states.set(agentId, next);
    log(`agent moved to another room: ${next.config.name}`);
    this.options.onAgentUpdated?.(next);
    this.options.onAgentsChanged?.(this.list());
    return { ok: true, agent: next, ...(warning ? { warning } : {}) };
  }

  private duplicateNameWarning(agentId: string, name: string | undefined): string | null {
    if (name === undefined) return null;
    const wanted = name.trim().toLowerCase();
    for (const [id, other] of this.states) {
      if (id !== agentId && other.config.name.trim().toLowerCase() === wanted) {
        return `Another agent is already called ${other.config.name}.`;
      }
    }
    return null;
  }

  setCharacter(agentId: string, characterId: unknown, source: unknown = 'owner'): ActionResult {
    const state = this.states.get(agentId);
    if (!state) return { ok: false, error: 'Unknown agent.' };
    if (source !== 'owner' && source !== 'random') return { ok: false, error: 'Bad request.' };
    if (
      characterId !== null &&
      !(typeof characterId === 'string' && /^[a-z0-9][a-z0-9_-]{0,47}$/.test(characterId))
    ) {
      return { ok: false, error: 'Unknown character.' };
    }
    try {
      setCharacterId(this.options.db, agentId, characterId, characterId === null ? null : source);
    } catch (error) {
      logError('could not save the character:', error);
      return { ok: false, error: 'Could not save the character.' };
    }
    const next: AgentState = {
      ...state,
      config: {
        ...state.config,
        characterId,
        characterSource: characterId === null ? null : source,
      },
    };
    this.states.set(agentId, next);
    this.options.onAgentUpdated?.(next);
    return { ok: true };
  }

  newSession(agentId: string): ActionResult {
    const state = this.states.get(agentId);
    if (!state) return { ok: false, error: 'Unknown agent.' };
    if (state.config.adapter === 'external') return { ok: false, error: EXTERNAL_SETTINGS_NOTE };
    if (state.busy)
      return { ok: false, error: `${state.config.name} is busy. Stop the current turn first.` };
    try {
      setSessionId(this.options.db, agentId, null);
      rememberSessionName(this.options.db, agentId, null);
      this.states.set(agentId, this.withChatSession({ ...state, ...FRESH_SESSION }));
    } catch (error) {
      logError('could not clear the session:', error);
      return { ok: false, error: 'Could not start a new session.' };
    }
    this.options.turnGate?.sessionReset?.(agentId);
    this.guard.setAway(agentId, false);
    const next = this.states.get(agentId);
    if (next) this.options.onAgentUpdated?.(next); // no event follows until the next message: say it now
    return { ok: true };
  }

  // The full chat history of one agent (a window that missed an update asks for this).
  getMessages(agentId: string): ChatMessage[] {
    return this.states.get(agentId)?.messages ?? [];
  }

  defaultWorkspaceFor(_adapter: AdapterKind, name: string, id: string | null): string {
    const slug = slugify(name);
    return join(this.options.workspaceRoot, `${slug}-${id ? id.slice(0, 8) : 'xxxxxxxx'}`);
  }

  createAgent(raw: unknown): CreateAgentResult {
    const parsed = parseNewAgent(raw);
    if (!parsed.ok) return parsed;
    return this.createAgentFrom(parsed.input);
  }

  async createAgentIsolated(raw: unknown): Promise<CreateAgentResult> {
    const parsed = parseNewAgent(raw);
    if (!parsed.ok) return parsed;
    const input = parsed.input;
    const isolate = this.options.isolate;
    if (
      !isolate ||
      !isEngine(input.adapter) ||
      input.workspacePath === undefined ||
      input.isolate === false
    ) {
      return this.createAgentFrom(input);
    }
    // Same checks as createAgentFrom, BEFORE anything is created on disk.
    if (!isAbsolute(input.workspacePath))
      return { ok: false, error: 'Workspace must be an absolute path.' };
    const picked = resolve(input.workspacePath);
    if (parse(picked).root === picked)
      return { ok: false, error: 'Pick a folder, not a whole drive.' };
    if (this.isDisallowedFor(input.adapter, picked)) return { ok: false, error: DISALLOWED_FOLDER };
    if (this.roomIsFull(this.roomForNew(input, picked))) {
      return { ok: false, error: ROOM_FULL };
    }

    const prepared = await isolate(picked, slugify(input.name));
    if (prepared.kind === 'failed') return { ok: false, error: prepared.error };
    if (prepared.kind === 'not-repo') return this.createAgentFrom(input);
    if (prepared.kind === 'skipped')
      return this.createAgentFrom(input, { notice: prepared.notice });
    return this.createAgentFrom(
      { ...input, workspacePath: prepared.workspacePath },
      {
        worktreeOf: prepared.repoRoot,
        baseBranch: prepared.baseBranch,
        ...(prepared.notice ? { notice: prepared.notice } : {}),
      },
    );
  }

  // The user's own agent that already continues this CLI session (its saved session id), if there
  // is one
  findAgentBySession(sessionId: string): AgentState | null {
    // The session this agent was made to continue is remembered by its first id
    try {
      const linked = getSetting(this.options.db, `resumed:${sessionId}`);
      const state = linked ? this.states.get(linked) : undefined;
      if (state && state.config.adapter !== 'external') return state;
    } catch {
      // the database is not available: fall back to the saved ids
    }
    for (const [agentId, state] of this.states) {
      if (state.config.adapter === 'external' || !isEngine(state.config.adapter)) continue;
      try {
        if (getSessionId(this.options.db, agentId) === sessionId) return state;
      } catch {
        // the database is not available: nothing matches
      }
    }
    return null;
  }

  hookOwnerOf(sessionId: string): AgentState | null {
    const state = this.findAgentBySession(sessionId);
    return state && this.isCopyOf(state.config.id, sessionId) ? null : state;
  }

  private isCopyOf(agentId: string, sessionId: string): boolean {
    try {
      return getSetting(this.options.db, `fork:${agentId}`) === sessionId;
    } catch {
      return false;
    }
  }

  createResumedAgent(
    raw: unknown,
    resume: { sessionId: string; history: ChatMessage[]; fork?: boolean },
  ): CreateAgentResult {
    const parsed = parseNewAgent(raw);
    if (!parsed.ok) return parsed;
    if (!isEngine(parsed.input.adapter)) {
      return { ok: false, error: 'Only Claude Code and Codex sessions can be continued.' };
    }
    if (!SESSION_ID_PATTERN.test(resume.sessionId)) {
      return { ok: false, error: 'That session has an id Crew cannot resume.' };
    }
    const made = this.createAgentFrom({ ...parsed.input, isolate: false });
    if (!made.ok) return made;
    const id = made.agent.config.id;
    try {
      setSessionId(this.options.db, id, resume.sessionId);
      setSetting(this.options.db, `resumed:${resume.sessionId}`, id);
      if (resume.fork === true) setSetting(this.options.db, `fork:${id}`, resume.sessionId);
      // continuing a session keeps its title, which the agent was named after; a copy is named when
      // it starts
      else if (made.agent.config.adapter === 'claude-cli')
        rememberSessionName(this.options.db, id, made.agent.config.name);
      for (const message of resume.history) saveMessage(this.options.db, id, message);
    } catch (error) {
      logError('could not bind the session to the new agent:', error);
      this.removeAgent(id);
      return { ok: false, error: 'Could not save the continued session.' };
    }
    const state = this.withChatSession(createAgentState(made.agent.config, resume.history, 0));
    this.states.set(id, state);
    this.options.onAgentsChanged?.(this.list());
    return { ok: true, agent: state };
  }

  private roomIsFull(roomId: string | null): boolean {
    const own = [...this.states.values()].filter((a) => a.config.adapter !== 'external');
    return (
      own.filter((a) => (a.config.roomId ?? null) === roomId).length >= MAX_AGENTS_PER_ROOM ||
      own.length >= MAX_AGENTS_TOTAL
    );
  }

  private roomForNew(
    input: { roomId?: string; adapter: AdapterKind },
    workspacePath: string,
    worktreeOf?: string | null,
  ): string | null {
    if (input.roomId !== undefined) return input.roomId;
    return (
      this.options.rooms?.peekFor?.({ adapter: input.adapter, workspacePath, worktreeOf }) ?? null
    );
  }

  private createAgentFrom(
    input: NewAgentInput,
    extras: { worktreeOf?: string; baseBranch?: string | null; notice?: string } = {},
  ): CreateAgentResult {
    const id = this.options.newAgentId?.() ?? randomUUID();
    let workspacePath: string;
    if (input.workspacePath !== undefined) {
      if (!isAbsolute(input.workspacePath))
        return { ok: false, error: 'Workspace must be an absolute path.' };
      workspacePath = resolve(input.workspacePath);
      if (parse(workspacePath).root === workspacePath) {
        return { ok: false, error: 'Pick a folder, not a whole drive.' };
      }
      if (this.isDisallowedFor(input.adapter, workspacePath)) {
        return { ok: false, error: DISALLOWED_FOLDER };
      }
    } else if (isEngine(input.adapter)) {
      return { ok: false, error: PICK_FOLDER_FIRST };
    } else {
      workspacePath = this.defaultWorkspaceFor(input.adapter, input.name, id);
    }
    // Checked before anything is made (a folder, a room): a full room refuses the hire as it stands
    if (this.roomIsFull(this.roomForNew(input, workspacePath, extras.worktreeOf))) {
      return { ok: false, error: ROOM_FULL };
    }
    try {
      this.options.ensureWorkspace?.(workspacePath);
    } catch (error) {
      return {
        ok: false,
        error: `Could not create that folder: ${error instanceof Error ? error.message : String(error)}`,
      };
    }

    // The room (B7): the one the caller named, else the room of this folder (made when there is
    // none)
    let roomId: string | null = null;
    if (input.roomId !== undefined) {
      if (this.options.rooms && !this.options.rooms.has(input.roomId)) {
        return { ok: false, error: 'That room is gone.' };
      }
      roomId = input.roomId;
    } else if (this.options.rooms) {
      roomId = this.options.rooms.resolveFor({
        adapter: input.adapter,
        workspacePath,
        worktreeOf: extras.worktreeOf ?? null,
      });
    }

    const config: AgentConfig = {
      id,
      name: input.name,
      role: input.role,
      color: input.color,
      voice: input.voice,
      voiceMuted: false,
      workspacePath,
      model: input.model,
      ...(input.effort ? { effort: input.effort } : {}),
      adapter: input.adapter,
      permissionProfile: input.permissionProfile,
      ...(extras.worktreeOf ? { worktreeOf: extras.worktreeOf } : {}),
      ...(extras.baseBranch ? { baseBranch: extras.baseBranch } : {}),
      ...(roomId ? { roomId } : {}),
      ...(input.characterId
        ? { characterId: input.characterId, characterSource: 'random' as const }
        : {}),
    };
    try {
      insertAgent(this.options.db, config);
      if (input.characterId) setCharacterId(this.options.db, id, input.characterId, 'random');
    } catch (error) {
      logError('could not save the new agent:', error);
      return { ok: false, error: 'Could not save the new agent.' };
    }
    const state = createAgentState(config, [], 0);
    this.states.set(id, state);
    try {
      this.adapters.set(id, this.createAdapter(config));
    } catch (error) {
      logError(`no adapter for ${config.name} (${config.adapter}):`, error);
    }
    log(`agent created: ${config.name} (${config.role}, ${config.adapter})`);
    this.options.onAgentsChanged?.(this.list());
    return { ok: true, agent: state, ...(extras.notice ? { notice: extras.notice } : {}) };
  }

  removeAgent(agentId: string): SimpleResult {
    const state = this.states.get(agentId);
    if (!state) return { ok: false, error: 'Unknown agent.' };
    if (state.config.adapter === 'external') {
      return { ok: false, error: 'A terminal session leaves when it ends in the terminal.' };
    }
    if (state.busy)
      return { ok: false, error: `${state.config.name} is busy. Stop the current turn first.` };

    const workspace = state.config.workspacePath;
    try {
      const shared = otherWorkspaces(this.options.db, agentId).some(
        (other) => normalizeWorkspace(other) === normalizeWorkspace(workspace),
      );
      deleteAgentRows(this.options.db, agentId, workspace, !shared);
    } catch (error) {
      logError('could not remove the agent:', error);
      return { ok: false, error: 'Could not remove the agent.' };
    }
    const adapter = this.adapters.get(agentId);
    try {
      adapter?.dispose();
    } catch (error) {
      logError('adapter cleanup failed while removing an agent:', error);
    }
    this.adapters.delete(agentId);
    this.states.delete(agentId);
    log(`agent removed: ${state.config.name}`);
    this.options.onAgentsChanged?.(this.list());
    return { ok: true };
  }

  addExternal(config: AgentConfig, handle: ExternalHandle): boolean {
    if (this.disposed || config.adapter !== 'external' || this.states.has(config.id)) return false;
    this.states.set(config.id, createAgentState(config, [], 0));
    this.externals.set(config.id, handle);
    this.options.onAgentsChanged?.(this.list());
    return true;
  }

  updateExternal(
    agentId: string,
    patch: { name?: string; external?: Partial<ExternalInfo> },
  ): void {
    const state = this.states.get(agentId);
    if (this.disposed || !state || state.config.adapter !== 'external' || !state.config.external)
      return;
    const config: AgentConfig = {
      ...state.config,
      ...(patch.name !== undefined ? { name: patch.name } : {}),
      ...(patch.external ? { external: { ...state.config.external, ...patch.external } } : {}),
    };
    const next: AgentState = { ...state, config };
    this.states.set(agentId, next);
    this.options.onAgentUpdated?.(next);
    if (patch.name !== undefined) this.options.onAgentsChanged?.(this.list());
  }

  ownCliSessionIds(): Set<string> {
    const ids = new Set<string>();
    for (const [agentId, state] of this.states) {
      if (state.config.adapter === 'external') continue;
      try {
        const id = getSessionId(this.options.db, agentId);
        // (until its first turn a copy still holds the original's id: that session is the user's,
        // not the agent's)
        if (id && !this.isCopyOf(agentId, id)) ids.add(id);
      } catch {
        // the database is not available: nothing to exclude
      }
    }
    return ids;
  }

  removeExternal(agentId: string): void {
    if (!this.externals.delete(agentId)) return;
    this.states.delete(agentId);
    this.options.onAgentsChanged?.(this.list());
  }

  publishExternal(event: RawAgentEvent): void {
    if (this.disposed) return;
    if (this.externals.has(event.agentId)) {
      this.bus.publish(event);
      return;
    }
    if (!this.routed.has(event.agentId)) return;
    // Status for an agent whose session is open in Claude.
    const state = this.states.get(event.agentId);
    if (!state || (state.busy && !this.routedBusy.has(event.agentId))) return;
    if (['message_done', 'message_delta', 'file_read', 'file_write'].includes(event.type)) return;
    if (event.type === 'turn_start') this.routedBusy.add(event.agentId);
    if (event.type === 'turn_end') this.routedBusy.delete(event.agentId);
    this.bus.publish(event);
  }

  // The agent's session is also reported by the user's Claude hooks
  attachRouted(agentId: string, handle: ExternalHandle): boolean {
    const state = this.states.get(agentId);
    if (this.disposed || !state || state.config.adapter === 'external') return false;
    this.routed.set(agentId, handle);
    return true;
  }

  detachRouted(agentId: string): void {
    this.routed.delete(agentId);
    this.routedBusy.delete(agentId);
  }

  private runsOwnTurn(state: AgentState): boolean {
    return state.busy && !this.routedBusy.has(state.config.id);
  }

  sessionIdOf(agentId: string): string | null {
    try {
      return getSessionId(this.options.db, agentId) ?? null;
    } catch {
      return null;
    }
  }

  isAway(agentId: string): boolean {
    return this.guard.isAway(agentId);
  }

  /** Hand the session to Claude: Crew shows it but starts nothing until the user takes it back */
  markAway(agentId: string): ActionResult {
    const state = this.states.get(agentId);
    if (!state || state.config.adapter !== 'claude-cli')
      return { ok: false, error: 'Unknown agent.' };
    this.guard.setAway(agentId, true);
    return { ok: true };
  }

  clearAway(agentId: string): void {
    this.guard.setAway(agentId, false);
  }

  // "Take back": ends the away state, but only when Claude no longer holds the session (else a copy
  // is offered)
  takeBack(agentId: string): TakeBackResult {
    if (!this.states.has(agentId)) return { ok: false, error: 'Unknown agent.', canCopy: false };
    return this.guard.takeBack(agentId);
  }

  takeBackIfFree(agentId: string): boolean {
    const state = this.states.get(agentId);
    if (!state || state.config.adapter !== 'claude-cli') return true;
    return this.guard.takeBackIfFree(agentId);
  }

  // What Claude's list of running sessions says about this agent's session.
  holderOf(agentId: string, options?: HolderOptions): SessionHolder {
    return this.guard.holderOf(agentId, options);
  }

  makeCopy(agentId: string): ActionResult {
    const state = this.states.get(agentId);
    if (!state || state.config.adapter !== 'claude-cli')
      return { ok: false, error: 'Unknown agent.' };
    if (this.runsOwnTurn(state))
      // (a turn Claude runs in the original is no reason: that is what a copy is for)
      return { ok: false, error: `${state.config.name} is busy. Stop the current turn first.` };
    const sessionId = this.sessionIdOf(agentId);
    if (sessionId === null) return { ok: false, error: 'This agent has no session to copy yet.' };
    try {
      setSetting(this.options.db, `fork:${agentId}`, sessionId);
    } catch (error) {
      logError('could not save the copy:', error);
      return { ok: false, error: 'Could not make a copy.' };
    }
    this.options.onSessionCopied?.(sessionId);
    this.guard.setAway(agentId, false);
    return { ok: true };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const waiting of this.starting.values()) waiting.controller.abort();
    this.starting.clear();
    this.unsubscribe();
    this.guard.dispose();
    this.externals.clear();
    this.routed.clear();
    for (const adapter of this.adapters.values()) adapter.dispose();
    this.adapters.clear();
  }

  // The one call of adapter.send(). Reached only through startTurn (ticket-guarded).
  private dispatch(adapter: AgentAdapter, agentId: string, turnId: string, message: string): void {
    try {
      adapter.send({ turnId, text: message });
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      logError(`adapter for ${agentId} failed to start the turn:`, error);
      this.bus.publish({ type: 'error', agentId, turnId, payload: { message: detail } });
      this.bus.publish({ type: 'turn_end', agentId, turnId, payload: { reason: 'error' } });
    }
  }

  private async dispatchAfterHook(
    hook: NonNullable<AgentManagerOptions['beforeTurn']>,
    agentId: string,
    turnId: string,
    message: string,
    adapter: AgentAdapter,
  ): Promise<void> {
    const controller = new AbortController();
    const pending = { controller };
    this.starting.set(agentId, pending);
    const workspacePath = this.states.get(agentId)?.config.workspacePath ?? '';
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const job = Promise.resolve()
        .then(() => hook.run({ agentId, turnId, workspacePath, signal: controller.signal }))
        .catch((error: unknown) => logError('pre-turn job failed (the turn goes on):', error));
      const cap = new Promise<void>((done) => {
        timer = setTimeout(() => {
          logError(`pre-turn job for ${agentId} took too long; starting the turn without it`);
          controller.abort();
          done();
        }, hook.capMs ?? BEFORE_TURN_CAP_MS);
      });
      await Promise.race([job, cap]);
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
    if (this.starting.get(agentId) !== pending || this.disposed) return;
    const writer = this.states.get(agentId);
    if (writer && this.checkWriter(writer)?.ok === false) {
      this.yieldToClaude(agentId);
      return;
    }
    this.starting.delete(agentId);
    this.dispatch(adapter, agentId, turnId, message);
  }

  private loadAgents(): void {
    const { db, workspaceRoot, historyLimit = HISTORY_LIMIT } = this.options;
    // Agents saved on an engine Crew no longer has (Gemini CLI) move to Claude Code, with a note in
    // their chat
    try {
      const moved = migrateRetiredEngines(db);
      if (moved.length > 0) log(`moved ${moved.length} Gemini agent(s) to Claude Code`);
    } catch (error) {
      logError('could not move Gemini agents to Claude Code:', error);
    }
    for (const config of listAgents(db, workspaceRoot)) {
      try {
        this.options.ensureWorkspace?.(config.workspacePath);
      } catch (error) {
        logError(`could not create workspace for ${config.name}:`, error);
      }
      const history = loadRecentMessages(db, config.id, historyLimit);
      const loaded = withWorkspaceWarning(
        this.withChatSession(createAgentState(config, history, countUserMessages(db, config.id))),
        this.workspaceWarningFor(config),
      );
      this.states.set(
        config.id,
        config.adapter === 'claude-cli' && this.guard.hydrate(config.id)
          ? { ...loaded, away: true }
          : loaded,
      );
      try {
        this.adapters.set(config.id, this.createAdapter(config));
      } catch (error) {
        logError(`no adapter for ${config.name} (${config.adapter}):`, error);
      }
    }
    log(`agents loaded: ${this.states.size}`);
  }

  private withChatSession(state: AgentState): AgentState {
    const { chatSession: _old, ...rest } = state;
    void _old;
    const session = chatSessionOf(this.options.db, state.config);
    return session ? { ...rest, chatSession: session } : rest;
  }

  // The CLI said which session it works in. A new one (or a copy) carries the name the agent has
  // now.
  private sessionStarted(config: AgentConfig, sessionId: string): void {
    const { db } = this.options;
    const before = getSessionId(db, config.id);
    const fresh = before === null || (before !== sessionId && this.isForkPending(config.id));
    if (before !== sessionId) setSessionId(db, config.id, sessionId);
    const state = this.states.get(config.id);
    if (fresh && config.adapter === 'claude-cli')
      rememberSessionName(db, config.id, state?.config.name ?? config.name);
    if (state && (fresh || before !== sessionId))
      this.states.set(config.id, this.withChatSession(state)); // travels with the turn's next event
  }

  private sessionLost(agentId: string): void {
    setSessionId(this.options.db, agentId, null);
    rememberSessionName(this.options.db, agentId, null);
    const state = this.states.get(agentId);
    if (state) this.states.set(agentId, this.withChatSession(state));
  }

  private createAdapter(config: AgentConfig): AgentAdapter {
    const emit = (event: RawAgentEvent) => this.fromAdapter(config.id, event);
    if (this.options.adapterFactory) return this.options.adapterFactory(config, emit);
    if (config.adapter === 'mock') {
      return new MockAdapter(config, emit, this.options.scheduler ?? realScheduler);
    }
    if (config.adapter === 'claude-cli') {
      const cli = this.options.cli;
      const { db } = this.options;
      return new ClaudeCodeCLIAdapter(config, emit, {
        getCliPath: () => cli?.getCliPath() ?? null,
        // (a rename keeps this adapter: the name is the agent's own as it is now)
        getAgentName: () => this.states.get(config.id)?.config.name ?? config.name,
        getSessionId: () => getSessionId(db, config.id),
        onSessionId: (id) => this.sessionStarted(config, id),
        clearSessionId: () => this.sessionLost(config.id),
        shouldFork: () => this.isForkPending(config.id),
        isLinkedSession: (sessionId) => {
          try {
            return getSetting(db, `resumed:${sessionId}`) === config.id;
          } catch {
            return false;
          }
        },
        ...(cli?.onAuthProblem ? { onAuthProblem: cli.onAuthProblem } : {}),
        ...(cli?.spawn ? { spawn: cli.spawn } : {}),
        ...(cli?.killTree ? { killTree: cli.killTree } : {}),
        ensureDir: (path) => this.options.ensureWorkspace?.(path),
        ...(cli?.getTestCommand
          ? { getTestCommand: () => cli.getTestCommand?.(config.workspacePath) ?? '' }
          : {}),
        ...(cli?.getAllowApiKey ? { getAllowApiKey: cli.getAllowApiKey } : {}),
        ...(cli?.approvals
          ? {
              approvals: {
                ...cli.approvals,
                isAlwaysAllowed: (workspace, key) => isAlwaysAllowed(db, workspace, key),
                addAlwaysAllow: (workspace, key) => addAlwaysAllow(db, workspace, key),
              },
            }
          : {}),
      });
    }
    if (isOtherEngine(config.adapter)) {
      const engine = config.adapter;
      const cli = this.options.cli;
      const engines = this.options.engines;
      const { db } = this.options;
      return new EngineCliAdapter(config, emit, engine, {
        getLaunch: () => engines?.getLaunch(engine) ?? null,
        getSessionId: () => getSessionId(db, config.id),
        onSessionId: (id) => this.sessionStarted(config, id),
        clearSessionId: () => this.sessionLost(config.id),
        ...(engines?.readLimits
          ? {
              readLimits: (id: string) => engines.readLimits?.(engine, id) ?? Promise.resolve(null),
            }
          : {}),
        ...(engines?.onAuthProblem ? { onAuthProblem: () => engines.onAuthProblem?.(engine) } : {}),
        ...(cli?.spawn ? { spawn: cli.spawn } : {}),
        killTree: cli?.killTree ?? killProcessTree,
        ensureDir: (path) => this.options.ensureWorkspace?.(path),
        ...(cli?.getTestCommand
          ? { getTestCommand: () => cli.getTestCommand?.(config.workspacePath) ?? '' }
          : {}),
      });
    }
    throw new Error(`Adapter "${config.adapter}" is not available yet.`);
  }

  private isForkPending(agentId: string): boolean {
    const { db } = this.options;
    try {
      const original = getSetting(db, `fork:${agentId}`);
      return original !== null && original !== undefined && original === getSessionId(db, agentId);
    } catch {
      return false;
    }
  }

  // Only Claude Code sessions have an user elsewhere to respect (Codex and practice agents have no
  // such list)
  private checkWriter(state: AgentState) {
    return state.config.adapter === 'claude-cli' ? this.guard.check(state.config.id) : null;
  }

  private makeGuard(): SessionGuard {
    const { db } = this.options;
    return new SessionGuard({
      ...(this.options.liveRegistry ? { registry: this.options.liveRegistry } : {}),
      scheduler: this.options.scheduler ?? realScheduler,
      ...(this.options.yieldPollMs !== undefined ? { pollMs: this.options.yieldPollMs } : {}),
      sessionIdOf: (agentId) => this.sessionIdOf(agentId),
      isForkPending: (agentId) => this.isForkPending(agentId),
      isBusy: (agentId) => this.states.get(agentId)?.busy === true,
      onYield: (agentId) => this.yieldToClaude(agentId),
      loadAway: (agentId) => getSetting(db, `away:${agentId}`) !== null,
      saveAway: (agentId, away) => setSetting(db, `away:${agentId}`, away ? '1' : null),
      onAwayChanged: (agentId, away) => {
        const state = this.states.get(agentId);
        if (!state) return;
        const { away: _old, ...rest } = state;
        void _old;
        const next: AgentState = away ? { ...rest, away: true } : rest;
        this.states.set(agentId, next);
        this.options.onAgentUpdated?.(next);
      },
    });
  }

  private yieldToClaude(agentId: string): void {
    const state = this.states.get(agentId);
    if (!state?.busy) return;
    if (state.currentTurnId) {
      this.bus.publish({
        type: 'note',
        agentId,
        turnId: state.currentTurnId,
        payload: { text: SESSION_PAUSED_NOTE },
      });
    }
    this.stop(agentId);
  }

  private isInsideAppWorkspaces(path: string): boolean {
    const root = resolve(this.options.workspaceRoot);
    const target = resolve(path);
    return target === root || target.startsWith(root.endsWith(sep) ? root : root + sep);
  }

  /** True when a real (Claude Code) agent may not work in this folder. The mock agent never is. */
  private isDisallowedFor(adapter: AdapterKind, path: string): boolean {
    const rules = this.options.workspaceRules;
    return isEngine(adapter) && rules !== undefined && isDisallowedWorkspace(path, rules);
  }

  private workspaceWarningFor(config: AgentConfig): string | null {
    return this.isDisallowedFor(config.adapter, config.workspacePath) ? DISALLOWED_FOLDER : null;
  }

  private fromAdapter(agentId: string, event: RawAgentEvent): void {
    const state = this.states.get(agentId);
    if (!state || this.disposed) return;
    if (event.type === 'turn_start') {
      logError(
        `ignored turn_start from the adapter of ${agentId}; only startTurn() may begin turns`,
      );
      return;
    }
    if (!state.busy || event.turnId !== state.currentTurnId) return; // late/stray event
    this.bus.publish({ ...event, agentId });
  }

  private handleEvent(event: AgentEvent): void {
    const before = this.states.get(event.agentId);
    if (!before) return;
    const after = reduceAgent(before, event);
    this.states.set(event.agentId, after);

    const external = before.config.adapter === 'external'; // never saved
    if (!external && event.type === 'message_done' && !event.parentId) {
      // The reply this event finished
      const saved = after.messages.find(
        (m, i) => m.role === 'assistant' && m !== before.messages[i],
      );
      if (saved) this.persist(event.agentId, saved);
    }
    if (event.type === 'turn_end') this.guard.unwatch(event.agentId);
    if (event.type === 'turn_end' && event.payload.usage) {
      this.options.meter.recordTokens(event.agentId, event.payload.usage);
    }
    this.options.onEvent(makeEventMessage(event, before, after));
  }

  private persist(agentId: string, message: AgentState['messages'][number]): void {
    try {
      saveMessage(this.options.db, agentId, message);
    } catch (error) {
      logError('could not save chat message:', error);
    }
  }
}
