import type { AgentEvent } from '@shared/events';
import {
  classifyFile,
  classifyMarked,
  excerptOf,
  fileTitle,
  replyIsReport,
  replyTitle,
  REPLY_MAX_CHARS,
} from '@shared/deliverables/detect';
import { sortDeliverables } from '@shared/deliverables/filters';
import {
  EXCERPT_CHARS,
  MAX_TEXT_BYTES,
  fileTypeOf,
  isTextViewer,
  nameOf,
} from '@shared/deliverables/kinds';
import { placeInRoots } from '@shared/deliverables/safePath';
import {
  deliverableUrl,
  isDeliverableId,
  type MarkCandidate,
  type MarkFileInput,
  type SaveReplyInput,
} from '@shared/deliverables/ipc';
import type {
  DeliverableItem,
  DeliverableList,
  DeliverableReason,
  DeliverableResult,
  DeliverableView,
} from '@shared/deliverables/types';
import { pathKey, resolveAgentPath } from '../handoffs/fileTracker';
import type { Db } from '../storage';
import {
  DELIVERABLES_KEEP,
  countDeliverables,
  getDeliverable,
  listDeliverableRows,
  pruneDeliverables,
  setHidden,
  setPinned,
  setRoomId,
  setViewedAt,
  upsertDeliverable,
  type DeliverableInput,
  type DeliverableRow,
} from '../storage/deliverables';
import { realFileOps, type FileOps } from './fileOps';
import { fileId, replyId } from './ids';
import { resolveServable, type SafeContext, type Servable } from './safeFile';

export type ServableItem =
  | (Extract<Servable, { ok: true }> & { row: DeliverableRow })
  | { ok: false; code: 'missing' | 'blocked' | 'unknown' };

// What the service needs to know about an agent: who it is and where it works.
export interface AgentInfo {
  agentName: string;
  engine: string;
  roomId: string | null;
  workspacePath: string;
  terminal: boolean;
}

export interface RecentTurnFiles {
  agentId: string;
  agentName: string;
  turnId: string;
  at: number;
  files: string[];
}

export interface DeliverableServiceOptions {
  db: Db;
  describe: (agentId: string) => AgentInfo | null;
  roomName: (roomId: string) => string | null;
  roomFolder: (roomId: string) => string | null;
  roomOfFolder?: (folder: string) => string | null;
  /** The id of the one room with exactly this name, or null (none, or more than one) */
  roomNamed?: (name: string) => string | null;
  roots: () => string[];
  /** Crew's own folder for saved replies */
  repliesDir: string;
  messagesOf: (agentId: string) => { id: string; role: string; text: string }[];
  recentTurns: () => RecentTurnFiles[];
  onChanged: (list: DeliverableList) => void;
  onNew: (items: DeliverableItem[]) => void;
  fs?: FileOps;
  now?: () => number;
  platform?: NodeJS.Platform;
}

// A tool call that wrote a file (a Write creates or replaces; the others edit).
const EDIT_TOOLS = new Set(['Edit', 'MultiEdit', 'NotebookEdit']);

interface PendingWrite {
  abs: string;
  tool: string | null;
  toolUseId: string | null;
}

interface TurnWork {
  agentId: string;
  turnId: string;
  startedAt: number;
  prompt: string;
  info: AgentInfo | null;
  writes: PendingWrite[];
  watched: Set<string>;
  processed: Set<string>;
  // The last top-level tool_start (id and name) per parent, so a file_write knows which tool wrote.
  lastTool: Map<string, { id: string; tool: string }>;
  reply: string;
  outcome: string | null;
}

const KEEP_FINISHED = 3;
const MAX_PENDING = 80;

const clip = (text: string, max: number): string =>
  text.length <= max ? text : text.slice(0, max);
const firstLine = (text: string): string =>
  clip((text.split(/\r?\n/).find((l) => l.trim() !== '') ?? '').trim(), 200);

