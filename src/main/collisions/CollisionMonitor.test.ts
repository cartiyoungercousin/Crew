import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CollisionState } from '@shared/collisions';
import type { AgentEvent } from '@shared/events';
import { CollisionMonitor, type MonitorAgent } from './CollisionMonitor';

const REPO = '/work/app';
const agents = new Map<string, MonitorAgent>();
let states: CollisionState[];
let stopped: string[];
let now: number;
let monitor: CollisionMonitor;

const fileWrite = (agentId: string, path: string, ts: number): AgentEvent => ({
  type: 'file_write',
  agentId,
  turnId: 't',
  seq: 1,
  ts,
  payload: { path },
});

beforeEach(() => {
  agents.clear();
  agents.set('a', { workspacePath: '/work/app.crew/a', worktreeOf: REPO });
  agents.set('b', { workspacePath: '/work/app.crew/b', worktreeOf: REPO });
  agents.set('c', { workspacePath: '/work/plain' });
  states = [];
  stopped = [];
  now = 10_000;
  monitor = new CollisionMonitor({
    getAgent: (id) => agents.get(id),
    onChanged: (s) => states.push(s),
    stopAgent: (id) => void stopped.push(id),
    now: () => now,
    platform: 'linux',
  });
});

const collide = () => {
  monitor.handleEvent(fileWrite('a', 'src/x.ts', 1000));
  monitor.handleEvent(fileWrite('b', '/work/app.crew/b/src/x.ts', 2000)); // relative and absolute both work
  return monitor.list().collisions[0]!;
};

describe('CollisionMonitor', () => {
  it('turns file_write events of two worktrees into one broadcast', () => {
    monitor.handleEvent(fileWrite('a', 'src/x.ts', 1000));
    expect(states).toEqual([]);
    monitor.handleEvent(fileWrite('b', 'src/x.ts', 2000));
    expect(states).toHaveLength(1);
    expect(states[0]?.collisions).toEqual([
      expect.objectContaining({ file: 'src/x.ts', agents: ['a', 'b'] }),
    ]);
    // more writes: no more broadcasts
    monitor.handleEvent(fileWrite('a', 'src/x.ts', 3000));
    monitor.handleEvent(fileWrite('b', 'src/x.ts', 3100));
    expect(states).toHaveLength(1);
  });

  it('ignores every other event type, unknown agents and empty paths', () => {
    monitor.handleEvent({ ...fileWrite('a', 'x', 1), type: 'file_read' } as AgentEvent);
    monitor.handleEvent(fileWrite('ghost', 'src/x.ts', 1));
    monitor.handleEvent(fileWrite('a', '', 1));
    monitor.handleEvent(fileWrite('b', 'src/x.ts', 2));
    expect(states).toEqual([]);
  });

  it('plain folders collide on the same absolute file', () => {
    agents.set('d', { workspacePath: '/work/plain' });
    monitor.handleEvent(fileWrite('c', 'notes.md', 1000));
    monitor.handleEvent(fileWrite('d', '/work/plain/notes.md', 1500));
    expect(monitor.list().collisions).toHaveLength(1);
    expect(monitor.list().collisions[0]?.file).toBe('/work/plain/notes.md');
  });

  it('files seen by the folder watcher count too', () => {
    monitor.noteWrite('a', '/work/app.crew/a/lib/y.ts');
    now += 5;
    monitor.noteWrite('b', '/work/app.crew/b/lib/y.ts');
    expect(monitor.list().collisions).toHaveLength(1);
    monitor.noteWrite('nobody', '/x');
  });

  it('dismiss removes it from the list and broadcasts; a second dismiss reports it is gone', () => {
    const { id } = collide();
    states.length = 0;
    expect(monitor.dismiss(id)).toEqual({ ok: true });
    expect(states.at(-1)?.collisions).toEqual([]);
    expect(monitor.dismiss(id)).toMatchObject({ ok: false });
  });

  it('pauseAgent stops exactly that agent, resolves the collision and starts nothing', () => {
    const { id } = collide();
    expect(monitor.pauseAgent(id, 'c')).toMatchObject({ ok: false }); // not part of it
    expect(stopped).toEqual([]);
    expect(monitor.pauseAgent(id, 'b')).toEqual({ ok: true });
    expect(stopped).toEqual(['b']);
    expect(monitor.list().collisions).toEqual([]);
    expect(monitor.pauseAgent(id, 'b')).toMatchObject({ ok: false });
    expect(stopped).toEqual(['b']);
  });

  it('handFileTo records the choice only: nothing is stopped, started or sent', () => {
    const collision = collide();
    expect(monitor.handFileTo(collision.id, 'c')).toMatchObject({ ok: false });
    expect(monitor.handFileTo(collision.id, 'a')).toEqual({ ok: true });
    expect(stopped).toEqual([]);
    expect(monitor.list()).toEqual({
      collisions: [],
      choices: [{ collisionId: collision.id, file: 'src/x.ts', agentId: 'a', ts: now }],
    });
    expect(states.at(-1)?.choices).toHaveLength(1);
    expect(monitor.handFileTo(collision.id, 'a')).toMatchObject({ ok: false });
  });

  it('removing an agent drops its collisions', () => {
    collide();
    states.length = 0;
    monitor.agentsChanged(['a', 'c']);
    expect(monitor.list().collisions).toEqual([]);
    expect(states.at(-1)?.collisions).toEqual([]);
  });

  it('expired collisions disappear on the next event', () => {
    collide();
    now += 31 * 60 * 1000;
    expect(monitor.list().collisions).toEqual([]);
  });

  it('looks up the worktree root once for monorepo subfolders', async () => {
    const lookup = vi.fn(() => Promise.resolve('/work/app.crew/a'));
    agents.set('a', { workspacePath: '/work/app.crew/a/packages/web', worktreeOf: REPO });
    const m = new CollisionMonitor({
      getAgent: (id) => agents.get(id),
      onChanged: () => {},
      stopAgent: () => {},
      worktreeRootOf: lookup,
      now: () => now,
      platform: 'linux',
    });
    m.handleEvent(fileWrite('a', 'index.ts', 1));
    m.handleEvent(fileWrite('a', 'index.ts', 2));
    await Promise.resolve();
    await Promise.resolve();
    m.handleEvent(fileWrite('a', 'index.ts', 3));
    expect(lookup).toHaveBeenCalledTimes(1);
  });
});
