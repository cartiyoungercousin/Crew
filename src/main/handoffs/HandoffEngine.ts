// HandoffEngine: work moving between agents (SPEC "Movement and handoffs").

import { basename } from 'node:path';
import { randomUUID } from 'node:crypto';
import type { AgentState } from '@shared/agent';
import type { AgentEvent } from '@shared/events';
import {
  HANDOFF_ARRIVAL_FALLBACK_MS,
  MAX_HANDOFF_FILE_BYTES,
  TERMINAL_HANDOFF_STATUSES,
  clipTitle,
  composeHandoffMessage,
  defaultHandoffTitle,
  type Handoff,
  type StartHandoffInput,
  type StartHandoffResult,
} from '@shared/handoff';
import { EXTERNAL_READ_ONLY_NOTE } from '@shared/external';
import type { SendMessageResult, SimpleResult } from '@shared/ipc';
import { log, logError } from '../log';
import type { Scheduler } from '../agents/Scheduler';
import type { UserActionTicket } from '../agents/tickets';
import { FileTracker, pathKey, resolveAgentPath } from './fileTracker';
import type { FileOps, FolderWatcher, WatchFn } from './handoffFs';

export interface HandoffAgents {
  get(agentId: string): AgentState | undefined;
  startTurn(
    agentId: string,
    text: string,
    ticket: UserActionTicket | null | undefined,
  ): SendMessageResult;
}

export interface HandoffEngineOptions {
  agents: HandoffAgents;
  scheduler: Scheduler;
  fileOps: FileOps;
  watch: WatchFn;
  // Called with every active and recent handoff whenever something changed (ipc.ts broadcasts it).
  onChanged: (handoffs: Handoff[]) => void;
  onWatchedWrite?: (agentId: string, absPath: string) => void;
  now?: () => number;
  newId?: () => string;
  platform?: NodeJS.Platform;
}

// How long to wait after a turn ends before starting the next queued handoff (the adapter finishes
// first)
export const QUEUE_START_DELAY_MS = 400;
export const WATCH_DEBOUNCE_MS = 300;
export const FILE_DELIVERY_MIN_GAP_MS = 10_000;
// Finished handoffs stay in the list this long (so a window that just opened can still see them).
export const RECENT_HANDOFF_MS = 2 * 60 * 1000;
const MAX_LISTED = 100;
const IGNORED_SEGMENTS = new Set(['.git', 'node_modules', '.claude']);
/** Folders whose files are never handed over (the user's keys and logins live in these) */
const SENSITIVE_SEGMENTS = new Set(['.claude', '.ssh', '.aws', '.gnupg', '.azure', '.kube']);

interface HandoffRecord {
  handoff: Handoff;
  ticket: UserActionTicket | null;
  content: string;
  note: string;
  /** Absolute path of an OS file to copy into the receiver's workspace on arrival */
  filePath: string | null;
  fallbackTimer: unknown;
  onArrived?: ((handoffId: string) => void) | undefined;
  // Order in which user handoffs were queued (oldest first).
  queuedSeq: number;
  finishedAt: number | null;
}

interface Watched {
  watcher: FolderWatcher;
  workspace: string;
  running: Set<string>;
}

export class HandoffEngine {
  private readonly records = new Map<string, HandoffRecord>();
  private readonly tracker: FileTracker;
  private readonly now: () => number;
  private readonly newId: () => string;
  private readonly platform: NodeJS.Platform;
  private readonly watched = new Map<string, Watched>();
  private readonly debounce = new Map<string, unknown>();
  private readonly ownCopies = new Map<string, number>();
  private readonly lastFileDelivery = new Map<string, number>();
  private readonly startTimers = new Map<string, unknown>();
  private queueSeq = 0;
  private disposed = false;

  constructor(private readonly options: HandoffEngineOptions) {
    this.now = options.now ?? Date.now;
    this.newId = options.newId ?? (() => randomUUID());
    this.platform = options.platform ?? process.platform;
    this.tracker = new FileTracker(this.now, this.platform);
  }

  list(): Handoff[] {
    return [...this.records.values()].map((r) => r.handoff);
  }