function htmlWords(html: string): string {
  return html
    .replace(/<head[\s\S]*?<\/head>/gi, ' ')
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/[ \t]+/g, ' ');
}

export function excerptFor(viewer: string, head: string): string {
  if (viewer === 'markdown' || viewer === 'text') return excerptOf(head, EXCERPT_CHARS);
  if (viewer === 'html')
    return excerptOf(htmlWords(head).replace(/\n\s*\n+/g, '\n'), EXCERPT_CHARS);
  if (viewer === 'csv' || viewer === 'json')
    return clip(
      head
        .split(/\r?\n/)
        .filter((l) => l.trim() !== '')
        .slice(0, 5)
        .join('\n'),
      EXCERPT_CHARS,
    );
  return '';
}

export class DeliverableService {
  private readonly db: Db;
  private readonly fs: FileOps;
  private readonly now: () => number;
  private readonly platform: NodeJS.Platform;
  private readonly turns = new Map<string, TurnWork>();
  private readonly order = new Map<string, string[]>();
  private readonly missingCache = new Map<string, { at: number; missing: boolean }>();

  constructor(private readonly options: DeliverableServiceOptions) {
    this.db = options.db;
    this.fs = options.fs ?? realFileOps;
    this.now = options.now ?? Date.now;
    this.platform = options.platform ?? process.platform;
    try {
      this.trim();
    } catch {
      // the list is a convenience
    }
  }

  private get caseInsensitive(): boolean {
    return this.platform === 'win32' || this.platform === 'darwin';
  }

  private safeContext(): SafeContext {
    return {
      roots: this.options.roots(),
      repliesDir: this.options.repliesDir,
      fs: this.fs,
      caseInsensitive: this.caseInsensitive,
    };
  }

  // One event from an agent. Never throws: a full disk or an odd path must not hurt a turn.
  handleEvent(event: AgentEvent): void {
    try {
      this.fold(event);
    } catch {
      // see above
    }
  }

  private fold(event: AgentEvent): void {
    const key = `${event.agentId}\u0000${event.turnId}`;
    if (event.type === 'turn_start') {
      const work: TurnWork = {
        agentId: event.agentId,
        turnId: event.turnId,
        startedAt: event.ts,
        prompt: clip(event.payload.userMessage, 4000),
        info: this.options.describe(event.agentId),
        writes: [],
        watched: new Set(),
        processed: new Set(),
        lastTool: new Map(),
        reply: '',
        outcome: null,
      };
      this.turns.set(key, work);
      const list = [...(this.order.get(event.agentId) ?? []), key];
      while (list.length > KEEP_FINISHED + 1) {
        const old = list.shift();
        if (old) this.turns.delete(old);
      }
      this.order.set(event.agentId, list);
      return;
    }
    const work = this.turns.get(key);
    if (!work) return;
    switch (event.type) {
      case 'tool_start':
        work.lastTool.set(event.parentId ?? '', {
          id: event.payload.toolUseId,
          tool: event.payload.tool,
        });
        return;
      case 'file_write': {
        if (work.writes.length >= MAX_PENDING || event.payload.path === '') return;
        const dir = this.workDir(work);
        if (dir === null) return;
        const abs = resolveAgentPath(dir, event.payload.path, this.platform);
        const tool = work.lastTool.get(event.parentId ?? '');
        work.writes.push({ abs, tool: tool?.tool ?? null, toolUseId: tool?.id ?? null });
        return;
      }
      case 'tool_result': {
        // The write is on disk once its tool has reported back
        const done = work.writes.filter((w) => w.toolUseId === event.payload.toolUseId);
        if (done.length === 0) return;
        work.writes = work.writes.filter((w) => w.toolUseId !== event.payload.toolUseId);
        if (event.payload.ok)
          this.process(
            work,
            done.map((w) => ({ abs: w.abs, tool: w.tool })),
          );
        return;
      }
      case 'message_done':
        if (event.parentId !== undefined || event.payload.text.trim() === '') return;
        work.reply = event.payload.text;
        // a reply that arrives after its turn ended (a terminal session's transcript) is still
        // judged
        if (work.outcome !== null) this.keepReply(work);
        return;
      case 'turn_end': {
        work.outcome = event.payload.reason;
        const rest = work.writes.map((w) => ({ abs: w.abs, tool: w.tool }));
        for (const abs of work.watched) {
          const seen = work.processed.has(pathKey(abs, this.platform));
          if (!seen && !rest.some((r) => samePath(r.abs, abs, this.platform)))
            rest.push({ abs, tool: null });
        }
        work.writes = [];
        work.watched.clear();
        this.process(work, rest);
        this.keepReply(work);
        return;
      }
      default:
        return;
    }
  }

