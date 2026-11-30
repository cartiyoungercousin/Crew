// Turns hook events from terminal sessions into normalized agent events

import type { AgentConfig, ExternalInfo } from '@shared/agent';
import type { ApprovalDecision, RawAgentEvent, SubagentWho, ToolKind } from '@shared/events';
import {
  EXTERNAL_COLOR,
  EXTERNAL_IDLE_MS,
  EXTERNAL_ROLE,
  MAX_DISCOVERED_SESSIONS,
  MAX_EXTERNAL_SESSIONS,
  MAX_SESSION_ALIAS,
  type ExternalHookRequest,
  type ExternalReply,
} from '@shared/external';
import { DISCOVERED_PROMPT, HELPERS_PROMPT, IMPLICIT_PROMPT } from '@shared/unseenPrompt';
import { guardCheck } from '../approvals/guard';
import { approvalDetail } from '../approvals/detail';
import { classify } from '../approvals/policy';
import type { TranscriptSource } from './TranscriptTailer';
import type { TranscriptEvent } from './transcriptParser';
import type { AgentDefinition } from './agentDefs';
import type {
  Activity,
  DiscoveredSession,
  TeamMember,
  TranscriptMeta,
  TurnBroken,
} from './transcriptDiscovery';
import { pickSessionName, uniqueName } from './sessionName';
import { newSessionStamp, terminalTurnId } from './terminalTurnId';
import { toolKind, toolTarget } from '../agents/cli/streamParser';
import type { Scheduler } from '../agents/Scheduler';

export interface ExternalHandle {
  approve(requestId: string, decision: ApprovalDecision): boolean | void;
}

/** What the manager needs from AgentManager (a narrow interface, so tests use a fake) */
export interface ExternalHost {
  addExternal(config: AgentConfig, handle: ExternalHandle): boolean;
  removeExternal(agentId: string): void;
  attachRouted?(agentId: string, handle: ExternalHandle): boolean;
  detachRouted?(agentId: string): void;
  // Publish an event for an external agent (turn_start included: the hook, not an adapter, begins
  // turns)
  publishExternal(event: RawAgentEvent): void;
  updateExternal?(
    agentId: string,
    patch: { name?: string; external?: Partial<ExternalInfo> },
  ): void;
}

export interface ExternalSessionManagerOptions {
  host: ExternalHost;
  scheduler: Scheduler;
  now?: () => number;
  getPermissionTimeoutMs: () => number;
  idleMs?: number;
  maxSessions?: number;
  transcripts?: TranscriptSource;
  // Reads a transcript's own title / first prompt / team (read-only).
  describe?: (
    sessionId: string,
    transcriptPath: string,
  ) => Promise<{ meta: TranscriptMeta; team: TeamMember[] } | null>;
  ownAgentFor?: (sessionId: string) => string | null;
  lookupAgent?: (cwd: string, type: string) => Promise<AgentDefinition | null>;
  getAliases?: () => Record<string, string>;
  /** Persist (or, with null, clear) the user's name for a session. Crew's own settings only. */
  saveAlias?: (sessionId: string, alias: string | null) => void;
}

interface PendingPermission {
  requestId: string;
  toolUseId: string;
  tool: string;
  signature: string;
  parentId: string | undefined;
  timer: unknown;
  resolvers: ((reply: ExternalReply) => void)[];
}

interface OpenTool {
  tool: string;
  signature: string;
  kind: ToolKind;
  target: string | undefined;
  parentId: string | undefined;
  subagent: boolean;
  // An Agent / Task call started with run_in_background
  backgroundHelper: boolean;
}

interface Session {
  sessionId: string;
  agentId: string;
  name: string;
  cwd: string;
  turnId: string | null;
  turnStartedAt: number;
  broken: boolean;
  turnSeq: number;
  stamp: string;
  replay: boolean;
  fileMtime: number;
  replayArmed: boolean;
  reqSeq: number;
  lastEvent: number;
  pending: Map<string, PendingPermission>;
  openTools: Map<string, OpenTool>;
  subagents: { toolUseId: string; cliAgentId: string | null }[];
  transcriptRefused: string | null;
  postedTexts: string[];
  /** 'hook' = its hooks report to Crew; 'transcript' = only seen by reading its transcript file */
  source: 'hook' | 'transcript';
  meta: Pick<TranscriptMeta, 'customTitle' | 'aiTitle' | 'firstPrompt'>;
  nameSource: NonNullable<ExternalInfo['nameSource']>;
  team: TeamMember[];
  shown: { state: 'working' | 'waiting' | 'idle' | null; toolId: string | null };
  describedAt: number;
  // Transcript-only sessions: the subagents shown, by id, as JSON of who they are (so only changes
  // are published).
  shownSubagents: Map<string, string>;
  shownHelperActivity: Map<string, string>;
  shownBackground: string;
  shownWaiting: string;
  /** Transcript-only sessions: helpers that dropped out of a read, by id: when */
  helperMissing: Map<string, number>;
  backgroundHelpers: Map<string, { description: string; who: SubagentWho | undefined }>;
  // The open turn exists only because background helpers are still running: it ends with the last
  // one
  helperTurn: boolean;
  carried: { toolUseId: string; cliAgentId: string | null }[];
  entrypoint: string | null;
  transcriptHelpers: {
    id: string;
    agentId: string | undefined;
    description: string;
    who: SubagentWho;
  }[];
  transcriptSeen: Set<string>;
  // Hook sessions: helpers a SubagentStop ended, ignored until the transcript stops listing them
  // too
  hookEnded: Set<string>;
  commandsRunning: number;
  lastRead: DiscoveredSession | null;
  // True when the session is one of Crew's own agents' (see ownAgentFor): status only, no
  // transcript, no replies
  routed: boolean;
}

export const EXPIRED_NOTE = 'This request already timed out in Claude; answer it there.';
const NONE: ExternalReply = { action: 'none' };
const SWEEP_MS = 60_000;
export const HELPER_GONE_GRACE_MS = 10_000;
const MAX_NOTED = 500;
const MAX_ENDED = 200;
export const ENDED_SLACK_MS = 60_000;
/** How often a hook session reads its transcript for a title again */
const DESCRIBE_EVERY_MS = 60_000;
const WAITING_NOTE = 'Waiting in the terminal (a prompt, or a tool still running)';
// Most reply texts remembered per turn for the "post it once" check.
const MAX_POSTED_TEXTS = 50;
const FILE_READ_TOOLS = new Set(['Read', 'NotebookRead']);
const FILE_WRITE_TOOLS = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit']);

interface WantedHelper {
  id: string;
  description: string;
  who: SubagentWho;
  activity?: Activity;
}

