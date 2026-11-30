import { randomUUID } from 'node:crypto';
import {
  lstatSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
  type Stats,
} from 'node:fs';
import { join } from 'node:path';
import {
  CLAUDE_MD,
  MAX_NOTES_PER_ROOM,
  cleanNoteText,
  planClaudeMd,
  pinnedTexts,
  type ClaudeMdPreview,
  type NoteInput,
  type NoteResult,
  type PinnedNote,
  type WriteClaudeMdResult,
} from '@shared/claudeMd';
import type { SimpleResult } from '@shared/ipc';
import type { Room } from '@shared/rooms';
import { log, logError } from '../log';
import type { Db } from '../storage';
import {
  countNotes,
  deleteNoteRow,
  getNote,
  insertNote,
  listNotes,
  nextNoteSort,
  updateNoteRow,
} from '../storage/rooms';

// The file operations the write uses, so a test can watch them.
export interface FileOps {
  lstat(path: string): Stats | null;
  /** is this a folder, following a link or junction to it? */
  isFolder?(path: string): boolean;
  read(path: string): string;
  writeAtomic(path: string, text: string): void;
}

export const realFileOps: FileOps = {
  lstat: (path) => {
    try {
      return lstatSync(path);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
  },
  isFolder: (path) => {
    try {
      return statSync(path).isDirectory();
    } catch {
      return false;
    }
  },
  read: (path) => readFileSync(path, 'utf8'),
  writeAtomic: (path, text) => {
    const temp = `${path}.crew-${randomUUID().slice(0, 8)}.tmp`;
    try {
      writeFileSync(temp, text, { encoding: 'utf8', flag: 'wx' });
      renameSync(temp, path);
    } catch (error) {
      try {
        rmSync(temp, { force: true });
      } catch {
        // the temp file is ours; leaving it is harmless
      }
      throw error;
    }
  },
};

/** CLAUDE.md files bigger than this are not touched (a real one is a few KB) */
export const MAX_CLAUDE_MD_BYTES = 1_000_000;

export interface NotesServiceOptions {
  db: Db;
  getRoom: (roomId: string) => Room | null;
  onChanged: (roomId: string, notes: PinnedNote[]) => void;
  files?: FileOps;
  now?: () => number;
  newId?: () => string;
}

export class NotesService {
  private readonly files: FileOps;
  private readonly now: () => number;
  private readonly newId: () => string;

  constructor(private readonly options: NotesServiceOptions) {
    this.files = options.files ?? realFileOps;
    this.now = options.now ?? Date.now;
    this.newId = options.newId ?? randomUUID;
  }

  list(roomId?: string): PinnedNote[] {
    try {
      return listNotes(this.options.db, roomId);
    } catch (error) {
      logError('could not list notes:', error);
      return [];
    }
  }

  private changed(roomId: string): void {
    this.options.onChanged(roomId, this.list(roomId));
  }

  save(input: NoteInput): NoteResult {
    const room = this.options.getRoom(input.roomId);
    if (!room) return { ok: false, error: 'That room is gone.' };
    try {
      if (input.id !== undefined) {
        const existing = getNote(this.options.db, input.id);
        if (!existing || existing.roomId !== input.roomId) {
          return { ok: false, error: 'That note is gone.' };
        }
        const patch: { text?: string; pinned?: boolean } = {};
        if (input.text !== undefined) {
          const cleaned = cleanNoteText(input.text);
          if (!cleaned.ok) return cleaned;
          patch.text = cleaned.text;
        }
        if (typeof input.pinned === 'boolean') patch.pinned = input.pinned;
        updateNoteRow(this.options.db, input.id, patch, this.now());
        this.changed(input.roomId);
        return { ok: true, note: getNote(this.options.db, input.id)! };
      }
      const cleaned = cleanNoteText(input.text ?? '');
      if (!cleaned.ok) return cleaned;
      if (countNotes(this.options.db, input.roomId) >= MAX_NOTES_PER_ROOM) {
        return { ok: false, error: `A room can hold ${MAX_NOTES_PER_ROOM} notes.` };
      }
      const now = this.now();
      const note: PinnedNote = {
        id: this.newId(),
        roomId: input.roomId,
        text: cleaned.text,
        pinned: input.pinned ?? true,
        sort: nextNoteSort(this.options.db, input.roomId),
        createdAt: now,
        updatedAt: now,
      };
      insertNote(this.options.db, note);
      this.changed(input.roomId);
      return { ok: true, note };
    } catch (error) {
      logError('could not save the note:', error);
      return { ok: false, error: 'Could not save the note.' };
    }
  }

  delete(roomId: string, noteId: string): SimpleResult {
    try {
      const existing = getNote(this.options.db, noteId);
      if (!existing || existing.roomId !== roomId)
        return { ok: false, error: 'That note is gone.' };
      deleteNoteRow(this.options.db, noteId);
      this.changed(roomId);
      return { ok: true };
    } catch (error) {
      logError('could not delete the note:', error);
      return { ok: false, error: 'Could not delete the note.' };
    }
  }

  addMany(roomId: string, texts: readonly string[]): number {
    let added = 0;
    for (const text of texts) if (this.save({ roomId, text }).ok) added++;
    return added;
  }

  private claudePath(room: Room): string {
    return join(room.folder, CLAUDE_MD);
  }

  private readExisting(
    path: string,
  ): { ok: true; text: string | null; modifiedAt: number | null } | { ok: false; error: string } {
    let stat: Stats | null;
    try {
      stat = this.files.lstat(path);
    } catch {
      return { ok: false, error: 'Crew could not look at CLAUDE.md.' };
    }
    if (stat === null) return { ok: true, text: null, modifiedAt: null };
    if (stat.isSymbolicLink()) {
      return { ok: false, error: 'CLAUDE.md is a link. Crew does not write through links.' };
    }
    if (!stat.isFile()) return { ok: false, error: 'CLAUDE.md is not a file.' };
    if (stat.size > MAX_CLAUDE_MD_BYTES) {
      return { ok: false, error: 'CLAUDE.md is too big for Crew to edit safely.' };
    }
    try {
      return { ok: true, text: this.files.read(path), modifiedAt: stat.mtimeMs };
    } catch {
      return { ok: false, error: 'Crew could not read CLAUDE.md.' };
    }
  }

  // What writing would change. Reads the file; writes nothing.
  previewClaudeMd(roomId: string): ClaudeMdPreview {
    const room = this.options.getRoom(roomId);
    if (!room) return { ok: false, error: 'That room is gone.' };
    const path = this.claudePath(room);
    const existing = this.readExisting(path);
    if (!existing.ok) return existing;
    const texts = pinnedTexts(this.list(roomId));
    const plan = planClaudeMd(existing.text, texts);
    if (!plan.ok) return plan;
    return {
      ok: true,
      path,
      exists: existing.text !== null,
      created: plan.created,
      changed: plan.changed,
      diff: plan.diff,
      summary: plan.summary,
      fingerprint: plan.fingerprint,
      noteCount: texts.length,
      modifiedAt: existing.modifiedAt,
    };
  }

  writeClaudeMd(roomId: string, fingerprint: unknown): WriteClaudeMdResult {
    if (typeof fingerprint !== 'string' || fingerprint === '') {
      return { ok: false, error: 'Review the change first.' };
    }
    const room = this.options.getRoom(roomId);
    if (!room) return { ok: false, error: 'That room is gone.' };
    const path = this.claudePath(room);
    if (!this.isFolder(room.folder)) {
      return { ok: false, error: 'The project folder is not there any more.' };
    }
    const existing = this.readExisting(path);
    if (!existing.ok) return existing;
    const plan = planClaudeMd(existing.text, pinnedTexts(this.list(roomId)));
    if (!plan.ok) return plan;
    if (plan.fingerprint !== fingerprint) {
      return {
        ok: false,
        error: 'CLAUDE.md or the notes changed since you looked. Review the new change.',
      };
    }
    if (!plan.changed) return { ok: true, path, wrote: false };
    try {
      this.files.writeAtomic(path, plan.after);
    } catch (error) {
      logError('could not write CLAUDE.md:', error);
      return { ok: false, error: 'Crew could not write CLAUDE.md. Nothing was changed.' };
    }
    log('CLAUDE.md written for a room');
    return { ok: true, path, wrote: true };
  }

  private isFolder(path: string): boolean {
    try {
      if (this.files.isFolder) return this.files.isFolder(path);
      return this.files.lstat(path)?.isDirectory() === true;
    } catch {
      return false;
    }
  }

  writeInitialClaudeMd(room: Room): WriteClaudeMdResult {
    const preview = this.previewClaudeMd(room.id);
    if (!preview.ok) return preview;
    return this.writeClaudeMd(room.id, preview.fingerprint);
  }
}