  noteWatchedWrite(agentId: string, absPath: string): void {
    try {
      const keys = this.order.get(agentId);
      const key = keys?.[keys.length - 1];
      const work = key ? this.turns.get(key) : undefined;
      if (!work || work.outcome !== null || work.watched.size >= MAX_PENDING) return;
      work.watched.add(absPath);
    } catch {
      // see handleEvent
    }
  }

  private workDir(work: TurnWork): string | null {
    const info = work.info ?? this.options.describe(work.agentId);
    return info?.workspacePath ?? null;
  }

  private process(work: TurnWork, writes: { abs: string; tool: string | null }[]): void {
    if (writes.length === 0) return;
    const info = work.info ?? this.options.describe(work.agentId);
    if (!info) return;
    const fresh: DeliverableItem[] = [];
    let touched = false;
    const seen = new Set<string>();
    for (const w of writes) {
      const key = pathKey(w.abs, this.platform);
      if (seen.has(key)) continue;
      seen.add(key);
      work.processed.add(key);
      const result = this.consider(work, info, w.abs, w.tool);
      if (result) {
        touched = true;
        if (result.isNew) fresh.push(result.item);
      }
    }
    if (touched) this.changed();
    if (fresh.length > 0) this.options.onNew(fresh);
  }

  private consider(
    work: TurnWork,
    info: AgentInfo,
    abs: string,
    tool: string | null,
  ): { item: DeliverableItem; isNew: boolean } | null {
    const name = nameOf(abs);
    const type = fileTypeOf(name);
    if (!type) return null;
    const roots = this.options.roots();
    const placed = placeInRoots(roots, abs, this.caseInsensitive);
    if (!placed) return null; // outside every project folder Crew knows
    const stat = this.fs.stat(abs);
    if (!stat || !stat.isFile || stat.size === 0) return null;
    const id = fileId(pathKey(abs, this.platform));
    const known = getDeliverable(this.db, id);

    const born = stat.birthtimeMs > 0 ? stat.birthtimeMs >= work.startedAt - 2000 : null;
    const wrote = tool === 'Write';
    const edited = tool !== null && EDIT_TOOLS.has(tool);
    const created =
      born === true
        ? true
        : born === false
          ? wrote
            ? null
            : false
          : wrote
            ? true
            : edited
              ? false
              : null;

    let kind: DeliverableItem['kind'];
    let reason: DeliverableReason;
    const verdict = classifyFile({ relPath: placed.rel, created });
    if (verdict) {
      kind = verdict.kind;
      reason = verdict.reason;
    } else if (known) {
      // the user marked it (or it was picked up before)
      kind = known.kind;
      reason = known.reason;
    } else {
      return null;
    }
    return this.store(work, info, {
      id,
      abs,
      name,
      root: placed.root,
      rel: placed.rel,
      kind,
      reason,
      size: stat.size,
      updatedAt: this.now(),
      viewed: false,
    });
  }