function whoOf(agentType: string | undefined, name: string | undefined): SubagentWho | undefined {
  if (agentType === undefined && name === undefined) return undefined;
  return {
    ...(agentType !== undefined ? { agentType: clip(agentType, 80) } : {}),
    ...(name !== undefined ? { name: clip(name, 60) } : {}),
  };
}

const asRecord = (v: unknown): Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
const asString = (v: unknown): string | undefined =>
  typeof v === 'string' && v !== '' ? v : undefined;
const firstLine = (text: string) =>
  text
    .split(/\r?\n/)
    .find((l) => l.trim() !== '')
    ?.trim() ?? '';
const clip = (text: string, max: number) =>
  text.length > max ? text.slice(0, max - 1) + '…' : text;
/** Whitespace-insensitive form of a reply, for comparing what the hook and the transcript posted */
const normalizeText = (text: string) => text.replace(/\s+/g, ' ').trim();

function staysOutOfIt(mode: string | undefined, tool: string): boolean {
  if (mode === 'bypassPermissions') return true;
  return mode === 'acceptEdits' && FILE_WRITE_TOOLS.has(tool);
}

// Stable text for comparing a PreToolUse input with a PermissionRequest input.
function signatureOf(tool: string, input: unknown): string {
  try {
    return `${tool}\n${JSON.stringify(input)}`;
  } catch {
    return tool;
  }
}

export class ExternalSessionManager {
  private readonly sessions = new Map<string, Session>();
  private readonly foundNoted = new Set<string>();
  private readonly ended = new Map<string, number>();
  private sweepTimer: unknown = null;
  private disposed = false;
  private readonly now: () => number;

  constructor(private readonly options: ExternalSessionManagerOptions) {
    this.now = options.now ?? Date.now;
  }

  start(): void {
    if (this.sweepTimer !== null || this.disposed) return;
    const tick = () => {
      this.sweep();
      if (!this.disposed) this.sweepTimer = this.options.scheduler.setTimeout(tick, SWEEP_MS);
    };
    this.sweepTimer = this.options.scheduler.setTimeout(tick, SWEEP_MS);
  }

  get sessionCount(): number {
    return this.sessions.size;
  }

  sweep(): void {
    const idle = this.options.idleMs ?? EXTERNAL_IDLE_MS;
    for (const session of [...this.sessions.values()]) {
      if (this.now() - session.lastEvent >= idle) this.removeSession(session);
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.sweepTimer !== null) this.options.scheduler.clearTimeout(this.sweepTimer);
    this.sweepTimer = null;
    for (const session of [...this.sessions.values()]) this.removeSession(session);
  }

  /** One hook call from the server. Resolves to what the hook script should print. */
  handle(request: ExternalHookRequest, signal: AbortSignal): Promise<ExternalReply> {
    if (this.disposed) return Promise.resolve(NONE);
    const { event, payload } = request;
    const sessionId = asString(payload.session_id);
    if (!sessionId || sessionId.length > 200) return Promise.resolve(NONE);

    if (event === 'SessionEnd') {
      const existing = this.sessions.get(sessionId);
      if (existing) this.removeSession(existing);
      this.markEnded(sessionId);
      return Promise.resolve(NONE);
    }
    this.ended.delete(sessionId); // a hook for it again: the session was resumed

    const session = this.ensureSession(sessionId, asString(payload.cwd) ?? '');
    if (!session) return Promise.resolve(NONE);
    session.lastEvent = this.now();
    if (session.source === 'transcript') this.becomeHooked(session);
    if (!session.routed) this.followTranscript(session, payload);

    switch (event) {
      case 'SessionStart':
        return Promise.resolve(NONE);
      case 'UserPromptSubmit':
        this.onPrompt(session, asString(payload.prompt) ?? '');
        return Promise.resolve(NONE);
      case 'PreToolUse':
        return Promise.resolve(this.preToolUse(session, payload));
      case 'PostToolUse':
        this.postToolUse(session, payload, true);
        return Promise.resolve(NONE);
      case 'PostToolUseFailure':
        this.postToolUse(session, payload, false);
        return Promise.resolve(NONE);
      case 'PermissionRequest':
        return this.permissionRequest(session, payload, signal);
      case 'Notification':
        this.notification(session, payload);
        return Promise.resolve(NONE);
      case 'Stop':
        this.stop(session, payload);
        return Promise.resolve(NONE);
      case 'SubagentStop':
        this.subagentStop(session, payload);
        return Promise.resolve(NONE);
    }
  }

  private ensureSession(
    sessionId: string,
    cwd: string,
    source: 'hook' | 'transcript' = 'hook',
    meta?: Pick<TranscriptMeta, 'customTitle' | 'aiTitle' | 'firstPrompt'>,
  ): Session | null {
    const existing = this.sessions.get(sessionId);
    if (existing) {
      if (cwd !== '') existing.cwd = existing.cwd || cwd;
      return existing;
    }
    if (this.sessions.size >= (this.options.maxSessions ?? MAX_EXTERNAL_SESSIONS)) return null;

    const ownAgent = source === 'hook' ? (this.options.ownAgentFor?.(sessionId) ?? null) : null;
    const agentId = ownAgent ?? `ext-${sessionId.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 60)}`;
    const session: Session = {
      sessionId,
      agentId,
      name: '',
      cwd,
      turnId: null,
      turnStartedAt: 0,
      broken: false,
      turnSeq: 0,
      stamp: newSessionStamp(),
      replay: false,
      replayArmed: false,
      fileMtime: 0,
      reqSeq: 0,
      lastEvent: this.now(),
      pending: new Map(),
      openTools: new Map(),
      subagents: [],
      transcriptRefused: null,
      postedTexts: [],
      source,
      meta: {
        customTitle: meta?.customTitle ?? null,
        aiTitle: meta?.aiTitle ?? null,
        firstPrompt: meta?.firstPrompt ?? null,
      },
      nameSource: 'folder',
      team: [],
      shown: { state: null, toolId: null },
      describedAt: Number.NEGATIVE_INFINITY,
      shownSubagents: new Map(),
      shownHelperActivity: new Map(),
      shownBackground: '[]',
      shownWaiting: '',
      helperMissing: new Map(),
      backgroundHelpers: new Map(),
      helperTurn: false,
      carried: [],
      entrypoint: null,
      transcriptHelpers: [],
      transcriptSeen: new Set(),
      hookEnded: new Set(),
      commandsRunning: 0,
      lastRead: null,
      routed: ownAgent !== null,
    };
    const picked = this.workOutName(session);
    session.name = picked.name;
    session.nameSource = picked.source;
    const config: AgentConfig = {
      id: agentId,
      name: session.name,
      role: EXTERNAL_ROLE,
      color: EXTERNAL_COLOR,
      voice: null,
      voiceMuted: true,
      workspacePath: cwd,
      model: null,
      adapter: 'external',
      permissionProfile: 'ask',
      external: { sessionId, cwd, seen: source, nameSource: session.nameSource },
    };
    const handle: ExternalHandle = {
      approve: (id, decision) => this.approve(session, id, decision),
    };
    if (ownAgent !== null) {
      if (!this.options.host.attachRouted?.(ownAgent, handle)) return null;
    } else if (!this.options.host.addExternal(config, handle)) return null;
    this.sessions.set(sessionId, session);
    return session;
  }

