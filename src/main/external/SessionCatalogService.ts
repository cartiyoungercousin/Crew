import { AGENT_COLORS, type AgentState, type ChatMessage } from '@shared/agent';
import { inheritedProfileNote } from '@shared/claudeModes';
import { ENGINE_INFO, isEngine, profileText } from '@shared/engines';
import type { CreateAgentResult } from '@shared/ipc';
import { isAbsolute } from 'node:path';
import type { DiscoveryMode } from '@shared/external';
import {
  STILL_OPEN_CLOSE_FIRST,
  STILL_OPEN_MS,
  STILL_OPEN_WARNING,
  engineName,
  isClaudeScratchFolder,
  looksStillOpen,
  type CatalogSession,
  type ContinueSessionResult,
  type ContinueStatus,
  type FolderSessions,
  type FoundResult,
  type SessionPreview,
  type SessionRef,
} from '@shared/sessionCatalog';
import { comparablePath } from '@shared/paths';
import type { SessionHolder } from '@shared/sessionHandoff';
import { continuedName } from './sessionName';
import { NO_INHERITED, readInheritedSettings, type InheritedSettings } from './sessionMode';
import {
  describeCatalogStats,
  emptyCatalogStats,
  findCatalogSession,
  readSessionPreview,
  scanFolderSessions,
  scanFoundProjects,
  type CatalogEntry,
  type CatalogRoots,
} from './sessionCatalog';

export interface ResumeHost {
  findAgentBySession(sessionId: string): AgentState | null;
  createResumedAgent(
    raw: unknown,
    resume: { sessionId: string; history: ChatMessage[]; fork?: boolean },
  ): CreateAgentResult;
  list(): AgentState[];
}

export interface SessionCatalogOptions {
  roots: CatalogRoots;
  getMode: () => DiscoveryMode;
  hooksInstalled: () => boolean;
  getRoomFolders: () => string[];
  isOwnSession: (sessionId: string) => boolean;
  exclude: (folder: string) => boolean;
  isLiveInCrew?: (sessionId: string) => boolean;
  holderOf?: (sessionId: string) => SessionHolder;
  onContinued?: (sessionId: string) => void;
  now?: () => number;
  log?: (line: string) => void;
}

const MAX_FOLDER_LENGTH = 1000;

// What the window gets for a session: everything except where its file is.
function publicSession(entry: CatalogEntry): CatalogSession {
  return {
    engine: entry.engine,
    sessionId: entry.sessionId,
    folder: entry.folder,
    title: entry.title,
    untitled: entry.untitled,
    mtimeMs: entry.mtimeMs,
    turns: entry.turns,
    lastPrompt: entry.lastPrompt,
    lastReply: entry.lastReply,
  };
}

export function cleanFolder(value: unknown): string | null {
  if (
    typeof value !== 'string' ||
    value === '' ||
    value.length > MAX_FOLDER_LENGTH ||
    value.includes('\0') ||
    !isAbsolute(value)
  ) {
    return null;
  }
  return value;
}

export function parseSessionRef(raw: unknown): SessionRef | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const folder = cleanFolder(r.folder);
  if (
    folder === null ||
    !isEngine(r.engine) ||
    typeof r.sessionId !== 'string' ||
    !/^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/.test(r.sessionId)
  ) {
    return null;
  }
  return { engine: r.engine, sessionId: r.sessionId, folder };
}

