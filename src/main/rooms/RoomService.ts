import { randomUUID } from 'node:crypto';
import type { RoomGoalResult, SimpleResult } from '@shared/ipc';
import {
  NO_GOAL,
  cleanRoomGoalInput,
  parseRoomGoal,
  roomGoalKey,
  serializeRoomGoal,
  type RoomGoal,
} from '@shared/roomGoal';
import {
  MAX_ROOMS,
  MAX_ROOM_NAME,
  findRoomForFolder,
  folderName,
  groupAgentsIntoRooms,
  type Room,
} from '@shared/rooms';
import { comparablePath } from '@shared/paths';
import { log, logError } from '../log';
import type { Db } from '../storage';
import { getSetting, setSetting } from '../storage/agents';
import {
  agentsWithoutRoom,
  countRooms,
  deleteRoomRow,
  getRoom,
  insertRoom,
  listRooms,
  nextRoomSort,
  renameRoomRow,
  setAgentRoom,
  setRoomGit,
} from '../storage/rooms';

export interface RoomServiceOptions {
  db: Db;
  onChanged: (rooms: Room[]) => void;
  agentCount: (roomId: string) => number;
  now?: () => number;
  newId?: () => string;
}

export type OpenFolderResult =
  { ok: true; room: Room; existed: boolean } | { ok: false; error: string };

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]/;

export function cleanRoomName(
  value: unknown,
): { ok: true; name: string } | { ok: false; error: string } {
  if (typeof value !== 'string' || value.trim() === '') {
    return { ok: false, error: 'Give the room a name.' };
  }
  const name = value.trim().replace(/\s+/g, ' ');
  if (name.length > MAX_ROOM_NAME) {
    return { ok: false, error: `The name can be at most ${MAX_ROOM_NAME} characters.` };
  }
  if (CONTROL.test(name)) return { ok: false, error: 'The name has invalid characters.' };
  return { ok: true, name };
}

export class RoomService {
  private readonly now: () => number;
  private readonly newId: () => string;

  constructor(private readonly options: RoomServiceOptions) {
    this.now = options.now ?? Date.now;
    this.newId = options.newId ?? randomUUID;
  }

  list(): Room[] {
    try {
      const rooms = listRooms(this.options.db);
      const goals = this.goalRows();
      return rooms.map((room) => {
        const g = goals.get(room.id);
        return g ? { ...room, goal: g.goal, dailyBudget: g.dailyBudget } : room;
      });
    } catch (error) {
      logError('could not list rooms:', error);
      return [];
    }
  }

  private goalRows(): Map<string, RoomGoal> {
    const out = new Map<string, RoomGoal>();
    const prefix = roomGoalKey('');
    for (const row of this.options.db.all<{ key: string; value: string }>(
      'SELECT key, value FROM settings WHERE key LIKE ?',
      [`${prefix}%`],
    )) {
      const g = parseRoomGoal(row.value);
      if (g !== NO_GOAL) out.set(row.key.slice(prefix.length), g);
    }
    return out;
  }

  /** the goal and daily budget of a room (nothing set reads as nulls) */
  getGoal(id: string): RoomGoal {
    try {
      return parseRoomGoal(getSetting(this.options.db, roomGoalKey(id)));
    } catch {
      return NO_GOAL;
    }
  }

  setGoal(id: string, raw: unknown): RoomGoalResult {
    if (!this.has(id)) return { ok: false, error: 'That room is gone.' };
    const cleaned = cleanRoomGoalInput(raw);
    if (!cleaned.ok) return cleaned;
    try {
      setSetting(this.options.db, roomGoalKey(id), serializeRoomGoal(cleaned.value));
      this.changed();
      return { ok: true, goal: cleaned.value };
    } catch (error) {
      logError('could not save the room goal:', error);
      return { ok: false, error: 'Could not save the goal.' };
    }
  }

  get(id: string): Room | null {
    try {
      const room = getRoom(this.options.db, id);
      if (!room) return null;
      const g = this.getGoal(id);
      return g === NO_GOAL ? room : { ...room, goal: g.goal, dailyBudget: g.dailyBudget };
    } catch {
      return null;
    }
  }

  has(id: string): boolean {
    return this.get(id) !== null;
  }

  private changed(): void {
    this.options.onChanged(this.list());
  }

  private uniqueName(base: string, rooms: readonly Room[]): string {
    const taken = new Set(rooms.map((r) => r.name.toLowerCase()));
    if (!taken.has(base.toLowerCase())) return base;
    for (let n = 2; n < 1000; n++) {
      const candidate = `${base} ${n}`;
      if (!taken.has(candidate.toLowerCase())) return candidate;
    }
    return base;
  }