  startOwnerHandoff(input: StartHandoffInput, ticket: UserActionTicket): StartHandoffResult {
    const sender = this.options.agents.get(input.fromAgentId);
    const receiver = this.options.agents.get(input.toAgentId);
    if (!sender || !receiver) return { ok: false, error: 'Unknown agent.' };
    if (receiver.config.adapter === 'external') {
      return { ok: false, error: EXTERNAL_READ_ONLY_NOTE };
    }
    if (sender.config.id === receiver.config.id) {
      return { ok: false, error: 'Pick a different agent to hand off to.' };
    }

    const filePath = input.filePath ?? null;
    if (filePath !== null) {
      const problem = this.checkFile(filePath);
      if (problem) return { ok: false, error: problem };
    }
    if (input.content.trim() === '' && filePath === null) {
      return { ok: false, error: 'Nothing to hand off.' };
    }

    const fileName = filePath !== null ? baseName(filePath) : undefined;
    const title = clipTitle(
      input.title?.trim() ? input.title : defaultHandoffTitle(input.content, fileName),
    );
    const handoff: Handoff = {
      id: this.newId(),
      kind: 'owner',
      from: sender.config.id,
      to: receiver.config.id,
      title: title || 'Handoff',
      color: sender.config.color,
      status: 'carrying',
      createdAt: this.now(),
      // Busy receiver, or others already waiting for it: the folder goes to the tray (FIFO)
      toTray: receiver.busy || this.hasPendingFor(receiver.config.id),
    };
    const record: HandoffRecord = {
      handoff,
      ticket,
      content: input.content,
      note: input.note?.trim() ?? '',
      filePath,
      fallbackTimer: null,
      queuedSeq: 0,
      finishedAt: null,
    };
    record.fallbackTimer = this.options.scheduler.setTimeout(
      () => this.arrive(handoff.id, true),
      HANDOFF_ARRIVAL_FALLBACK_MS,
    );
    this.records.set(handoff.id, record);
    this.changed();
    return { ok: true, handoff };
  }

  startWorkflowHandoff(
    input: {
      fromAgentId: string;
      toAgentId: string;
      title: string;
      chute?: { roomName: string };
    },
    onArrived: (handoffId: string) => void,
  ): StartHandoffResult {
    const sender = this.options.agents.get(input.fromAgentId);
    const receiver = this.options.agents.get(input.toAgentId);
    if (!sender || !receiver) return { ok: false, error: 'Unknown agent.' };
    if (receiver.config.adapter === 'external') {
      return { ok: false, error: EXTERNAL_READ_ONLY_NOTE };
    }
    if (sender.config.id === receiver.config.id) {
      return { ok: false, error: 'A workflow handoff needs two different agents.' };
    }
    const handoff: Handoff = {
      id: this.newId(),
      kind: 'workflow',
      from: sender.config.id,
      to: receiver.config.id,
      title: clipTitle(input.title) || 'Workflow',
      color: sender.config.color,
      status: 'carrying',
      createdAt: this.now(),
      toTray: input.chute ? false : receiver.busy || this.hasPendingFor(receiver.config.id),
      ...(input.chute ? { chute: { roomName: clipTitle(input.chute.roomName) } } : {}),
    };
    const record: HandoffRecord = {
      handoff,
      ticket: null,
      content: '',
      note: '',
      filePath: null,
      fallbackTimer: null,
      onArrived,
      queuedSeq: 0,
      finishedAt: null,
    };
    record.fallbackTimer = this.options.scheduler.setTimeout(
      () => this.arrive(handoff.id, true),
      HANDOFF_ARRIVAL_FALLBACK_MS,
    );
    this.records.set(handoff.id, record);
    this.changed();
    return { ok: true, handoff };
  }

  // The runner started the step (or gave up): close the workflow handoff. Ignored if already
  // closed.
  finishWorkflowHandoff(handoffId: string, status: 'started' | 'cancelled' | 'failed'): void {
    const record = this.records.get(handoffId);
    if (!record || record.handoff.kind !== 'workflow' || !isActive(record.handoff)) return;
    record.onArrived = undefined;
    this.finish(record, status);
    this.changed();
  }

  // The user pressed cancel on a queued or in-flight user handoff. Its ticket is discarded.
  cancel(handoffId: string): SimpleResult {
    const record = this.records.get(handoffId);
    if (!record) return { ok: false, error: 'That handoff is gone.' };
    if (record.handoff.kind === 'workflow')
      return { ok: false, error: 'This handoff belongs to a workflow run. Stop the run instead.' };
    if (record.handoff.kind !== 'owner')
      return { ok: false, error: 'Only handoffs can be cancelled.' };
    if (!isActive(record.handoff)) return { ok: false, error: 'That handoff already finished.' };
    this.finish(record, 'cancelled');
    this.changed();
    return { ok: true };
  }