export function historyFrom(
  entry: Pick<CatalogEntry, 'engine' | 'sessionId' | 'mtimeMs' | 'title'>,
  preview: SessionPreview,
  fork = false,
  settingsNote = '',
): ChatMessage[] {
  const n = preview.messages.length;
  const note = fork
    ? `A new Crew session started from “${entry.title}” in ${engineName(entry.engine)}: a copy of its conversation. The original, still open elsewhere, is not touched and will not see what you say here.`
    : preview.messages.length === 0
      ? `Continuing “${entry.title}” from ${engineName(entry.engine)}. Crew could not read its earlier messages; the session still remembers them.`
      : `Continuing “${entry.title}” from ${engineName(entry.engine)}. ${preview.earlier ? 'The last messages are shown here; the session remembers all of it.' : 'Its earlier messages are shown here, read from the session file on this computer.'}`;
  const start = entry.mtimeMs - (n + 1) * 1000;
  const ids = `resume-${entry.sessionId.replace(/[^A-Za-z0-9]/g, '').slice(0, 12)}`;
  return [
    {
      id: `${ids}-note`,
      role: 'system',
      text: settingsNote === '' ? note : `${note} ${settingsNote}`,
      ts: start,
    },
    ...preview.messages.map((m, i): ChatMessage => ({
      id: `${ids}-${i}`,
      role: m.role,
      text: m.text,
      ts: start + (i + 1) * 1000,
    })),
  ];
}

export class SessionCatalogService {
  private readonly now: () => number;
  private lastFoundLine = '';
  private readonly continuing = new Map<
    string,
    Promise<ContinueSessionResult & { agent?: AgentState }>
  >();

  constructor(private readonly options: SessionCatalogOptions) {
    this.now = options.now ?? Date.now;
  }

  private isLive(sessionId: string): boolean {
    return (
      (this.options.isLiveInCrew?.(sessionId) ?? false) ||
      this.options.holderOf?.(sessionId).state === 'live'
    );
  }

  private base() {
    return {
      roots: this.options.roots,
      now: this.now(),
      isOwnSession: this.options.isOwnSession,
      knownFolders: this.options.getRoomFolders(),
    };
  }

  async found(): Promise<FoundResult> {
    const mode = this.options.getMode();
    const now = this.now();
    const hooksInstalled = this.options.hooksInstalled();
    if (mode === 'off') return { mode, hooksInstalled, projects: [], now };
    const rooms = new Set(this.options.getRoomFolders().map(comparablePath));
    const stats = emptyCatalogStats();
    const projects = await scanFoundProjects({
      ...this.base(),
      exclude: (folder) => isClaudeScratchFolder(folder) || this.options.exclude(folder),
      hasRoom: (f) => rooms.has(comparablePath(f)),
      stats,
    });
    // so an empty list can be worked out from the log alone (counts only)
    const line = `found on this computer: ${describeCatalogStats(stats)}`;
    if (line !== this.lastFoundLine) {
      this.lastFoundLine = line;
      this.options.log?.(line);
    }
    return { mode, hooksInstalled, projects, now };
  }

  async list(folder: string): Promise<FolderSessions> {
    if (this.options.getMode() === 'off') return { sessions: [], now: this.now() };
    const entries = await scanFolderSessions({ ...this.base(), folder });
    return {
      sessions: entries.map(publicSession),
      now: this.now(),
    };
  }

  async preview(ref: SessionRef): Promise<SessionPreview | null> {
    if (this.options.getMode() === 'off') return null;
    const entry = await findCatalogSession(this.base(), ref);
    return entry ? readSessionPreview(entry) : null;
  }

  async continueStatus(
    host: Pick<ResumeHost, 'findAgentBySession'>,
    raw: unknown,
  ): Promise<ContinueStatus> {
    const ref = parseSessionRef(raw);
    if (!ref || this.options.getMode() === 'off') return { found: false };
    const entry = await findCatalogSession(this.base(), ref);
    // a session known only from the Claude app's record has no conversation on this computer to
    // carry on
    if (!entry || entry.recordOnly) return { found: false };
    const existing = host.findAgentBySession(entry.sessionId);
    if (existing)
      return { found: true, open: false, canFork: false, continuedBy: existing.config.name };
    const now = this.now();
    const live = this.isLive(entry.sessionId);
    const open = looksStillOpen(entry.mtimeMs, now, live);
    return {
      found: true,
      open,
      canFork: entry.engine === 'claude-cli',
      lastActiveMs: entry.mtimeMs,
      // a session that reports through its hooks is open until it ends
      ...(open && !live ? { quietInMs: Math.max(0, STILL_OPEN_MS - (now - entry.mtimeMs)) } : {}),
    };
  }