  private workOutName(session: Session): {
    name: string;
    source: NonNullable<ExternalInfo['nameSource']>;
  } {
    const aliases = this.options.getAliases?.() ?? {};
    const { base, source } = pickSessionName({
      alias: aliases[session.sessionId],
      customTitle: session.meta.customTitle,
      aiTitle: session.meta.aiTitle,
      firstPrompt: session.meta.firstPrompt,
      cwd: session.cwd,
    });
    const others = [...this.sessions.values()].filter((o) => o !== session).map((o) => o.name);
    return { name: uniqueName(base, others), source };
  }

  // Work the name out again (a title arrived, the user renamed it) and tell the office if it
  // changed.
  private refreshName(session: Session): void {
    const { name, source } = this.workOutName(session);
    if (name === session.name && source === session.nameSource) return;
    session.name = name;
    session.nameSource = source;
    this.options.host.updateExternal?.(session.agentId, { name, external: { nameSource: source } });
  }

  renameSession(agentId: string, name: string): { ok: true } | { ok: false; error: string } {
    const session = [...this.sessions.values()].find((s) => s.agentId === agentId);
    if (!session) return { ok: false, error: 'That session has ended.' };
    const clean = name.replace(/\s+/g, ' ').trim();
    if (clean.length > MAX_SESSION_ALIAS) {
      return { ok: false, error: `Use ${MAX_SESSION_ALIAS} characters or fewer.` };
    }
    this.options.saveAlias?.(session.sessionId, clean === '' ? null : clean);
    this.refreshName(session);
    return { ok: true };
  }

  refreshNames(): void {
    for (const session of this.sessions.values()) this.refreshName(session);
  }

  private becomeHooked(session: Session): void {
    session.source = 'hook';
    session.shown = { state: null, toolId: null };
    this.options.host.updateExternal?.(session.agentId, { external: { seen: 'hook' } });
  }

  transcriptOnlyIds(): string[] {
    return [...this.sessions.values()]
      .filter((s) => s.source === 'transcript')
      .map((s) => s.sessionId);
  }

  // Every session Crew follows (hook or transcript): what the quick refresh re-reads.
  followedIds(): string[] {
    return [...this.sessions.keys()];
  }

  isHooked(sessionId: string): boolean {
    return this.sessions.get(sessionId)?.source === 'hook';
  }

  async ingestDiscovered(found: readonly DiscoveredSession[]): Promise<void> {
    if (this.disposed) return;
    for (const d of found) {
      if (this.disposed) return;
      let session = this.sessions.get(d.sessionId) ?? null;
      if (!session) {
        if (this.endedRecently(d)) continue; // it said SessionEnd: its file is only recent, not running
        if (this.transcriptOnlyIds().length >= MAX_DISCOVERED_SESSIONS) continue;
        session = this.ensureSession(d.sessionId, d.cwd, 'transcript', d.meta);
        if (!session) continue;
        session.lastEvent = Math.max(d.mtimeMs, 0);
        session.fileMtime = d.mtimeMs;
        this.watchPath(session, d.transcriptPath);
      }
      // A session a Claude process holds is running however quiet its file is: it must not be swept
      // as idle
      if (d.live) session.lastEvent = this.now();
      this.learn(session, { meta: d.meta, team: d.team });
      if (session.source !== 'transcript') {
        // Hooks drive the lead (prompts, tools, approvals, replies)
        session.lastRead = d;
        await this.showHookHelpers(session, d);
        continue;
      }
      session.lastEvent = Math.max(session.lastEvent, d.mtimeMs);
      this.followAgain(session, d);
      await this.showActivity(session, d);
    }
  }

  forgetSession(sessionId: string): void {
    const session = this.sessions.get(sessionId);
    if (session && !session.routed) this.removeSession(session);
  }

  releaseSession(sessionId: string): void {
    const session = this.sessions.get(sessionId);
    if (session?.routed) this.removeSession(session);
  }

  private markEnded(sessionId: string): void {
    this.ended.delete(sessionId);
    this.ended.set(sessionId, this.now());
    while (this.ended.size > MAX_ENDED) {
      const oldest = this.ended.keys().next().value;
      if (oldest === undefined) break;
      this.ended.delete(oldest);
    }
  }

  private endedRecently(d: DiscoveredSession): boolean {
    const at = this.ended.get(d.sessionId);
    if (at === undefined) return false;
    if (d.live === true || this.now() - at >= (this.options.idleMs ?? EXTERNAL_IDLE_MS)) {
      this.ended.delete(d.sessionId);
      return false;
    }
    if (d.mtimeMs > at + ENDED_SLACK_MS) {
      this.ended.delete(d.sessionId);
      return false;
    }
    return true;
  }

  // Discovery was turned off (or back to "ask"): the characters that only came from transcripts
  // leave
  dropDiscovered(): void {
    for (const session of [...this.sessions.values()]) {
      if (session.source === 'transcript') this.removeSession(session);
    }
  }