  private store(
    work: Pick<TurnWork, 'agentId' | 'turnId' | 'prompt'>,
    info: AgentInfo,
    f: {
      id: string;
      abs: string;
      name: string;
      root: string;
      rel: string;
      kind: DeliverableItem['kind'];
      reason: DeliverableReason;
      size: number;
      updatedAt: number;
      viewed: boolean;
    },
  ): { item: DeliverableItem; isNew: boolean } | null {
    const type = fileTypeOf(f.name);
    if (!type) return null;
    const head =
      isTextViewer(type.viewer) || type.viewer === 'html'
        ? (this.fs.readHead(f.abs, 8192) ?? '')
        : '';
    const row: DeliverableInput = {
      id: f.id,
      source: 'file',
      kind: f.kind,
      ext: f.name.slice(f.name.lastIndexOf('.') + 1).toLowerCase(),
      title: fileTitle(f.abs, head),
      name: f.name,
      path: f.abs,
      root: f.root,
      relPath: f.rel,
      agentId: work.agentId,
      agentName: info.agentName,
      engine: info.engine,
      roomId: info.roomId,
      project: this.projectName(info, f.root),
      turnId: work.turnId,
      size: f.size,
      excerpt: excerptFor(type.viewer, head),
      prompt: firstLine(work.prompt),
      reason: f.reason,
      updatedAt: f.updatedAt,
      at: f.updatedAt,
      viewed: f.viewed,
    };
    const { isNew } = upsertDeliverable(this.db, row);
    this.missingCache.delete(f.id);
    const stored = getDeliverable(this.db, f.id);
    return stored ? { item: this.toItem(stored), isNew } : null;
  }

  private projectName(info: AgentInfo, root: string): string {
    return (info.roomId ? this.options.roomName(info.roomId) : null) ?? (nameOf(root) || 'Project');
  }

  private keepReply(work: TurnWork): void {
    if (work.outcome === null || work.reply === '') return;
    if (!replyIsReport({ prompt: work.prompt, reply: work.reply, outcome: work.outcome })) return;
    const info = work.info ?? this.options.describe(work.agentId);
    if (!info) return;
    const saved = this.saveSnapshot(work, info, work.reply, false);
    if (saved?.isNew) {
      this.changed();
      this.options.onNew([saved.item]);
    }
  }

  private saveSnapshot(
    work: Pick<TurnWork, 'agentId' | 'turnId' | 'prompt'>,
    info: AgentInfo,
    text: string,
    viewed: boolean,
  ): { item: DeliverableItem; isNew: boolean } | null {
    const body = clip(text, REPLY_MAX_CHARS).trim();
    if (body === '') return null;
    const id = replyId(work.agentId, work.turnId, body);
    const name = `${id}.md`;
    const path = joinPath(this.options.repliesDir, name);
    try {
      this.fs.writeSnapshot(path, `${body}\n`);
    } catch {
      return null;
    }
    const stat = this.fs.stat(path);
    const now = this.now();
    const { isNew } = upsertDeliverable(this.db, {
      id,
      source: 'reply',
      kind: 'report',
      ext: 'md',
      title: replyTitle(body, work.prompt),
      name,
      path,
      root: this.options.repliesDir,
      relPath: name,
      agentId: work.agentId,
      agentName: info.agentName,
      engine: info.engine,
      roomId: info.roomId,
      project: this.projectName(info, info.workspacePath),
      turnId: work.turnId,
      size: stat?.size ?? body.length,
      excerpt: excerptOf(body, EXCERPT_CHARS),
      prompt: firstLine(work.prompt),
      reason: 'reply',
      updatedAt: now,
      at: now,
      viewed,
    });
    const stored = getDeliverable(this.db, id);
    return stored ? { item: this.toItem(stored), isNew } : null;
  }

