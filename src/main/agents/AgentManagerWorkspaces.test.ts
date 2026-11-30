// Isolated workspaces in createAgentIsolated, and the pre-turn snapshot hook in startTurn

import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AgentConfig } from '@shared/agent';
import type { RawAgentEvent } from '@shared/events';
import type { IsolatedWorkspace } from '../git/worktrees';
import { getSessionId, listAgents, seedDefaultAgent, setSessionId } from '../storage/agents';
import { openBetterSqlite } from '../storage/betterSqliteDriver';
import { runMigrations } from '../storage/migrations';
import type { Db } from '../storage';
import type { AgentAdapter, EmitEvent } from './AgentAdapter';
import { AgentManager, type AgentManagerOptions } from './AgentManager';
import { UsageMeter } from './UsageMeter';
import { mintTicket } from './tickets';
// Real git and child processes are slow on Windows under a busy full-suite run; give these tests
// room
vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

let db: Db;
let root: string;
let meter: UsageMeter;
let manager: AgentManager;
let seeded: string;
let emitFor: (event: Omit<RawAgentEvent, 'agentId'>) => void;
const spy = { send: vi.fn(), approve: vi.fn(), stop: vi.fn(), dispose: vi.fn() };

function make(extra: Partial<AgentManagerOptions> = {}): AgentManager {
  return new AgentManager({
    db,
    meter,
    workspaceRoot: root,
    onEvent: () => {},
    ensureWorkspace: (path) => void mkdirSync(path, { recursive: true }),
    adapterFactory: (_config: AgentConfig, emit: EmitEvent): AgentAdapter => {
      emitFor = (event) => emit({ ...event, agentId: seeded } as RawAgentEvent);
      return spy;
    },
    ...extra,
  });
}

beforeEach(() => {
  Object.values(spy).forEach((fn) => fn.mockReset());
  db = openBetterSqlite(':memory:');
  runMigrations(db);
  root = mkdtempSync(join(tmpdir(), 'crew-ws-'));
  seeded = seedDefaultAgent(db, root)!.id;
  meter = new UsageMeter();
});
afterEach(() => {
  manager?.dispose();
  db.close();
  rmSync(root, { recursive: true, force: true });
});

const form = (extra: Record<string, unknown> = {}) => ({
  name: 'Mika',
  role: 'Builder',
  color: '#2fbf71',
  voice: null,
  adapter: 'claude-cli',
  model: null,
  permissionProfile: 'ask',
  workspacePath: join(root, 'project'),
  ...extra,
});

