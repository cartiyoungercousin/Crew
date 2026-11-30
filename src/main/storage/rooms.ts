import type { CharacterPreference, AgentTemplate } from '@shared/agentTemplates';
import { PERMISSION_PROFILES, type PermissionProfile } from '@shared/agent';
import type { PinnedNote } from '@shared/claudeMd';
import type { Room } from '@shared/rooms';
import type { Db } from './types';

interface RoomRow {
  id: string;
  name: string;
  folder: string;
  created_at: number;
  git: number;
  template: string;
  sort: number;
}

const ROOM_COLUMNS = 'id, name, folder, created_at, git, template, sort';

const toRoom = (r: RoomRow): Room => ({
  id: r.id,
  name: r.name,
  folder: r.folder,
  createdAt: r.created_at,
  git: r.git === 1,
  template: r.template,
  sort: r.sort,
});

export function listRooms(db: Db): Room[] {
  return db
    .all<RoomRow>(`SELECT ${ROOM_COLUMNS} FROM rooms ORDER BY sort, created_at, rowid`)
    .map(toRoom);
}

export function getRoom(db: Db, id: string): Room | null {
  const row = db.all<RoomRow>(`SELECT ${ROOM_COLUMNS} FROM rooms WHERE id = ?`, [id])[0];
  return row ? toRoom(row) : null;
}

export function countRooms(db: Db): number {
  return db.all<{ n: number }>('SELECT COUNT(*) AS n FROM rooms')[0]?.n ?? 0;
}

export function insertRoom(db: Db, room: Room): void {
  db.run(`INSERT INTO rooms (${ROOM_COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?)`, [
    room.id,
    room.name,
    room.folder,
    room.createdAt,
    room.git ? 1 : 0,
    room.template,
    room.sort,
  ]);
}

// The next free lobby position.
export function nextRoomSort(db: Db): number {
  return (db.all<{ m: number | null }>('SELECT MAX(sort) AS m FROM rooms')[0]?.m ?? -1) + 1;
}

export function renameRoomRow(db: Db, id: string, name: string): void {
  db.run('UPDATE rooms SET name = ? WHERE id = ?', [name, id]);
}

export function setRoomGit(db: Db, id: string, git: boolean): void {
  db.run('UPDATE rooms SET git = ? WHERE id = ?', [git ? 1 : 0, id]);
}

export function deleteRoomRow(db: Db, id: string): void {
  db.transaction(() => {
    db.run('DELETE FROM room_notes WHERE room_id = ?', [id]);
    db.run('UPDATE agents SET room_id = NULL WHERE room_id = ?', [id]);
    db.run('DELETE FROM rooms WHERE id = ?', [id]);
  });
}

export function setAgentRoom(db: Db, agentId: string, roomId: string | null): void {
  db.run('UPDATE agents SET room_id = ? WHERE id = ?', [roomId, agentId]);
}

export function agentsWithoutRoom(
  db: Db,
): { id: string; adapter: string; workspace: string; worktreeOf: string | null }[] {
  return db
    .all<{
      id: string;
      adapter: string;
      workspace_path: string | null;
      worktree_of: string | null;
    }>(
      "SELECT id, adapter, workspace_path, worktree_of FROM agents WHERE room_id IS NULL AND adapter <> 'external' AND workspace_path IS NOT NULL ORDER BY created_at, rowid",
    )
    .map((r) => ({
      id: r.id,
      adapter: r.adapter,
      workspace: r.workspace_path!,
      worktreeOf: r.worktree_of,
    }));
}

export function countAgentsInRoom(db: Db, roomId: string): number {
  return (
    db.all<{ n: number }>('SELECT COUNT(*) AS n FROM agents WHERE room_id = ?', [roomId])[0]?.n ?? 0
  );
}

interface NoteRow {
  id: string;
  room_id: string;
  text: string;
  pinned: number;
  sort: number;
  created_at: number;
  updated_at: number;
}

const NOTE_COLUMNS = 'id, room_id, text, pinned, sort, created_at, updated_at';