  private async showActivity(session: Session, d: DiscoveredSession): Promise<void> {
    const activity = d.activity;
    const tool = activity.state === 'idle' ? undefined : activity.tool;
    const first = session.shown.state === null;
    if (activity.state === 'idle') {
      this.closeShownTool(session);
      // The lead's turn is over, but background subagents (and commands) may still be running: they
      // stay shown
      const running = await this.wantedSubagents(session, d);
      if (this.staleAfterAwait(session)) return;
      if (first || session.shown.state !== 'idle') {
        // Crew only just looked at an idle session
        session.replayArmed = first && session.turnId === null;
        try {
          if (activity.lastText !== undefined && !this.alreadyPosted(session, activity.lastText)) {
            this.ensureTurn(session);
            this.rememberPosted(session, activity.lastText);
            this.emit(session, 'message_done', { text: clip(activity.lastText, 20_000) });
          }
          if (activity.ended) this.breakTurn(session, activity.ended);
          else if (session.turnId !== null) this.endTurn(session, 'done');
        } finally {
          session.replayArmed = false;
        }
      }
      session.shown.state = 'idle';
      this.syncSubagents(session, running);
      const commands = d.background?.length ?? 0;
      // The lead ended its turn but its helpers or its own background commands are still working
      if (commands > 0 && session.turnId === null) this.beginTurn(session, DISCOVERED_PROMPT);
      if (session.subagents.length === 0 && commands === 0 && session.turnId !== null) {
        this.endTurn(session, 'done');
      }
      this.syncWaiting(session, session.subagents.length, commands);
      this.syncBackground(session, d);
      return;
    }
    if (session.turnId === null) this.beginTurn(session, DISCOVERED_PROMPT);
    if (tool && tool.id !== session.shown.toolId) {
      this.closeShownTool(session);
      const input: Record<string, unknown> = tool.input;
      const kind = toolKind(tool.name);
      const target = toolTarget(tool.name, input, session.cwd);
      session.shown.toolId = tool.id;
      this.emit(session, 'tool_start', {
        toolUseId: tool.id,
        tool: tool.name,
        kind,
        ...(target !== undefined ? { target } : {}),
      });
    } else if (!tool) {
      this.closeShownTool(session);
    }
    const wanted = await this.wantedSubagents(session, d);
    if (this.staleAfterAwait(session)) return;
    this.syncSubagents(session, wanted);
    session.shownWaiting = '';
    this.syncBackground(session, d);
    if (activity.state === 'waiting' && session.shown.state !== 'waiting') {
      this.emit(session, 'note', { text: WAITING_NOTE });
    }
    session.shown.state = activity.state;
  }

  private async showHookHelpers(session: Session, d: DiscoveredSession): Promise<void> {
    const found = (await this.wantedSubagents(session, d)).filter(
      (w) => !session.hookEnded.has(w.id),
    );
    if (this.disposed || this.sessions.get(session.sessionId) !== session) return;
    if (session.source !== 'hook') return;
    const listed = new Set(d.subagents.map((x) => x.id));
    for (const id of [...session.hookEnded]) if (!listed.has(id)) session.hookEnded.delete(id);
    // Esc, or a request that failed for good
    const ended = d.activity.state === 'idle' ? d.activity.ended : undefined;
    if (ended && session.turnId !== null && !session.helperTurn && ended.at > session.turnStartedAt)
      this.breakTurn(session, ended);
    const commands = d.background?.length ?? 0;
    session.commandsRunning = commands;
    if (session.turnId === null && (found.length > 0 || commands > 0)) {
      this.beginTurn(session, HELPERS_PROMPT);
      session.helperTurn = true;
    }
    // The same helper under the id hooks use; a hook helper learns its CLI agent id from the
    // transcript.
    const agentIds = new Map(d.subagents.map((x) => [x.id, x.agentId] as const));
    const wanted = found.map((w) => {
      const agentId = agentIds.get(w.id);
      const match =
        session.subagents.find((s) => s.toolUseId === w.id) ??
        (agentId !== undefined
          ? session.subagents.find((s) => s.cliAgentId === agentId)
          : undefined);
      if (!match) return w;
      if (agentId !== undefined) match.cliAgentId = agentId; // the file name is the truth
      return match.toolUseId === w.id ? w : { ...w, id: match.toolUseId };
    });
    for (const w of wanted) session.transcriptSeen.add(w.id);
    session.transcriptHelpers = found.map((w, i) => ({
      id: wanted[i]!.id,
      agentId: agentIds.get(w.id),
      description: w.description,
      who: w.who,
    }));
    const keep = new Set(
      session.subagents.map((s) => s.toolUseId).filter((id) => !session.transcriptSeen.has(id)),
    );
    if (session.turnId !== null) this.syncSubagents(session, wanted, keep);
    for (const id of [...session.transcriptSeen]) {
      if (!session.subagents.some((s) => s.toolUseId === id)) session.transcriptSeen.delete(id);
    }
    if (session.helperTurn && session.turnId !== null) {
      if (session.subagents.length === 0 && commands === 0) this.endTurn(session, 'done');
      else this.syncWaiting(session, session.subagents.length, commands);
    }
    this.syncBackground(session, d);
  }

  // End a turn that did not finish: stopped by the user, or by an error (said, as what it was) or a
  // plan limit.
  private breakTurn(session: Session, ended: TurnBroken): void {
    const { limit, message } = ended;
    // a limit that has reset since, or a stop with no turn open: nothing to say any more
    const old = limit?.resetsAt !== undefined && limit.resetsAt <= this.now();
    if (session.turnId === null && (ended.reason === 'stopped' || old)) return;
    if (ended.reason === 'error' && !old) {
      if (limit) this.emit(session, 'usage_limit', limit);
      else
        this.emit(session, 'error', { message: message ?? 'Claude Code stopped with an error.' });
    }
    this.endTurn(session, old ? 'stopped' : ended.reason);
    session.broken = true;
  }

  private closeShownTool(session: Session): void {
    const id = session.shown.toolId;
    if (id === null) return;
    session.shown.toolId = null;
    this.emit(session, 'tool_result', { toolUseId: id, ok: true });
  }

  private staleAfterAwait(session: Session): boolean {
    return (
      this.disposed ||
      this.sessions.get(session.sessionId) !== session ||
      session.source !== 'transcript'
    );
  }

  private async wantedSubagents(session: Session, d: DiscoveredSession): Promise<WantedHelper[]> {
    const wanted: WantedHelper[] = [];
    // A nested helper names its parent by agent id (the meta file's name); the list is keyed by
    // tool call id
    const byAgentId = new Map(
      d.subagents.flatMap((x) => (x.agentId ? [[x.agentId, x.id] as const] : [])),
    );
    for (const sub of d.subagents) {
      const parent = sub.parentAgentId !== undefined ? byAgentId.get(sub.parentAgentId) : undefined;
      const who: SubagentWho = {
        ...(sub.agentType !== undefined ? { agentType: sub.agentType } : {}),
        ...(sub.name !== undefined ? { name: sub.name } : {}),
        ...(sub.model !== undefined ? { model: sub.model } : {}),
        ...(sub.startedAt !== undefined ? { startedAt: sub.startedAt } : {}),
        ...(sub.background ? { background: true } : {}),
        ...(parent !== undefined ? { parentId: parent } : {}),
      };
      if (sub.agentType !== undefined && this.options.lookupAgent) {
        const definition = await this.options
          .lookupAgent(session.cwd, sub.agentType)
          .catch(() => null);
        if (definition) who.definition = definition;
      }
      wanted.push({
        id: sub.id,
        description: sub.description ?? sub.name ?? sub.agentType ?? 'Subagent',
        who,
        ...(sub.activity !== undefined ? { activity: sub.activity } : {}),
      });
    }
    return wanted;
  }