describe('createAgentIsolated', () => {
  it('gives a Claude Code agent on a git project its own worktree and stores where it came from', async () => {
    const isolate = vi.fn((): Promise<IsolatedWorkspace> =>
      Promise.resolve({
        kind: 'created',
        workspacePath: join(root, 'project.crew', 'mika'),
        repoRoot: join(root, 'project'),
        baseBranch: 'main',
        notice: 'Careful.',
      }),
    );
    manager = make({ isolate });
    const result = await manager.createAgentIsolated(form());
    expect(isolate).toHaveBeenCalledWith(join(root, 'project'), 'mika');
    if (!result.ok) throw new Error(result.error);
    expect(result.notice).toBe('Careful.');
    expect(result.agent.config).toMatchObject({
      workspacePath: join(root, 'project.crew', 'mika'),
      worktreeOf: join(root, 'project'),
      baseBranch: 'main',
    });
    // saved, and read back after a restart
    const stored = listAgents(db, root).find((a) => a.id === result.agent.config.id);
    expect(stored).toMatchObject({
      workspacePath: join(root, 'project.crew', 'mika'),
      worktreeOf: join(root, 'project'),
      baseBranch: 'main',
    });
  });

  it('picking the folder it already works in keeps its session and its link to the project', async () => {
    const copy = join(root, 'project.crew', 'mika');
    manager = make({
      isolate: () =>
        Promise.resolve({
          kind: 'created',
          workspacePath: copy,
          repoRoot: join(root, 'project'),
          baseBranch: 'main',
        }),
    });
    const made = await manager.createAgentIsolated(form());
    if (!made.ok) throw new Error(made.error);
    const id = made.agent.config.id;
    setSessionId(db, id, 'sess-1');
    expect(manager.updateAgent(id, { workspacePath: copy })).toMatchObject({
      ok: true,
      agent: { config: { workspacePath: copy, worktreeOf: join(root, 'project') } },
    });
    expect(listAgents(db, root).find((a) => a.id === id)).toMatchObject({ baseBranch: 'main' });
    expect(getSessionId(db, id)).toBe('sess-1');
  });

  it('isolate: false (or a non-git folder, or the mock engine) uses the folder itself', async () => {
    const isolate = vi.fn((): Promise<IsolatedWorkspace> => Promise.resolve({ kind: 'not-repo' }));
    manager = make({ isolate });
    const off = await manager.createAgentIsolated(form({ isolate: false }));
    expect(isolate).not.toHaveBeenCalled();
    expect(off).toMatchObject({ ok: true });
    expect(off.ok && off.agent.config.worktreeOf).toBeUndefined();

    const plain = await manager.createAgentIsolated(form({ name: 'Plain' }));
    expect(isolate).toHaveBeenCalledTimes(1);
    expect(plain.ok && plain.agent.config.workspacePath).toBe(join(root, 'project'));
    expect(plain.ok && plain.agent.config.worktreeOf).toBeUndefined();

    const mock = await manager.createAgentIsolated(
      form({ name: 'Mock', adapter: 'mock', workspacePath: undefined }),
    );
    expect(mock.ok).toBe(true);
    expect(isolate).toHaveBeenCalledTimes(1); // never asked for the mock agent
  });

  it('passes a skip notice on and still creates the agent in the folder', async () => {
    manager = make({
      isolate: () => Promise.resolve({ kind: 'skipped', notice: 'No commits yet.' }),
    });
    const result = await manager.createAgentIsolated(form());
    expect(result).toMatchObject({ ok: true, notice: 'No commits yet.' });
    expect(result.ok && result.agent.config.workspacePath).toBe(join(root, 'project'));
  });

  it('fails (and creates no agent) when the worktree cannot be made', async () => {
    manager = make({ isolate: () => Promise.resolve({ kind: 'failed', error: 'Git said no.' }) });
    const before = manager.list().length;
    expect(await manager.createAgentIsolated(form())).toEqual({ ok: false, error: 'Git said no.' });
    expect(manager.list()).toHaveLength(before);
  });

  it('checks the folder and the agent limit BEFORE creating anything on disk', async () => {
    const isolate = vi.fn((): Promise<IsolatedWorkspace> => Promise.resolve({ kind: 'not-repo' }));
    manager = make({
      isolate,
      workspaceRules: { tmpdir: [join(root, 'tmp')], userData: join(root, 'ud') },
    });
    expect(
      await manager.createAgentIsolated(form({ workspacePath: 'relative/dir' })),
    ).toMatchObject({ ok: false });
    expect(
      await manager.createAgentIsolated(form({ workspacePath: join(root, 'tmp', 'p') })),
    ).toMatchObject({ ok: false });
    expect(await manager.createAgentIsolated(form({ workspacePath: 'C:\\' }))).toMatchObject({
      ok: false,
    });
    for (let i = 0; i < 11; i++)
      await manager.createAgentIsolated(form({ name: `Agent ${i}`, isolate: false }));
    isolate.mockClear();
    expect(await manager.createAgentIsolated(form({ name: 'Thirteenth' }))).toMatchObject({
      ok: false,
      error: expect.stringMatching(/holds 12 agents/),
    });
    expect(isolate).not.toHaveBeenCalled(); // no worktree for an agent that cannot exist
  });

  it('validates the form (isolate must be a boolean) and never starts a turn', async () => {
    manager = make({ isolate: () => Promise.resolve({ kind: 'not-repo' }) });
    expect(await manager.createAgentIsolated(form({ isolate: 'yes' }))).toMatchObject({
      ok: false,
    });
    expect(await manager.createAgentIsolated(form())).toMatchObject({ ok: true });
    expect(spy.send).not.toHaveBeenCalled();
    expect(meter.snapshot()).toEqual({ userTurns: 0, appInitiatedCalls: 0 });
  });

  it('removing an agent keeps its worktree (nothing on disk is touched) and its link is gone with it', async () => {
    const worktree = join(root, 'project.crew', 'mika');
    mkdirSync(worktree, { recursive: true });
    manager = make({
      isolate: () =>
        Promise.resolve({
          kind: 'created',
          workspacePath: worktree,
          repoRoot: join(root, 'project'),
          baseBranch: 'main',
        }),
    });
    const created = await manager.createAgentIsolated(form());
    if (!created.ok) throw new Error(created.error);
    expect(manager.removeAgent(created.agent.config.id)).toEqual({ ok: true });
    const { existsSync } = await import('node:fs');
    expect(existsSync(worktree)).toBe(true);
    expect(listAgents(db, root).some((a) => a.worktreeOf !== undefined)).toBe(false);
  });
});