  saveReply(input: SaveReplyInput): DeliverableResult {
    const info = this.options.describe(input.agentId);
    if (!info) return { ok: false, error: 'That agent is no longer here.' };
    const messages = this.options.messagesOf(input.agentId);
    let message: { id: string; role: string; text: string } | undefined;
    if (input.messageId !== undefined) {
      message = messages.find((m) => m.id === input.messageId && m.role === 'assistant');
    } else if (input.turnId !== undefined) {
      const prefix = `${input.turnId}:a`;
      message = [...messages]
        .reverse()
        .find((m) => m.role === 'assistant' && m.id.startsWith(prefix) && m.text.trim() !== '');
    }
    if (!message || message.text.trim() === '') {
      return { ok: false, error: 'That reply is no longer in the chat, so it cannot be saved.' };
    }
    const at = message.id.lastIndexOf(':');
    const turnId = input.turnId ?? (at > 0 ? message.id.slice(0, at) : message.id);
    const user = messages.find((m) => m.id === `${turnId}:user`);
    const saved = this.saveSnapshot(
      { agentId: input.agentId, turnId, prompt: user?.text ?? '' },
      info,
      message.text,
      true,
    );
    if (!saved) return { ok: false, error: 'Crew could not save the reply.' };
    if (saved.item.hidden) setHidden(this.db, saved.item.id, false);
    this.changed();
    return { ok: true, item: this.get(saved.item.id) ?? saved.item };
  }

  // "Mark as deliverable": any viewable file inside a project folder Crew knows.
  markFile(input: MarkFileInput): DeliverableResult {
    const info = input.agentId ? this.options.describe(input.agentId) : null;
    const dir = info?.workspacePath ?? null;
    const abs = dir !== null ? resolveAgentPath(dir, input.path, this.platform) : input.path;
    const name = nameOf(abs);
    const verdict = classifyMarked(name);
    if (!verdict)
      return { ok: false, error: 'Crew can show pictures, video, audio, PDFs and text documents.' };
    const roots = this.options.roots();
    const placed = placeInRoots(roots, abs, this.caseInsensitive);
    if (!placed)
      return { ok: false, error: 'That file is not inside one of your project folders.' };
    const id = fileId(pathKey(abs, this.platform));
    const target = { source: 'file' as const, path: abs, name };
    const ok = resolveServable(target, this.safeContext());
    if (!ok.ok) {
      return {
        ok: false,
        error: ok.code === 'missing' ? 'That file is not there.' : 'Crew will not read that file.',
      };
    }
    const stat = this.fs.stat(abs);
    if (!stat || stat.size === 0) return { ok: false, error: 'That file is empty.' };
    const who: AgentInfo = info ?? {
      agentName: 'You',
      engine: '',
      roomId: this.roomOfRoot(placed.root),
      workspacePath: placed.root,
      terminal: false,
    };
    const stored = this.store(
      { agentId: input.agentId ?? '', turnId: input.turnId ?? '', prompt: '' },
      who,
      {
        id,
        abs,
        name,
        root: placed.root,
        rel: placed.rel,
        kind: verdict.kind,
        reason: 'owner',
        size: stat.size,
        updatedAt: this.now(),
        viewed: true,
      },
    );
    if (!stored) return { ok: false, error: 'Crew could not add that file.' };
    if (stored.item.hidden) setHidden(this.db, id, false);
    this.changed();
    return { ok: true, item: this.get(id) ?? stored.item };
  }

  private roomOfRoot(root: string): string | null {
    // a folder that is exactly a room's: the room it is (the agent-less mark credits the project)
    for (const turn of this.options.recentTurns()) {
      const info = this.options.describe(turn.agentId);
      if (info?.roomId && info.workspacePath === root) return info.roomId;
    }
    return null;
  }

  /** Recent file changes of the Run history that did not become deliverables, newest first */
  candidates(): MarkCandidate[] {
    const out: MarkCandidate[] = [];
    const seen = new Set<string>();
    const roots = this.options.roots();
    for (const turn of this.options.recentTurns().slice(0, 60)) {
      const info = this.options.describe(turn.agentId);
      const dir =
        info?.workspacePath ?? (info?.roomId ? this.options.roomFolder(info.roomId) : null);
      if (!dir) continue;
      for (const file of turn.files) {
        const abs = resolveAgentPath(dir, file, this.platform);
        const key = pathKey(abs, this.platform);
        if (seen.has(key)) continue;
        seen.add(key);
        const type = fileTypeOf(nameOf(abs));
        if (!type) continue;
        const placed = placeInRoots(roots, abs, this.caseInsensitive);
        if (!placed) continue;
        const row = getDeliverable(this.db, fileId(key));
        if (row && !row.hidden) continue;
        const stat = this.fs.stat(abs);
        if (!stat?.isFile || stat.size === 0) continue;
        out.push({
          path: abs,
          relPath: placed.rel,
          agentId: turn.agentId,
          agentName: turn.agentName,
          turnId: turn.turnId,
          at: turn.at,
          viewable: true,
        });
        if (out.length >= 30) return out;
      }
    }
    return out;
  }