  private syncWaiting(session: Session, helpers: number, commands: number): void {
    const parts: string[] = [];
    if (helpers > 0) parts.push(helpers === 1 ? 'a helper' : `${helpers} helpers`);
    if (commands > 0)
      parts.push(commands === 1 ? 'a background command' : `${commands} background commands`);
    const text = parts.length > 0 ? `Waiting on ${parts.join(' and ')}` : '';
    if (text === session.shownWaiting) return;
    session.shownWaiting = text;
    if (text !== '' && session.turnId !== null) this.emit(session, 'note', { text });
  }

  private syncBackground(session: Session, d: DiscoveredSession): void {
    const tasks = (d.background ?? []).map((t) => ({
      id: t.id,
      description: t.description,
      startedAt: t.startedAt,
    }));
    const key = JSON.stringify(tasks);
    if (key === session.shownBackground) return;
    session.shownBackground = key;
    this.options.host.updateExternal?.(session.agentId, { external: { background: tasks } });
  }

  private syncSubagents(
    session: Session,
    wanted: readonly WantedHelper[],
    keep?: ReadonlySet<string>,
  ): void {
    if (session.turnId === null && wanted.length > 0) this.beginTurn(session, DISCOVERED_PROMPT);
    const now = this.now();
    for (const w of wanted) session.helperMissing.delete(w.id);
    for (const open of [...session.subagents]) {
      if (wanted.some((w) => w.id === open.toolUseId)) continue;
      if (keep?.has(open.toolUseId)) continue;
      // Not in this read: it may only be a read that raced a write.
      const since = session.helperMissing.get(open.toolUseId);
      if (since === undefined) {
        session.helperMissing.set(open.toolUseId, now);
        continue;
      }
      if (now - since < HELPER_GONE_GRACE_MS) continue;
      session.helperMissing.delete(open.toolUseId);
      session.shownSubagents.delete(open.toolUseId);
      session.shownHelperActivity.delete(open.toolUseId);
      this.endSubagent(session, open.toolUseId, true);
    }
    for (const w of wanted) {
      const key = JSON.stringify(w.who);
      if (session.shownSubagents.get(w.id) !== key) {
        session.shownSubagents.set(w.id, key);
        if (!session.subagents.some((s) => s.toolUseId === w.id)) {
          session.subagents.push({ toolUseId: w.id, cliAgentId: null });
          session.shownHelperActivity.delete(w.id);
        }
        // Said again for one that is open already: the reducer merges in a definition found later.
        this.emit(session, 'subagent_start', {
          subagentId: w.id,
          description: clip(w.description, 200),
          who: w.who,
        });
      }
      this.showHelperActivity(session, w.id, w.activity);
    }
  }

  private showHelperActivity(
    session: Session,
    helperId: string,
    activity: Activity | undefined,
  ): void {
    if (activity === undefined) return;
    const tool = activity.state === 'idle' ? undefined : activity.tool;
    const shown = tool ? `tool:${tool.id}` : activity.state === 'idle' ? 'idle' : 'thinking';
    if (session.shownHelperActivity.get(helperId) === shown) return;
    session.shownHelperActivity.set(helperId, shown);
    if (tool) {
      const input: Record<string, unknown> = tool.input;
      const target = toolTarget(tool.name, input, session.cwd);
      this.emit(
        session,
        'tool_start',
        {
          toolUseId: tool.id,
          tool: tool.name,
          kind: toolKind(tool.name),
          ...(target !== undefined ? { target } : {}),
        },
        helperId,
      );
    } else if (activity.state !== 'idle') {
      this.emit(session, 'thinking', {}, helperId);
    }
  }

  private removeSession(session: Session): void {
    if (session.routed) {
      // The agent is Crew's own and stays: close the turn and the cards the hooks opened, then let
      // go of it
      this.endTurn(session, 'done');
      this.sessions.delete(session.sessionId);
      this.options.host.detachRouted?.(session.agentId);
      return;
    }
    this.sessions.delete(session.sessionId);
    this.options.transcripts?.stop(session.sessionId);
    for (const requestId of [...session.pending.keys()]) this.closeRequest(session, requestId);
    this.options.host.removeExternal(session.agentId);
  }

  private emit<T extends RawAgentEvent['type']>(
    session: Session,
    type: T,
    payload: Extract<RawAgentEvent, { type: T }>['payload'],
    parentId?: string,
  ): void {
    const turnId = session.turnId ?? this.ensureTurn(session);
    this.options.host.publishExternal({
      type,
      agentId: session.agentId,
      turnId,
      payload,
      ...(parentId !== undefined ? { parentId } : {}),
      ...(session.replay ? { replay: true } : {}),
    } as RawAgentEvent);
  }

  /** The open turn's id; if none is open (Crew joined mid-turn), start an implicit one */
  private ensureTurn(session: Session): string {
    if (session.turnId !== null) return session.turnId;
    return this.beginTurn(session, IMPLICIT_PROMPT);
  }

  private beginTurn(session: Session, prompt: string): string {
    const continuation = prompt === HELPERS_PROMPT || prompt === DISCOVERED_PROMPT;
    session.replay = session.replayArmed;
    // a replay shows the reply only: no prompt to show, and no "found running" line to use up
    if (session.replay) prompt = '';
    else if (prompt === DISCOVERED_PROMPT || prompt === IMPLICIT_PROMPT) {
      if (this.foundNoted.has(session.sessionId)) prompt = '';
      else {
        if (this.foundNoted.size >= MAX_NOTED)
          this.foundNoted.delete(this.foundNoted.values().next().value!);
        this.foundNoted.add(session.sessionId);
      }
    }
    const turnId = terminalTurnId(session.agentId, session.stamp, ++session.turnSeq);
    session.turnId = turnId;
    session.turnStartedAt = this.now();
    session.broken = false;
    session.openTools.clear();
    const carried = [...session.subagents, ...session.carried].filter(
      (x, i, all) =>
        session.backgroundHelpers.has(x.toolUseId) &&
        all.findIndex((y) => y.toolUseId === x.toolUseId) === i,
    );
    session.carried = [];
    session.subagents = [];
    session.shownSubagents.clear();
    session.shownHelperActivity.clear();
    session.helperMissing.clear();
    if (!continuation) session.postedTexts = [];
    session.helperTurn = false;
    this.options.host.publishExternal({
      type: 'turn_start',
      agentId: session.agentId,
      turnId,
      payload: { userMessage: prompt },
      ...(session.replay ? { replay: true } : {}),
    });
    // Background helpers outlive the turn that started them: a new turn starts with them still
    // shown.
    for (const helper of carried) {
      const info = session.backgroundHelpers.get(helper.toolUseId);
      if (!info) continue;
      session.subagents.push(helper);
      this.emit(session, 'subagent_start', {
        subagentId: helper.toolUseId,
        description: clip(info.description || 'Subagent', 200),
        ...(info.who ? { who: info.who } : {}),
      });
    }
    return turnId;
  }