describe('the pre-turn hook (undo snapshots)', () => {
  const settle = () => new Promise((r) => setTimeout(r, 15));
  let order: string[];
  beforeEach(() => {
    order = [];
    spy.send.mockImplementation(() => void order.push('send'));
  });

  it('runs before send(): the turn is started and the message shown, send follows when the job settles', async () => {
    let finish: () => void = () => {};
    const run = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          order.push('hook');
          finish = resolve;
        }),
    );
    manager = make({ beforeTurn: { applies: () => true, run } });
    const result = manager.startTurn(seeded, 'hello', mintTicket('test'));
    expect(result.ok).toBe(true);
    await settle();
    expect(run).toHaveBeenCalledWith(
      expect.objectContaining({
        agentId: seeded,
        turnId: result.ok ? result.turnId : '',
        workspacePath: manager.get(seeded)!.config.workspacePath,
      }),
    );
    expect(spy.send).not.toHaveBeenCalled(); // still saving the restore point
    expect(manager.get(seeded)).toMatchObject({ busy: true });
    expect(manager.get(seeded)?.messages.at(-1)).toMatchObject({ role: 'user', text: 'hello' });
    expect(manager.startTurn(seeded, 'again', mintTicket('test'))).toMatchObject({ ok: false }); // busy

    finish();
    await settle();
    expect(order).toEqual(['hook', 'send']);
    expect(spy.send).toHaveBeenCalledTimes(1);
    expect(spy.send).toHaveBeenCalledWith({
      turnId: result.ok ? result.turnId : '',
      text: 'hello',
    });
  });

  it('a failing job is logged and the turn goes on', async () => {
    manager = make({
      beforeTurn: { applies: () => true, run: () => Promise.reject(new Error('disk full')) },
    });
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    manager.startTurn(seeded, 'go', mintTicket('test'));
    await settle();
    expect(spy.send).toHaveBeenCalledTimes(1);
    expect(errors).toHaveBeenCalled();
    errors.mockRestore();
  });

  it('a job that takes too long is aborted at the cap and the turn goes on', async () => {
    let signal: AbortSignal | undefined;
    manager = make({
      beforeTurn: {
        applies: () => true,
        capMs: 20,
        run: (info) => {
          signal = info.signal;
          return new Promise(() => {}); // never settles
        },
      },
    });
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    manager.startTurn(seeded, 'go', mintTicket('test'));
    expect(spy.send).not.toHaveBeenCalled();
    await new Promise((r) => setTimeout(r, 60));
    expect(signal?.aborted).toBe(true);
    expect(spy.send).toHaveBeenCalledTimes(1);
    errors.mockRestore();
  });

  it('Stop during the wait cancels the turn: send is never called, the agent is idle again', async () => {
    let signal: AbortSignal | undefined;
    let finish: () => void = () => {};
    manager = make({
      beforeTurn: {
        applies: () => true,
        run: (info) => {
          signal = info.signal;
          return new Promise<void>((resolve) => (finish = resolve));
        },
      },
    });
    manager.startTurn(seeded, 'go', mintTicket('test'));
    await settle();
    expect(manager.stop(seeded)).toEqual({ ok: true });
    expect(signal?.aborted).toBe(true);
    expect(manager.get(seeded)).toMatchObject({ busy: false });
    finish();
    await settle();
    expect(spy.send).not.toHaveBeenCalled();
    expect(spy.stop).not.toHaveBeenCalled(); // nothing was running to stop
    // and the user can send again afterwards
    manager.startTurn(seeded, 'again', mintTicket('test'));
    await settle();
    finish();
    await settle();
    expect(spy.send).toHaveBeenCalledTimes(1);
  });

  it('disposing the manager during the wait sends nothing', async () => {
    let finish: () => void = () => {};
    manager = make({
      beforeTurn: { applies: () => true, run: () => new Promise<void>((r) => (finish = r)) },
    });
    manager.startTurn(seeded, 'go', mintTicket('test'));
    await settle();
    manager.dispose();
    finish();
    await settle();
    expect(spy.send).not.toHaveBeenCalled();
  });

  it('agents the hook does not apply to (the mock engine) start synchronously', () => {
    const run = vi.fn(() => Promise.resolve());
    manager = make({ beforeTurn: { applies: () => false, run } });
    manager.startTurn(seeded, 'go', mintTicket('test'));
    expect(spy.send).toHaveBeenCalledTimes(1); // no await needed
    expect(run).not.toHaveBeenCalled();
  });

  it('events of a turn that is still waiting are not lost: they arrive once send() ran', async () => {
    let finish: () => void = () => {};
    manager = make({
      beforeTurn: { applies: () => true, run: () => new Promise<void>((r) => (finish = r)) },
    });
    const result = manager.startTurn(seeded, 'go', mintTicket('test'));
    const turnId = result.ok ? result.turnId : '';
    finish();
    await settle();
    emitFor({ type: 'thinking', turnId, payload: {} });
    emitFor({ type: 'turn_end', turnId, payload: { reason: 'done' } });
    expect(manager.get(seeded)).toMatchObject({ busy: false, visual: 'done' });
  });

  it('refuses to start a turn while a rewind is running in the folder', () => {
    manager = make({ isWorkspaceLocked: () => true });
    expect(manager.startTurn(seeded, 'go', mintTicket('test'))).toMatchObject({
      ok: false,
      error: expect.stringMatching(/rewind/),
    });
    expect(spy.send).not.toHaveBeenCalled();
  });

  it('a stray ticket with no hook configured behaves exactly as before', () => {
    manager = make();
    expect(manager.startTurn(seeded, 'go', undefined)).toMatchObject({ ok: false });
    expect(manager.startTurn(seeded, 'go', mintTicket('test'))).toMatchObject({ ok: true });
    expect(spy.send).toHaveBeenCalledTimes(1);
  });
});