const toNote = (r: NoteRow): PinnedNote => ({
  id: r.id,
  roomId: r.room_id,
  text: r.text,
  pinned: r.pinned === 1,
  sort: r.sort,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

export function listNotes(db: Db, roomId?: string): PinnedNote[] {
  const rows =
    roomId === undefined
      ? db.all<NoteRow>(`SELECT ${NOTE_COLUMNS} FROM room_notes ORDER BY room_id, sort, created_at`)
      : db.all<NoteRow>(
          `SELECT ${NOTE_COLUMNS} FROM room_notes WHERE room_id = ? ORDER BY sort, created_at, rowid`,
          [roomId],
        );
  return rows.map(toNote);
}

export function getNote(db: Db, id: string): PinnedNote | null {
  const row = db.all<NoteRow>(`SELECT ${NOTE_COLUMNS} FROM room_notes WHERE id = ?`, [id])[0];
  return row ? toNote(row) : null;
}

export function countNotes(db: Db, roomId: string): number {
  return (
    db.all<{ n: number }>('SELECT COUNT(*) AS n FROM room_notes WHERE room_id = ?', [roomId])[0]
      ?.n ?? 0
  );
}

export function insertNote(db: Db, note: PinnedNote): void {
  db.run(`INSERT INTO room_notes (${NOTE_COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?)`, [
    note.id,
    note.roomId,
    note.text,
    note.pinned ? 1 : 0,
    note.sort,
    note.createdAt,
    note.updatedAt,
  ]);
}

export function updateNoteRow(
  db: Db,
  id: string,
  patch: { text?: string; pinned?: boolean },
  now: number,
): void {
  const sets: string[] = ['updated_at = ?'];
  const params: (string | number)[] = [now];
  if (patch.text !== undefined) {
    sets.push('text = ?');
    params.push(patch.text);
  }
  if (patch.pinned !== undefined) {
    sets.push('pinned = ?');
    params.push(patch.pinned ? 1 : 0);
  }
  db.run(`UPDATE room_notes SET ${sets.join(', ')} WHERE id = ?`, [...params, id]);
}

export function deleteNoteRow(db: Db, id: string): void {
  db.run('DELETE FROM room_notes WHERE id = ?', [id]);
}

export function nextNoteSort(db: Db, roomId: string): number {
  return (
    (db.all<{ m: number | null }>('SELECT MAX(sort) AS m FROM room_notes WHERE room_id = ?', [
      roomId,
    ])[0]?.m ?? -1) + 1
  );
}

interface TemplateRow {
  id: string;
  name: string;
  role: string;
  permission_profile: string;
  model: string | null;
  instructions: string;
  character: string;
}

const TEMPLATE_COLUMNS = 'id, name, role, permission_profile, model, instructions, character';

const toTemplate = (r: TemplateRow): AgentTemplate => ({
  id: r.id,
  name: r.name,
  role: r.role,
  // A corrupt value falls back to the strictest profile
  permissionProfile: PERMISSION_PROFILES.includes(r.permission_profile as PermissionProfile)
    ? (r.permission_profile as PermissionProfile)
    : 'read_only',
  model: r.model,
  instructions: r.instructions,
  character: (['any', 'anime', 'people', 'animals'].includes(r.character)
    ? r.character
    : 'any') as CharacterPreference,
  builtin: false,
});

export function listUserTemplates(db: Db): AgentTemplate[] {
  return db
    .all<TemplateRow>(`SELECT ${TEMPLATE_COLUMNS} FROM agent_templates ORDER BY created_at, rowid`)
    .map(toTemplate);
}

export function getUserTemplate(db: Db, id: string): AgentTemplate | null {
  const row = db.all<TemplateRow>(`SELECT ${TEMPLATE_COLUMNS} FROM agent_templates WHERE id = ?`, [
    id,
  ])[0];
  return row ? toTemplate(row) : null;
}

export function insertUserTemplate(db: Db, t: AgentTemplate, createdAt: number): void {
  db.run(
    `INSERT INTO agent_templates (${TEMPLATE_COLUMNS}, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [t.id, t.name, t.role, t.permissionProfile, t.model, t.instructions, t.character, createdAt],
  );
}

export function updateUserTemplate(db: Db, t: AgentTemplate): void {
  db.run(
    'UPDATE agent_templates SET name = ?, role = ?, permission_profile = ?, model = ?, instructions = ?, character = ? WHERE id = ?',
    [t.name, t.role, t.permissionProfile, t.model, t.instructions, t.character, t.id],
  );
}

export function deleteUserTemplate(db: Db, id: string): void {
  db.run('DELETE FROM agent_templates WHERE id = ?', [id]);
}

export function countUserTemplates(db: Db): number {
  return db.all<{ n: number }>('SELECT COUNT(*) AS n FROM agent_templates')[0]?.n ?? 0;
}
