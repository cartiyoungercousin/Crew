import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openBetterSqlite } from '../storage/betterSqliteDriver';
import { runMigrations } from '../storage/migrations';
import type { Db } from '../storage/types';
import { RunRecorder } from '../runs/RunRecorder';
import { WrappedService } from './WrappedService';
import { DEV_HISTORY_KINDS, devBeans, devHistory, type DevAgent } from './devHistory';
import { seedWrappedHistory, wrappedDevEnv } from './wrappedDev';

const at = (d: number, h = 12) => new Date(2026, 10, d, h).getTime();
const NOW = at(25, 15);

const agents: DevAgent[] = [
  { id: 'a1', name: 'Scout', roomId: 'room-a', terminal: false },
  { id: 'a2', name: 'Pip', roomId: 'room-a', terminal: false },
  { id: 'a3', name: 'Bo', roomId: 'room-b', terminal: false },
  { id: 'ext-1', name: 'Terminal . api', roomId: null, terminal: true },
];

let db: Db;
beforeEach(() => {
  db = openBetterSqlite(':memory:');
  runMigrations(db);
});
afterEach(() => db.close());

describe('the dev gate', () => {
  it('is off in a packaged app and without the variable', () => {
    expect(wrappedDevEnv(true, { CREW_WRAPPED_DEV: '1' })).toBeNull();
    expect(wrappedDevEnv(false, {})).toBeNull();
    expect(wrappedDevEnv(false, { CREW_WRAPPED_DEV: '0' })).toBeNull();
  });

  it('when on, only chooses a path for the dialog and for the clipboard stand-in', () => {
    const env = wrappedDevEnv(false, {
      CREW_WRAPPED_DEV: '1',
      CREW_WRAPPED_DEV_SAVE: ' C:\\tmp\\card.png ',
      CREW_WRAPPED_DEV_COPY: 'C:\\tmp\\copy.png',
    })!;
    expect(env.savePath()).toBe('C:\\tmp\\card.png');
    expect(env.copyPath()).toBe('C:\\tmp\\copy.png');
    expect(
      wrappedDevEnv(false, { CREW_WRAPPED_DEV: '1', CREW_WRAPPED_DEV_SAVE: 'cancel' })!.savePath(),
    ).toBeNull();
    const bare = wrappedDevEnv(false, { CREW_WRAPPED_DEV: '1' })!;
    expect(bare.savePath()).toBeUndefined();
    expect(bare.copyPath()).toBeUndefined();
    expect(bare.allTokens()).toBeUndefined();
    const rich = { CREW_WRAPPED_DEV: '1', CREW_WRAPPED_DEV_TOKENS: '2.5e9' };
    expect(wrappedDevEnv(false, rich)!.allTokens()).toBe(2_500_000_000);
    expect(wrappedDevEnv(true, rich)).toBeNull();
  });
});

describe('the generated history', () => {
  it('is the same for the same inputs and different for another seed', () => {
    expect(devHistory('rich', agents, NOW)).toEqual(devHistory('rich', agents, NOW));
    expect(devHistory('rich', agents, NOW, 8)).not.toEqual(devHistory('rich', agents, NOW));
  });

  it('is believable: a rich month, a sparse two days, terminal turns with no tokens', () => {
    const rich = devHistory('rich', agents, NOW);
    expect(rich.length).toBeGreaterThan(120);
    expect(rich.length).toBeLessThan(400);
    expect(rich.every((t) => (t.endedAt ?? 0) <= NOW)).toBe(true);
    expect(rich.some((t) => t.usage)).toBe(true);
    const sparse = devHistory('sparse', agents, NOW);
    expect(sparse.length).toBeGreaterThan(0);
    expect(sparse.length).toBeLessThanOrEqual(5);
    const terminal = devHistory('terminal', agents, NOW);
    expect(terminal.length).toBeGreaterThan(50);
    expect(terminal.every((t) => t.terminal && !t.usage)).toBe(true);
    const huge = devHistory('huge', agents, NOW);
    const total = huge.reduce(
      (n, t) =>
        n + (t.usage ? t.usage.input + t.usage.output + t.usage.cacheRead + t.usage.cacheWrite : 0),
      0,
    );
    expect(total).toBeGreaterThan(1_000_000_000);
  });

  it('with no agent it makes nothing, and every kind is known', () => {
    expect(devHistory('rich', [], NOW)).toEqual([]);
    expect(DEV_HISTORY_KINDS).toEqual(['rich', 'sparse', 'terminal', 'huge', 'large']);
    expect(Object.keys(devBeans(devHistory('rich', agents, NOW))).length).toBeGreaterThan(10);
  });
});

describe('seeding a throwaway profile', () => {
  it('writes turns Wrapped can read, and a reseed replaces them instead of adding', () => {
    const first = seedWrappedHistory(db, 'rich', agents, NOW);
    const rec = new RunRecorder({ db, describe: () => null, now: () => NOW });
    const service = new WrappedService({
      runs: rec,
      db,
      roomLevels: () => ({}),
      now: () => NOW,
    });
    const rich = service.bundle();
    expect(rich.all.turns).toBe(first);
    expect(rich.all.agents).toBe(4);
    expect(rich.week.tokens?.total).toBeGreaterThan(0);
    expect(rich.all.beans).toBeGreaterThan(0);
    const second = seedWrappedHistory(db, 'sparse', agents, NOW);
    expect(second).toBeLessThan(first);
    expect(
      new WrappedService({ runs: rec, db, roomLevels: () => ({}), now: () => NOW }).bundle().all
        .turns,
    ).toBe(second);
  });
});