  private onPrompt(session: Session, prompt: string): void {
    if (session.turnId !== null) this.endTurn(session, 'stopped');
    this.beginTurn(session, prompt || '(empty prompt)');
  }

  private endTurn(session: Session, reason: 'done' | 'stopped' | 'error'): void {
    if (session.turnId === null) return;
    const turnId = session.turnId;
    for (const requestId of [...session.pending.keys()]) this.closeRequest(session, requestId);
    this.options.host.publishExternal({
      type: 'turn_end',
      agentId: session.agentId,
      turnId,
      payload: { reason },
      ...(session.replay ? { replay: true } : {}),
    });
    session.turnId = null;
    session.replay = false;
    session.openTools.clear();
    // (background helpers stay in backgroundHelpers; a new turn shows them again)
    session.carried = session.subagents.filter((x) => session.backgroundHelpers.has(x.toolUseId));
    session.subagents = [];
    session.shownSubagents.clear();
    session.shownHelperActivity.clear();
    session.helperMissing.clear();
    session.shownWaiting = '';
    session.helperTurn = false;
  }

  private stop(session: Session, payload: Record<string, unknown>): void {
    const text = asString(payload.last_assistant_message);
    if (session.turnId === null && (text === undefined || session.broken)) return;
    // The transcript may have posted this reply already (or will in a moment): post it once.
    if (text !== undefined && !this.alreadyPosted(session, text)) {
      this.rememberPosted(session, text);
      this.emit(session, 'message_done', { text: clip(text, 20_000) });
    }
    this.endTurn(session, 'done');
    // Background helpers started in this turn are still running: show them in a turn of their own
    // until they stop.
    if (session.backgroundHelpers.size > 0) {
      this.beginTurn(session, HELPERS_PROMPT);
      session.helperTurn = session.subagents.length > 0;
      if (!session.helperTurn) this.endTurn(session, 'done');
    }
    // Helpers or commands the transcript says still run (started before Crew opened, or not seen by
    // hooks)
    const read = session.lastRead;
    if (
      session.turnId === null &&
      read &&
      (read.subagents.length > 0 || (read.background?.length ?? 0) > 0)
    ) {
      void this.showHookHelpers(session, read).catch(() => undefined);
    }
  }

  private followTranscript(session: Session, payload: Record<string, unknown>): void {
    const source = this.options.transcripts;
    const path = asString(payload.transcript_path);
    if (path !== undefined && session.source === 'hook') this.describeSession(session, path);
    if (!source || path === undefined || session.transcriptRefused === path) return;
    this.watchPath(session, path);
  }

  private followAgain(session: Session, d: DiscoveredSession): void {
    const source = this.options.transcripts;
    const written = d.mtimeMs > session.fileMtime;
    session.fileMtime = Math.max(session.fileMtime, d.mtimeMs);
    if (!source?.isWatching || source.isWatching(session.sessionId)) return;
    if (!written || session.transcriptRefused === d.transcriptPath) return;
    this.watchPath(session, d.transcriptPath);
  }

  private watchPath(session: Session, path: string): void {
    const source = this.options.transcripts;
    if (!source) return;
    source
      .watch(session.sessionId, path, (events) => this.onTranscript(session, events))
      .then((result) => {
        // "missing" can be temporary (the file is created with the first message); the rest is
        // final.
        if (!result.ok && result.reason !== 'missing') session.transcriptRefused = path;
      })
      .catch(() => undefined);
  }

  private describeSession(session: Session, path: string): void {
    const describe = this.options.describe;
    if (!describe || this.now() - session.describedAt < DESCRIBE_EVERY_MS) return;
    session.describedAt = this.now();
    describe(session.sessionId, path)
      .then((found) => {
        if (found && this.sessions.get(session.sessionId) === session) this.learn(session, found);
      })
      .catch(() => undefined);
  }

  // Take in what a transcript says about the session (title, first prompt, team) and update name
  // and team
  private learn(
    session: Session,
    found: {
      meta: Pick<TranscriptMeta, 'customTitle' | 'aiTitle' | 'firstPrompt'> &
        Partial<Pick<TranscriptMeta, 'entrypoint'>>;
      team: TeamMember[];
    },
  ): void {
    const entrypoint = found.meta.entrypoint ?? null;
    if (entrypoint !== null && entrypoint !== session.entrypoint) {
      session.entrypoint = entrypoint;
      this.options.host.updateExternal?.(session.agentId, { external: { entrypoint } });
    }
    session.meta = {
      customTitle: found.meta.customTitle,
      aiTitle: found.meta.aiTitle,
      firstPrompt: found.meta.firstPrompt,
    };
    this.refreshName(session);
    if (JSON.stringify(found.team) !== JSON.stringify(session.team)) {
      session.team = found.team;
      this.options.host.updateExternal?.(session.agentId, { external: { team: found.team } });
    }
  }

  private onTranscript(session: Session, events: TranscriptEvent[]): void {
    if (this.disposed || this.sessions.get(session.sessionId) !== session) return;
    for (let i = 0; i < events.length; i++) {
      const event = events[i] as TranscriptEvent;
      if (event.type === 'message_delta') {
        const next = events[i + 1];
        this.transcriptMessage(session, event.payload.text);
        // The delta and its done are one message.
        if (next?.type === 'message_done' && next.payload.text === event.payload.text) i++;
      } else if (event.type === 'message_done') {
        this.transcriptMessage(session, event.payload.text);
      } else if (event.type === 'usage_limit') {
        // Its own turn id: a Stop hook that may follow must not read it as "the turn went on"
        this.publishMonitor(session, event, `${session.agentId}:limit`);
      } else {
        this.publishMonitor(session, event);
      }
    }
  }

  // An assistant reply from the transcript: posted unless the Stop hook (or an earlier read) did.
  private transcriptMessage(session: Session, text: string): void {
    if (this.alreadyPosted(session, text)) return;
    this.rememberPosted(session, text);
    const quiet =
      session.turnId !== null && session.openTools.size === 0 && session.pending.size === 0;
    if (quiet) this.publishMonitor(session, { type: 'message_delta', payload: { text } });
    this.publishMonitor(session, { type: 'message_done', payload: { text } });
  }

  private alreadyPosted(session: Session, text: string): boolean {
    const key = normalizeText(text);
    if (key === '') return true;
    const posted = session.postedTexts;
    if (posted.includes(key)) return true;
    // The Stop hook may carry several of this turn's text blocks joined together.
    for (let from = Math.max(0, posted.length - 4); from < posted.length - 1; from++) {
      if (posted.slice(from).join(' ') === key) return true;
    }
    return false;
  }