  arrived(handoffId: string): SimpleResult {
    const record = this.records.get(handoffId);
    if (!record) return { ok: false, error: 'That handoff is gone.' };
    this.arrive(handoffId, false);
    return { ok: true };
  }

  private arrive(handoffId: string, fromFallback: boolean): void {
    const record = this.records.get(handoffId);
    if (!record || this.disposed) return;
    if (record.handoff.status !== 'carrying') return;
    this.options.scheduler.clearTimeout(record.fallbackTimer);
    record.fallbackTimer = null;
    if (fromFallback) log(`handoff ${handoffId}: no arrival report, treating it as arrived`);

    if (record.handoff.kind === 'file') {
      this.finish(record, 'delivered');
      this.changed();
      return;
    }

    const receiver = this.options.agents.get(record.handoff.to);
    const sender = this.options.agents.get(record.handoff.from);
    if (!receiver || !sender) {
      this.finish(record, 'cancelled');
      this.changed();
      return;
    }
    if (record.handoff.kind === 'workflow') {
      // The folder is there
      record.handoff = { ...record.handoff, status: 'queued' };
      const callback = record.onArrived;
      record.onArrived = undefined;
      try {
        callback?.(handoffId);
      } catch (error) {
        logError('workflow handoff callback failed:', error);
      }
      this.changed();
      return;
    }
    // FIFO: an older queued handoff for this receiver goes first
    if (receiver.busy || this.queuedFor(receiver.config.id).length > 0) {
      record.handoff = { ...record.handoff, status: 'queued' };
      record.queuedSeq = ++this.queueSeq;
      this.changed();
      return;
    }
    this.begin(record);
  }

  private begin(record: HandoffRecord): void {
    const { handoff } = record;
    const receiver = this.options.agents.get(handoff.to);
    const sender = this.options.agents.get(handoff.from);
    const ticket = record.ticket;
    if (!receiver || !sender || ticket === null) {
      this.finish(record, receiver && sender ? 'failed' : 'cancelled', 'Nothing to start.');
      this.changed();
      return;
    }
    if (receiver.busy) {
      // Busy again (the user sent it something meanwhile): keep waiting. Do not touch the ticket.
      record.handoff = { ...handoff, status: 'queued' };
      record.queuedSeq = record.queuedSeq || ++this.queueSeq;
      this.changed();
      return;
    }

    let attachment: string | undefined;
    if (record.filePath !== null) {
      try {
        attachment = this.copyIntoWorkspace(record.filePath, receiver);
      } catch (error) {
        logError('handoff: could not copy the file:', error);
        const detail = error instanceof Error ? error.message : String(error);
        this.finish(record, 'failed', `Could not copy the file: ${detail}`);
        this.changed();
        return;
      }
    }

    const message = composeHandoffMessage({
      senderName: sender.config.name,
      senderRole: sender.config.role,
      content: record.content,
      note: record.note,
      ...(attachment !== undefined ? { attachment } : {}),
    });
    record.ticket = null;
    const result = this.options.agents.startTurn(receiver.config.id, message, ticket);
    if (result.ok) {
      this.finish(record, 'started');
    } else {
      this.finish(record, 'failed', result.error);
    }
    this.changed();
  }

  private copyIntoWorkspace(filePath: string, receiver: AgentState): string {
    const problem = this.checkFile(filePath);
    if (problem) throw new Error(problem);
    const dir = resolveAgentPath(receiver.config.workspacePath, 'handoffs', this.platform);
    const copy = this.options.fileOps.copyUnique(filePath, dir);
    this.ownCopies.set(pathKey(copy, this.platform), this.now() + 15_000);
    return `handoffs/${baseName(copy)}`;
  }

  private checkFile(filePath: string): string | null {
    const segments = filePath.split(/[\\/]+/).map((s) => s.toLowerCase());
    if (segments.some((s) => SENSITIVE_SEGMENTS.has(s))) {
      return 'Files from that folder cannot be handed over.';
    }
    const info = this.options.fileOps.stat(filePath);
    if (!info) return 'That file could not be found.';
    if (info.isSymlink || !info.isFile) return 'Only regular files can be handed over.';
    if (info.size > MAX_HANDOFF_FILE_BYTES)
      return 'That file is too large to hand over (25 MB max).';
    return null;
  }