  backfill(): number {
    try {
      if (countDeliverables(this.db) > 0) return 0;
      const horizon = this.now() - 14 * 24 * 60 * 60 * 1000;
      let added = 0;
      for (const turn of this.options.recentTurns().slice(0, 120)) {
        if (turn.at < horizon) continue;
        const info = this.options.describe(turn.agentId);
        if (!info) continue;
        const work: Pick<TurnWork, 'agentId' | 'turnId' | 'prompt' | 'startedAt'> = {
          agentId: turn.agentId,
          turnId: turn.turnId,
          prompt: '',
          startedAt: turn.at,
        };
        for (const file of turn.files) {
          const abs = resolveAgentPath(info.workspacePath, file, this.platform);
          const name = nameOf(abs);
          if (!fileTypeOf(name)) continue;
          const placed = placeInRoots(this.options.roots(), abs, this.caseInsensitive);
          if (!placed) continue;
          const stat = this.fs.stat(abs);
          if (!stat?.isFile || stat.size === 0) continue;
          const born = stat.birthtimeMs > 0 ? stat.birthtimeMs >= turn.at - 600_000 : null;
          const verdict = classifyFile({ relPath: placed.rel, created: born });
          if (!verdict) continue;
          const stored = this.store(work, info, {
            id: fileId(pathKey(abs, this.platform)),
            abs,
            name,
            root: placed.root,
            rel: placed.rel,
            kind: verdict.kind,
            reason: verdict.reason,
            size: stat.size,
            updatedAt: Math.min(this.now(), Math.max(stat.mtimeMs, turn.at)),
            viewed: true,
          });
          if (stored?.isNew) added += 1;
        }
      }
      if (added > 0) this.changed();
      return added;
    } catch {
      return 0;
    }
  }

  setPinned(id: string, pinned: boolean): DeliverableResult {
    return this.flag(id, () => setPinned(this.db, id, pinned));
  }

  setHidden(id: string, hidden: boolean): DeliverableResult {
    return this.flag(id, () => setHidden(this.db, id, hidden));
  }

  setViewed(id: string, viewed: boolean): DeliverableResult {
    return this.flag(id, () => setViewedAt(this.db, id, viewed ? this.now() : null));
  }

  private flag(id: string, apply: () => boolean): DeliverableResult {
    if (!isDeliverableId(id)) return { ok: false, error: 'Bad request.' };
    try {
      if (!apply()) return { ok: false, error: 'That item is gone.' };
    } catch {
      return { ok: false, error: 'Crew could not save that.' };
    }
    this.changed();
    return { ok: true };
  }

  list(): DeliverableList {
    let rows: DeliverableRow[] = [];
    try {
      rows = listDeliverableRows(this.db).map((r) => this.withRoom(r));
    } catch {
      // an unreadable table: an empty space
    }
    const items = sortDeliverables(rows.map((r) => this.toItem(r)));
    return { items, unseen: items.filter((i) => i.unseen && !i.hidden).length };
  }

  private withRoom(row: DeliverableRow): DeliverableRow {
    if (row.roomId) return row;
    const roomId =
      (row.agentId ? this.options.describe(row.agentId)?.roomId : null) ??
      this.options.roomOfFolder?.(row.root) ??
      (row.project ? this.options.roomNamed?.(row.project) : null) ??
      null;
    if (!roomId) return row;
    try {
      setRoomId(this.db, row.id, roomId);
    } catch {
      // still shown under its room this time; tried again next time
    }
    return { ...row, roomId };
  }

