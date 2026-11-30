import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Room } from '@shared/rooms';
import { openBetterSqlite } from '../storage/betterSqliteDriver';
import { runMigrations } from '../storage/migrations';
import { getSetting } from '../storage/agents';
import type { Db } from '../storage';
import { parseRoomGoalInput } from '../ipcValidation';
import { RoomService } from './RoomService';

let db: Db;
let broadcasts: Room[][];
beforeEach(() => {
  db = openBetterSqlite(':memory:');
  runMigrations(db);
  broadcasts = [];
});
afterEach(() => vi.restoreAllMocks());

const make = () =>
  new RoomService({ db, onChanged: (r) => broadcasts.push(r), agentCount: () => 0 });
const room = (rooms: RoomService, folder = '/p/a') => {
  const made = rooms.createRoom({ name: 'App', folder, git: false, template: 'blank' });
  if (!made.ok) throw new Error('no room');
  return made.room;
};

describe('room goal and budget', () => {
  it('sets, broadcasts on the room objects, and survives a restart', () => {
    const rooms = make();
    const r = room(rooms);
    expect(rooms.list()[0]?.goal).toBeUndefined();
    const res = rooms.setGoal(r.id, { goal: 'Ship checkout', dailyBudget: 500_000 });
    expect(res).toEqual({ ok: true, goal: { goal: 'Ship checkout', dailyBudget: 500_000 } });
    expect(broadcasts.at(-1)?.[0]).toMatchObject({ goal: 'Ship checkout', dailyBudget: 500_000 });
    const again = make();
    expect(again.list()[0]).toMatchObject({ goal: 'Ship checkout', dailyBudget: 500_000 });
    expect(again.get(r.id)).toMatchObject({ goal: 'Ship checkout' });
    expect(again.getGoal(r.id)).toEqual({ goal: 'Ship checkout', dailyBudget: 500_000 });
  });

  it('clears with nulls and leaves no row behind', () => {
    const rooms = make();
    const r = room(rooms);
    rooms.setGoal(r.id, { goal: 'x', dailyBudget: 5000 });
    rooms.setGoal(r.id, { goal: null, dailyBudget: null });
    expect(getSetting(db, `roomGoal:${r.id}`)).toBeNull();
    expect(rooms.list()[0]?.goal).toBeUndefined();
  });

  it('refuses bad input whole and keeps what was there', () => {
    const rooms = make();
    const r = room(rooms);
    rooms.setGoal(r.id, { goal: 'keep me', dailyBudget: 5000 });
    for (const bad of [
      { goal: 'x'.repeat(121), dailyBudget: 5000 },
      { goal: 'fine', dailyBudget: 3 },
      { goal: 'fine', dailyBudget: '500k' },
      { goal: 'fine', dailyBudget: 5000, other: true },
      'goal',
      null,
    ]) {
      expect(rooms.setGoal(r.id, bad).ok).toBe(false);
      expect(parseRoomGoalInput(bad).ok).toBe(false);
    }
    expect(rooms.getGoal(r.id)).toEqual({ goal: 'keep me', dailyBudget: 5000 });
    expect(rooms.setGoal('no-such-room', { goal: 'a', dailyBudget: null }).ok).toBe(false);
  });

  it('goes with the room when it is removed, and never touches another room', () => {
    const rooms = make();
    const a = room(rooms, '/p/a');
    const b = room(rooms, '/p/b');
    rooms.setGoal(a.id, { goal: 'A', dailyBudget: 5000 });
    rooms.setGoal(b.id, { goal: 'B', dailyBudget: null });
    expect(rooms.remove(a.id).ok).toBe(true);
    expect(getSetting(db, `roomGoal:${a.id}`)).toBeNull();
    expect(rooms.getGoal(b.id).goal).toBe('B');
  });

  it('a refused removal (the room has agents) keeps the goal', () => {
    const rooms = new RoomService({ db, onChanged: () => undefined, agentCount: () => 2 });
    const r = room(rooms);
    rooms.setGoal(r.id, { goal: 'stay', dailyBudget: null });
    expect(rooms.remove(r.id).ok).toBe(false);
    expect(rooms.getGoal(r.id).goal).toBe('stay');
  });
});

describe('the budget gates nothing', () => {
  it('no main-process code outside the room service and IPC reads the budget', async () => {
    const { readdirSync, readFileSync, statSync } = await import('node:fs');
    const { join } = await import('node:path');
    const root = join(__dirname, '..');
    const allowed = new Set(['RoomService.ts', 'ipc.ts', 'ipcValidation.ts']);
    const hits: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) walk(path);
        else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) && !allowed.has(name)) {
          if (/dailyBudget|budgetState|roomGoal/.test(readFileSync(path, 'utf8'))) hits.push(path);
        }
      }
    };
    walk(root);
    expect(hits).toEqual([]);
  });
});