  createRoom(input: {
    name: string;
    folder: string;
    git: boolean;
    template: string;
  }): { ok: true; room: Room; existed: boolean } | { ok: false; error: string } {
    const named = cleanRoomName(input.name);
    if (!named.ok) return named;
    const rooms = this.list();
    const same = rooms.find((r) => comparablePath(r.folder) === comparablePath(input.folder));
    if (same) return { ok: true, room: same, existed: true };
    if (rooms.length >= MAX_ROOMS) {
      return {
        ok: false,
        error: `Crew keeps up to ${MAX_ROOMS} rooms. Remove one you do not use.`,
      };
    }
    try {
      const room: Room = {
        id: this.newId(),
        name: this.uniqueName(named.name, rooms),
        folder: input.folder,
        createdAt: this.now(),
        git: input.git,
        template: input.template,
        sort: nextRoomSort(this.options.db),
      };
      insertRoom(this.options.db, room);
      log(`room created: ${room.name}`);
      this.changed();
      return { ok: true, room, existed: false };
    } catch (error) {
      logError('could not create the room:', error);
      return { ok: false, error: 'Could not save the room.' };
    }
  }

  openFolder(folder: string, git: boolean): OpenFolderResult {
    return this.createRoom({ name: folderName(folder), folder, git, template: 'blank' });
  }

  rename(id: string, value: unknown): SimpleResult {
    const named = cleanRoomName(value);
    if (!named.ok) return named;
    if (!this.has(id)) return { ok: false, error: 'That room is gone.' };
    try {
      renameRoomRow(this.options.db, id, named.name);
      this.changed();
      return { ok: true };
    } catch (error) {
      logError('could not rename the room:', error);
      return { ok: false, error: 'Could not rename the room.' };
    }
  }

  setGit(id: string, git: boolean): void {
    try {
      setRoomGit(this.options.db, id, git);
      this.changed();
    } catch (error) {
      logError('could not update the room:', error);
    }
  }

  remove(id: string): SimpleResult {
    if (!this.has(id)) return { ok: false, error: 'That room is gone.' };
    if (this.options.agentCount(id) > 0) {
      return { ok: false, error: 'This room still has agents. Remove them first.' };
    }
    try {
      deleteRoomRow(this.options.db, id);
      setSetting(this.options.db, roomGoalKey(id), null); // the goal goes with the room
      log('room removed');
      this.changed();
      return { ok: true };
    } catch (error) {
      logError('could not remove the room:', error);
      return { ok: false, error: 'Could not remove the room.' };
    }
  }

  resolveFor(config: {
    adapter: string;
    workspacePath: string;
    worktreeOf?: string | null;
  }): string | null {
    try {
      const looked = this.lookUp(config);
      if (!looked) return null;
      if (looked.found) return looked.found.id;
      const planned = looked.planned;
      const made = this.createRoom({
        name: planned.name,
        folder: planned.folder,
        git: planned.git,
        template: 'blank',
      });
      return made.ok ? made.room.id : null;
    } catch (error) {
      logError('could not find a room for an agent:', error);
      return null;
    }
  }

  /** The room this agent would join if it exists already (nothing is made) */
  peekFor(config: {
    adapter: string;
    workspacePath: string;
    worktreeOf?: string | null;
  }): string | null {
    try {
      return this.lookUp(config)?.found?.id ?? null;
    } catch {
      return null;
    }
  }

  private lookUp(config: { adapter: string; workspacePath: string; worktreeOf?: string | null }): {
    planned: NonNullable<ReturnType<typeof groupAgentsIntoRooms>[number]>;
    found: Room | undefined;
  } | null {
    const planned = groupAgentsIntoRooms([
      {
        id: 'x',
        adapter: config.adapter,
        workspace: config.workspacePath,
        worktreeOf: config.worktreeOf ?? null,
      },
    ])[0];
    if (!planned) return null;
    const rooms = this.list();
    const found = planned.practice
      ? rooms.find((r) => comparablePath(r.folder) === comparablePath(planned.folder))
      : findRoomForFolder(rooms, planned.folder);
    return { planned, found };
  }

  // At start: a saved agent with no room (its room was removed, or an old row) goes to the room of
  // its folder.
  assignOrphans(): number {
    let moved = 0;
    try {
      for (const orphan of agentsWithoutRoom(this.options.db)) {
        const roomId = this.resolveFor({
          adapter: orphan.adapter,
          workspacePath: orphan.workspace,
          worktreeOf: orphan.worktreeOf,
        });
        if (roomId) {
          setAgentRoom(this.options.db, orphan.id, roomId);
          moved++;
        }
      }
    } catch (error) {
      logError('could not assign agents to rooms:', error);
    }
    if (moved > 0) this.changed();
    return moved;
  }

  count(): number {
    try {
      return countRooms(this.options.db);
    } catch {
      return 0;
    }
  }
}