  get(id: string): DeliverableItem | null {
    if (!isDeliverableId(id)) return null;
    try {
      const row = getDeliverable(this.db, id);
      return row ? this.toItem(row) : null;
    } catch {
      return null;
    }
  }

  row(id: string): DeliverableRow | null {
    if (!isDeliverableId(id)) return null;
    try {
      return getDeliverable(this.db, id);
    } catch {
      return null;
    }
  }

  // Is this item's file readable by the user right now (inside a known folder, no link out, a
  // viewable type)?
  servable(id: string): ServableItem {
    const row = this.row(id);
    if (!row) return { ok: false, code: 'unknown' };
    const result = resolveServable(
      { source: row.source, path: row.path, name: row.name },
      this.safeContext(),
    );
    return result.ok ? { ...result, row } : result;
  }

  view(id: string): DeliverableView {
    const found = this.servable(id);
    if (!found.ok) return { ok: false, code: found.code };
    const { row, file, size, mtimeMs, type } = found;
    if (isTextViewer(type.viewer)) {
      const text = this.fs.readText(file, MAX_TEXT_BYTES);
      if (!text) return { ok: false, code: 'unreadable' };
      return {
        ok: true,
        mode: 'text',
        text: text.text,
        truncated: text.truncated,
        size,
        mtime: mtimeMs,
      };
    }
    if (type.viewer === 'external') return { ok: true, mode: 'external', size, mtime: mtimeMs };
    return {
      ok: true,
      mode: 'url',
      url: deliverableUrl(row.id, row.name, mtimeMs),
      size,
      mtime: mtimeMs,
    };
  }

  textOf(id: string): string | null {
    const found = this.servable(id);
    if (!found.ok || !isTextViewer(found.type.viewer)) return null;
    return this.fs.readText(found.file, MAX_TEXT_BYTES)?.text ?? null;
  }

  private toItem(row: DeliverableRow): DeliverableItem {
    const type = fileTypeOf(row.name);
    return {
      id: row.id,
      source: row.source,
      kind: row.kind,
      viewer: type?.viewer ?? 'external',
      ext: row.ext,
      title: row.title,
      name: row.name,
      relPath: row.relPath,
      path: row.path,
      agentId: row.agentId,
      agentName: row.agentName,
      engine: row.engine,
      roomId: row.roomId,
      project: row.project,
      turnId: row.turnId,
      size: row.size,
      excerpt: row.excerpt,
      prompt: row.prompt,
      reason: row.reason,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      viewedAt: row.viewedAt,
      pinned: row.pinned,
      hidden: row.hidden,
      unseen: !row.hidden && (row.viewedAt === null || row.viewedAt < row.updatedAt),
      missing: this.isMissing(row),
    };
  }

  // Whether the file is gone from where it was: asked of the disk at most every few seconds per
  // item.
  private isMissing(row: DeliverableRow): boolean {
    const now = this.now();
    const cached = this.missingCache.get(row.id);
    if (cached && now - cached.at < 4000) return cached.missing;
    const missing = this.fs.stat(row.path)?.isFile !== true;
    this.missingCache.set(row.id, { at: now, missing });
    return missing;
  }

  private changed(): void {
    try {
      this.trim();
    } catch {
      // see constructor
    }
    this.options.onChanged(this.list());
  }

  private trim(): void {
    for (const path of pruneDeliverables(this.db, DELIVERABLES_KEEP)) this.fs.removeSnapshot(path);
  }
}

const samePath = (a: string, b: string, platform: NodeJS.Platform): boolean =>
  pathKey(a, platform) === pathKey(b, platform);

function joinPath(dir: string, name: string): string {
  const sep = dir.includes('\\') && !dir.includes('/') ? '\\' : '/';
  return dir.endsWith('/') || dir.endsWith('\\') ? `${dir}${name}` : `${dir}${sep}${name}`;
}