  private rememberPosted(session: Session, text: string): void {
    session.postedTexts.push(normalizeText(text));
    if (session.postedTexts.length > MAX_POSTED_TEXTS) session.postedTexts.shift();
  }

  /** Publish a transcript event. Never starts a turn: it rides on the current (or last) one. */
  private publishMonitor(session: Session, event: TranscriptEvent, turnId?: string): void {
    this.options.host.publishExternal({
      type: event.type,
      agentId: session.agentId,
      turnId:
        turnId ?? session.turnId ?? terminalTurnId(session.agentId, session.stamp, session.turnSeq),
      payload: event.payload,
      ...(session.replay ? { replay: true } : {}),
    } as RawAgentEvent);
  }

  private parentFor(session: Session, payload: Record<string, unknown>): string | undefined {
    const cliAgentId = asString(payload.agent_id);
    if (cliAgentId === undefined) return undefined;
    const known = session.subagents.find((s) => s.cliAgentId === cliAgentId);
    if (known) return known.toolUseId;
    const seen = session.transcriptHelpers.find((h) => h.agentId === cliAgentId);
    if (!seen) {
      const unassigned = session.subagents.find((s) => s.cliAgentId === null);
      if (unassigned) {
        unassigned.cliAgentId = cliAgentId;
        return unassigned.toolUseId;
      }
    }
    const toolUseId = seen?.id ?? `agent-${cliAgentId}`;
    if (session.turnId === null) {
      this.beginTurn(session, HELPERS_PROMPT);
      session.helperTurn = true;
    }
    const open = session.subagents.find((s) => s.toolUseId === toolUseId);
    if (open) {
      open.cliAgentId = cliAgentId;
      return toolUseId;
    }
    session.subagents.push({ toolUseId, cliAgentId });
    this.emit(session, 'subagent_start', {
      subagentId: toolUseId,
      description: clip(seen?.description ?? 'Helper', 200),
      ...(seen ? { who: seen.who } : {}),
    });
    return toolUseId;
  }

  private preToolUse(session: Session, payload: Record<string, unknown>): ExternalReply {
    const tool = asString(payload.tool_name);
    if (!tool) return NONE;
    const input = asRecord(payload.tool_input);
    const toolUseId = asString(payload.tool_use_id) ?? `${session.agentId}:u${++session.reqSeq}`;
    const parentId = this.parentFor(session, payload);
    const kind = toolKind(tool);
    const target = toolTarget(tool, input, session.cwd);

    // Crew never decides anything for a session it does not own: no guard verdict, no ask, no deny
    const subagent = kind === 'subagent';
    this.ensureTurn(session);
    session.openTools.set(toolUseId, {
      tool,
      signature: signatureOf(tool, input),
      kind,
      target,
      parentId,
      subagent,
      backgroundHelper: subagent && input.run_in_background === true,
    });
    this.emit(
      session,
      'tool_start',
      { toolUseId, tool, kind, ...(target !== undefined ? { target } : {}) },
      parentId,
    );
    if (target !== undefined) {
      if (FILE_READ_TOOLS.has(tool)) this.emit(session, 'file_read', { path: target }, parentId);
      if (FILE_WRITE_TOOLS.has(tool)) this.emit(session, 'file_write', { path: target }, parentId);
    }
    if (subagent) {
      const description = asString(input.description) ?? firstLine(asString(input.prompt) ?? '');
      session.subagents.push({ toolUseId, cliAgentId: null });
      const base = whoOf(asString(input.subagent_type), asString(input.name));
      const who: SubagentWho | undefined =
        input.run_in_background === true ? { ...(base ?? {}), background: true } : base;
      this.emit(session, 'subagent_start', {
        subagentId: toolUseId,
        description: clip(description || 'Subagent', 200),
        ...(who ? { who } : {}),
      });
      if (input.run_in_background === true) {
        session.backgroundHelpers.set(toolUseId, {
          description: description || 'Subagent',
          who,
        });
      }
      this.defineSubagent(session, toolUseId, description, who);
    }
    return NONE;
  }

  private defineSubagent(
    session: Session,
    subagentId: string,
    description: string,
    who: SubagentWho | undefined,
  ): void {
    const lookup = this.options.lookupAgent;
    if (!lookup || !who?.agentType) return;
    lookup(session.cwd, who.agentType)
      .then((definition) => {
        if (!definition || this.sessions.get(session.sessionId) !== session) return;
        if (!session.subagents.some((s) => s.toolUseId === subagentId)) return;
        this.emit(session, 'subagent_start', {
          subagentId,
          description: clip(description || 'Subagent', 200),
          who: { ...who, definition },
        });
      })
      .catch(() => undefined);
  }

  private postToolUse(session: Session, payload: Record<string, unknown>, ok: boolean): void {
    const toolUseId = asString(payload.tool_use_id);
    if (!toolUseId) return;
    const open = session.openTools.get(toolUseId);
    session.openTools.delete(toolUseId);
    const parentId = open?.parentId ?? this.parentFor(session, payload);
    const error = ok ? undefined : asString(payload.error);
    this.emit(
      session,
      'tool_result',
      { toolUseId, ok, ...(error !== undefined ? { error: clip(error, 400) } : {}) },
      parentId,
    );
    // A foreground Agent / Task call ends when its tool call does
    if (
      open?.subagent &&
      !(open.backgroundHelper && ok) &&
      session.subagents.some((s) => s.toolUseId === toolUseId)
    ) {
      this.endSubagent(session, toolUseId, ok);
    }
  }

  private endSubagent(session: Session, toolUseId: string, ok: boolean): void {
    session.subagents = session.subagents.filter((s) => s.toolUseId !== toolUseId);
    session.backgroundHelpers.delete(toolUseId);
    this.emit(session, 'subagent_end', { subagentId: toolUseId, ok });
    // the turn was kept open only for background helpers: it ends with the last one
    if (session.helperTurn && session.subagents.length === 0 && session.commandsRunning === 0) {
      this.endTurn(session, 'done');
    }
  }

  private subagentStop(session: Session, payload: Record<string, unknown>): void {
    const cliAgentId = asString(payload.agent_id);
    const seenId =
      cliAgentId !== undefined
        ? session.transcriptHelpers.find((h) => h.agentId === cliAgentId)?.id
        : undefined;
    const match =
      session.subagents.find((s) => cliAgentId !== undefined && s.cliAgentId === cliAgentId) ??
      session.subagents.find((s) => seenId !== undefined && s.toolUseId === seenId) ??
      session.subagents.find((s) => s.cliAgentId === null) ??
      session.subagents[0];
    if (match) {
      session.hookEnded.add(match.toolUseId);
      this.endSubagent(session, match.toolUseId, true);
    }
  }