  private queuedFor(agentId: string): HandoffRecord[] {
    return [...this.records.values()]
      .filter(
        (r) =>
          r.handoff.kind === 'owner' && r.handoff.status === 'queued' && r.handoff.to === agentId,
      )
      .sort((a, b) => a.queuedSeq - b.queuedSeq);
  }

  private hasPendingFor(agentId: string): boolean {
    for (const r of this.records.values()) {
      const h = r.handoff;
      if (
        h.kind === 'owner' &&
        h.to === agentId &&
        (h.status === 'carrying' || h.status === 'queued')
      ) {
        return true;
      }
    }
    return false;
  }

  // A turn ended: shortly afterwards the oldest queued handoff for that agent starts.
  private scheduleStartNext(agentId: string): void {
    if (this.queuedFor(agentId).length === 0) return;
    if (this.startTimers.has(agentId)) return;
    this.startTimers.set(
      agentId,
      this.options.scheduler.setTimeout(() => {
        this.startTimers.delete(agentId);
        this.startNext(agentId);
      }, QUEUE_START_DELAY_MS),
    );
  }

  private startNext(agentId: string): void {
    if (this.disposed) return;
    const receiver = this.options.agents.get(agentId);
    if (!receiver || receiver.busy) return; // the next turn_end tries again
    const next = this.queuedFor(agentId)[0];
    if (next) this.begin(next);
  }

  /** Every agent event (index.ts forwards them). Tracks turns, file reads and writes. */
  handleEvent(event: AgentEvent): void {
    if (this.disposed) return;
    switch (event.type) {
      case 'turn_start':
        this.startWatching(event.agentId);
        return;
      case 'turn_end':
        this.stopWatching(event.agentId);
        this.scheduleStartNext(event.agentId);
        return;
      case 'file_write': {
        const abs = this.absolute(event.agentId, event.payload.path);
        if (abs !== null) this.tracker.recordWrite(event.agentId, abs);
        return;
      }
      case 'file_read': {
        const abs = this.absolute(event.agentId, event.payload.path);
        if (abs !== null) this.noteRead(event.agentId, abs);
        return;
      }
      default:
        return;
    }
  }

  agentsChanged(agentIds: readonly string[]): void {
    let any = false;
    for (const record of this.records.values()) {
      const h = record.handoff;
      if (!isActive(h)) continue;
      if (!agentIds.includes(h.from) || !agentIds.includes(h.to)) {
        this.finish(record, 'cancelled');
        any = true;
      }
    }
    for (const id of [...this.watched.keys()]) {
      const entry = this.watched.get(id);
      if (!entry) continue;
      for (const agent of [...entry.running])
        if (!agentIds.includes(agent)) this.stopWatching(agent);
    }
    if (any) this.changed();
  }

  dispose(): void {
    this.disposed = true;
    for (const record of this.records.values()) {
      this.options.scheduler.clearTimeout(record.fallbackTimer);
      record.ticket = null;
      record.onArrived = undefined;
    }
    for (const timer of this.debounce.values()) this.options.scheduler.clearTimeout(timer);
    this.debounce.clear();
    for (const timer of this.startTimers.values()) this.options.scheduler.clearTimeout(timer);
    this.startTimers.clear();
    for (const entry of this.watched.values()) entry.watcher.close();
    this.watched.clear();
  }

  private absolute(agentId: string, path: string): string | null {
    const agent = this.options.agents.get(agentId);
    if (!agent || path === '') return null;
    return resolveAgentPath(agent.config.workspacePath, path, this.platform);
  }

  private noteRead(readerId: string, absPath: string): void {
    const delivery = this.tracker.recordRead(readerId, absPath);
    if (!delivery) return;
    const writer = this.options.agents.get(delivery.writer);
    const reader = this.options.agents.get(readerId);
    if (!writer || !reader) return;

    const pair = `${writer.config.id}>${reader.config.id}`;
    const last = this.lastFileDelivery.get(pair);
    if (last !== undefined && this.now() - last < FILE_DELIVERY_MIN_GAP_MS) return;
    this.lastFileDelivery.set(pair, this.now());

    const handoff: Handoff = {
      id: this.newId(),
      kind: 'file',
      from: writer.config.id,
      to: reader.config.id,
      title: clipTitle(baseName(delivery.path)) || 'file',
      color: writer.config.color,
      status: 'carrying',
      createdAt: this.now(),
      toTray: false,
    };
    // No ticket, no startTurn: a delivery is only something to look at
    const record: HandoffRecord = {
      handoff,
      ticket: null,
      content: '',
      note: '',
      filePath: null,
      fallbackTimer: null,
      queuedSeq: 0,
      finishedAt: null,
    };
    record.fallbackTimer = this.options.scheduler.setTimeout(
      () => this.arrive(handoff.id, true),
      HANDOFF_ARRIVAL_FALLBACK_MS,
    );
    this.records.set(handoff.id, record);
    this.changed();
  }