  async continueSession(
    host: ResumeHost,
    raw: unknown,
  ): Promise<ContinueSessionResult & { agent?: AgentState }> {
    const input = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
    const ref = parseSessionRef(input.ref);
    if (!ref) return { ok: false, error: 'Bad request.' };
    if (this.options.getMode() === 'off') {
      return { ok: false, error: 'Reading session files is switched off in Settings.' };
    }
    const entry = await findCatalogSession(this.base(), ref);
    if (!entry) return { ok: false, error: 'That session is not on this computer any more.' };
    if (entry.recordOnly) {
      return {
        ok: false,
        error:
          'Crew can list this session but not continue it: the Claude app keeps its conversation, and there is no copy of it on this computer. Open it in the Claude app.',
      };
    }

    const key = `${entry.engine}:${entry.sessionId}`;
    for (let pending = this.continuing.get(key); pending; pending = this.continuing.get(key)) {
      await pending.catch(() => undefined);
    }
    const run = this.continueEntry(host, entry, input);
    this.continuing.set(key, run);
    try {
      return await run;
    } finally {
      if (this.continuing.get(key) === run) this.continuing.delete(key);
    }
  }

  private async continueEntry(
    host: ResumeHost,
    entry: CatalogEntry,
    input: Record<string, unknown>,
  ): Promise<ContinueSessionResult & { agent?: AgentState }> {
    const existing = host.findAgentBySession(entry.sessionId);
    if (existing) {
      return {
        ok: true,
        agentId: existing.config.id,
        roomId: existing.config.roomId ?? null,
        reused: true,
        agent: existing,
      };
    }
    const live = this.isLive(entry.sessionId);
    // A session that looks open somewhere else is NEVER continued in place, confirmed or not
    const open = looksStillOpen(entry.mtimeMs, this.now(), live);
    const canFork = entry.engine === 'claude-cli';
    if (open && !(canFork && input.fork === true)) {
      return {
        ok: false,
        error: canFork ? STILL_OPEN_WARNING : STILL_OPEN_CLOSE_FIRST,
        activeElsewhere: true,
        canFork,
      };
    }
    const fork = open;

    const preview = await readSessionPreview(entry);
    const agents = host.list();
    // Same session: its own title, exactly.
    const name = continuedName(
      entry.untitled ? `${engineName(entry.engine)} session` : entry.title,
      fork,
      agents.map((a) => a.config.name),
    );
    // What the session was set to (permission mode, model, effort): carried on, never made more
    // permissive.
    const inherited: InheritedSettings =
      entry.engine === 'claude-cli'
        ? await readInheritedSettings({
            sessionId: entry.sessionId,
            transcript: entry.recordOnly ? null : entry.file,
            desktopSessions: this.options.roots.desktopSessions ?? [],
          })
        : NO_INHERITED;
    const profile = inherited.profile?.profile ?? ENGINE_INFO[entry.engine].defaultProfile;
    const settingsNote = inherited.profile
      ? inheritedProfileNote(inherited.profile, profileText(entry.engine, profile).name)
      : '';
    const taken = new Set(agents.map((a) => a.config.color.toLowerCase()));
    const color = AGENT_COLORS.find((c) => !taken.has(c.toLowerCase())) ?? AGENT_COLORS[0]!;
    const result = host.createResumedAgent(
      {
        name,
        role: 'Continued session',
        color,
        voice: null,
        adapter: entry.engine,
        model: inherited.model,
        ...(inherited.effort ? { effort: inherited.effort } : {}),
        permissionProfile: profile,
        workspacePath: entry.folder,
      },
      {
        sessionId: entry.sessionId,
        history: historyFrom(entry, preview, fork, settingsNote),
        fork,
      },
    );
    if (!result.ok) return { ok: false, error: result.error };
    this.options.onContinued?.(entry.sessionId);
    return {
      ok: true,
      agentId: result.agent.config.id,
      roomId: result.agent.config.roomId ?? null,
      reused: false,
      agent: result.agent,
    };
  }
}