  private notification(session: Session, payload: Record<string, unknown>): void {
    const message = asString(payload.message);
    if (!message) return;
    // The card already says "waiting for you"; do not repeat the permission notification
    if (payload.notification_type === 'permission_prompt' && session.pending.size > 0) return;
    const type = asString(payload.notification_type) ?? 'notification';
    // Claude Code sends idle_prompt about a minute after a turn ended
    if (type === 'idle_prompt') {
      this.notice(session, { text: clip(firstLine(message), 200) });
      return;
    }
    this.notice(session, {
      text: clip(firstLine(message), 200),
      // the kind of Notification (permission_prompt, elicitation_dialog...)
      notificationType: type,
    });
  }

  private notice(
    session: Session,
    payload: Extract<RawAgentEvent, { type: 'note' }>['payload'],
  ): void {
    if (session.turnId !== null) {
      this.emit(session, 'note', payload);
      return;
    }
    this.options.host.publishExternal({
      type: 'note',
      agentId: session.agentId,
      turnId: `${session.agentId}:notice`,
      payload,
    });
  }

  private permissionRequest(
    session: Session,
    payload: Record<string, unknown>,
    signal: AbortSignal,
  ): Promise<ExternalReply> {
    const tool = asString(payload.tool_name);
    if (!tool) return Promise.resolve(NONE);
    const input = asRecord(payload.tool_input);
    const parentId = this.parentFor(session, payload);
    const verdict = classify(tool, input, session.cwd || '/');
    const kind = verdict.kind;
    const target = verdict.target || toolTarget(tool, input, session.cwd) || '';
    const detail = approvalDetail(tool, input);
    if (signal.aborted || staysOutOfIt(asString(payload.permission_mode), tool)) {
      return Promise.resolve(NONE); // the hook is already gone, or Crew does not step in at all
    }

    // Crew's guard rules only LABEL the card (a danger line)
    const guard = guardCheck({
      source: 'external',
      event: 'PermissionRequest',
      agentId: session.agentId,
      tool,
      toolInput: input,
      kind,
      target,
      workspace: session.cwd,
    });
    const signature = signatureOf(tool, input);

    // The same request can reach Crew twice (two hook entries for one event): one card, both
    // answered by one click.
    for (const existing of session.pending.values()) {
      if (existing.signature !== signature) continue;
      return new Promise<ExternalReply>((resolve) => {
        existing.resolvers.push(resolve);
        this.attachAbort(session, existing, signal, resolve);
      });
    }

    // Match the tool call this request belongs to (PermissionRequest carries no tool_use_id).
    const claimed = new Set([...session.pending.values()].map((p) => p.toolUseId));
    let toolUseId: string | undefined;
    for (const [id, open] of session.openTools) {
      if (open.signature === signature && !claimed.has(id)) toolUseId = id;
    }
    toolUseId ??= `${session.agentId}:p${++session.reqSeq}`;

    this.ensureTurn(session);
    const requestId = `${session.agentId}:${session.turnId}:req-${++session.reqSeq}`;
    const timeoutMs = Math.max(1000, this.options.getPermissionTimeoutMs());
    const matchedToolUseId = toolUseId;

    return new Promise<ExternalReply>((resolve) => {
      const timer = this.options.scheduler.setTimeout(() => {
        // No answer in time: let the terminal's own prompt take over. Crew never answers for you.
        if (!session.pending.has(requestId)) return;
        this.closeRequest(session, requestId);
        this.emit(session, 'note', {
          text: 'Waiting for you in the terminal',
          notificationType: 'permission_prompt',
        });
      }, timeoutMs);
      const pending: PendingPermission = {
        requestId,
        toolUseId: matchedToolUseId,
        tool,
        signature,
        parentId,
        timer,
        resolvers: [resolve],
      };
      session.pending.set(requestId, pending);
      this.attachAbort(session, pending, signal, resolve);

      this.emit(
        session,
        'tool_request',
        {
          requestId,
          toolUseId: matchedToolUseId,
          tool,
          kind,
          target,
          workspace: session.cwd,
          alwaysAllowKey: null,
          ...(guard.action !== 'none'
            ? { dangerReason: guard.reason }
            : verdict.reason !== undefined
              ? { dangerReason: verdict.reason }
              : {}),
          ...(detail !== undefined ? { detail } : {}),
        },
        parentId,
      );
    });
  }

  private attachAbort(
    session: Session,
    pending: PendingPermission,
    signal: AbortSignal,
    resolve: (reply: ExternalReply) => void,
  ): void {
    const onAbort = () => {
      const index = pending.resolvers.indexOf(resolve);
      if (index >= 0) pending.resolvers.splice(index, 1);
      resolve(NONE);
      if (pending.resolvers.length === 0 && session.pending.get(pending.requestId) === pending) {
        this.closeRequest(session, pending.requestId);
      }
    };
    if (signal.aborted) onAbort();
    else signal.addEventListener('abort', onAbort, { once: true });
  }

  private closeRequest(session: Session, requestId: string): void {
    const p = session.pending.get(requestId);
    if (!p) return;
    session.pending.delete(requestId);
    this.options.scheduler.clearTimeout(p.timer);
    if (this.sessions.get(session.sessionId) === session) {
      this.emit(session, 'approval_resolved', { requestId, decision: 'allow_once' }, p.parentId);
    }
    for (const resolve of p.resolvers.splice(0)) resolve(NONE);
  }

  private approve(session: Session, requestId: string, decision: ApprovalDecision): boolean {
    const p = session.pending.get(requestId);
    if (!p) {
      if (this.sessions.get(session.sessionId) === session) {
        this.emit(session, 'approval_resolved', { requestId, decision: 'allow_once' });
        this.emit(session, 'note', { text: EXPIRED_NOTE, notificationType: 'permission_prompt' });
      }
      return false;
    }
    this.options.scheduler.clearTimeout(p.timer);
    session.pending.delete(requestId);
    // "Always allow" does not exist for terminal sessions; it counts as allow once
    const allowed = decision !== 'deny';
    this.emit(
      session,
      'approval_resolved',
      { requestId, decision: allowed ? 'allow_once' : 'deny' },
      p.parentId,
    );
    const answer: ExternalReply = allowed
      ? { action: 'allow', owner: true }
      : { action: 'deny', reason: 'The owner denied this in Crew.', owner: true };
    if (allowed) {
      const open = session.openTools.get(p.toolUseId);
      if (open) {
        this.emit(
          session,
          'tool_start',
          {
            toolUseId: p.toolUseId,
            tool: open.tool,
            kind: open.kind,
            ...(open.target !== undefined ? { target: open.target } : {}),
          },
          open.parentId,
        );
      }
    } else {
      session.openTools.delete(p.toolUseId);
    }
    for (const resolve of p.resolvers.splice(0)) resolve(answer);
    return true;
  }
}