  private startWatching(agentId: string): void {
    const agent = this.options.agents.get(agentId);
    if (!agent) return;
    if (agent.config.adapter === 'external') return;
    const workspace = agent.config.workspacePath;
    if (!isWatchable(workspace)) return;
    const key = pathKey(workspace, this.platform);
    const existing = this.watched.get(key);
    if (existing) {
      existing.running.add(agentId);
      return;
    }
    const entry: Watched = { watcher: { close: () => {} }, workspace, running: new Set([agentId]) };
    const watcher = this.options.watch(workspace, (rel) => this.onFolderChange(key, rel));
    if (!watcher) return; // could not watch: tool events still work
    entry.watcher = watcher;
    this.watched.set(key, entry);
  }

  private stopWatching(agentId: string): void {
    for (const [key, entry] of this.watched) {
      if (!entry.running.delete(agentId)) continue;
      if (entry.running.size === 0) {
        entry.watcher.close();
        this.watched.delete(key);
      }
    }
  }

  private onFolderChange(workspaceKey: string, relativePath: string): void {
    const entry = this.watched.get(workspaceKey);
    if (!entry || this.disposed) return;
    const parts = relativePath.split(/[\\/]+/).filter((p) => p !== '');
    if (parts.length === 0 || parts.some((p) => IGNORED_SEGMENTS.has(p.toLowerCase()))) return;
    // Attribute the change only when exactly one agent is working in this folder
    if (entry.running.size !== 1) return;
    const [agentId] = entry.running;
    if (agentId === undefined) return;

    const abs = resolveAgentPath(entry.workspace, relativePath, this.platform);
    const key = pathKey(abs, this.platform);
    const pending = this.debounce.get(key);
    if (pending !== undefined) this.options.scheduler.clearTimeout(pending);
    this.debounce.set(
      key,
      this.options.scheduler.setTimeout(() => {
        this.debounce.delete(key);
        if (this.disposed) return;
        const until = this.ownCopies.get(key);
        if (until !== undefined) {
          if (until > this.now()) return; // the engine's own copy, not the agent's work
          this.ownCopies.delete(key);
        }
        const info = this.options.fileOps.stat(abs);
        if (info?.isFile) {
          this.tracker.recordWrite(agentId, abs);
          this.options.onWatchedWrite?.(agentId, abs);
        }
      }, WATCH_DEBOUNCE_MS),
    );
  }

  private finish(record: HandoffRecord, status: Handoff['status'], error?: string): void {
    this.options.scheduler.clearTimeout(record.fallbackTimer);
    record.fallbackTimer = null;
    record.ticket = null; // discard: a finished handoff can never start a turn
    record.onArrived = undefined;
    record.handoff = {
      ...record.handoff,
      status,
      ...(error !== undefined ? { error } : {}),
    };
    record.finishedAt = this.now();
  }

  private changed(): void {
    this.prune();
    try {
      this.options.onChanged(this.list());
    } catch (error) {
      logError('handoff broadcast failed:', error);
    }
  }

  private prune(): void {
    const cutoff = this.now() - RECENT_HANDOFF_MS;
    for (const [id, record] of this.records) {
      if (record.finishedAt !== null && record.finishedAt < cutoff) this.records.delete(id);
    }
    if (this.records.size > MAX_LISTED) {
      for (const [id, record] of this.records) {
        if (this.records.size <= MAX_LISTED) break;
        if (record.finishedAt !== null) this.records.delete(id);
      }
    }
  }
}

function isActive(handoff: Handoff): boolean {
  return !TERMINAL_HANDOFF_STATUSES.includes(handoff.status);
}

// file name of a path in either spelling (a Windows path can reach us on any platform in tests).
function baseName(path: string): string {
  const name = path
    .split(/[\\/]+/)
    .filter((p) => p !== '')
    .pop();
  return name ?? basename(path);
}

export function isWatchable(workspace: string): boolean {
  const parts = workspace.split(/[\\/]+/).filter((p) => p !== '' && !/^[A-Za-z]:$/.test(p));
  return parts.length >= 3;
}
