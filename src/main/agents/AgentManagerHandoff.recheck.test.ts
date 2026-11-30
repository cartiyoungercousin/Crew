import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AgentConfig } from '@shared/agent';
import { SESSION_PAUSED_NOTE, type SessionHolder } from '@shared/sessionHandoff';
import { openBetterSqlite } from '../storage/betterSqliteDriver';
import { runMigrations } from '../storage/migrations';
import { setSessionId } from '../storage/agents';
import type { Db } from '../storage';
import type { AgentAdapter, EmitEvent } from './AgentAdapter';
import { AgentManager } from './AgentManager';
import { ManualScheduler } from './Scheduler';
import { UsageMeter } from './UsageMeter';
import { mintTicket } from './tickets';

let db: Db;
let root: string;
let holder: SessionHolder;
let manager: AgentManager;
let agentId: string;
let adapter: AgentAdapter & { send: ReturnType<typeof vi.fn> };
let emit: EmitEvent;
let finishSnapshot: () => void;

beforeEach(() => {
  db = openBetterSqlite(':memory:');
  runMigrations(db);
  root = mkdtempSync(join(tmpdir(), 'crew-recheck-'));
  holder = { state: 'free' };
  manager = new AgentManager({
    db,
    meter: new UsageMeter(),
    workspaceRoot: root,
    scheduler: new ManualScheduler(),
    onEvent: () => {},
    liveRegistry: { holderOf: () => holder },
    beforeTurn: {
      applies: () => true,
      run: () =>
        new Promise<void>((done) => {
          finishSnapshot = done;
        }),
    },
    adapterFactory: (_config: AgentConfig, emitEvent: EmitEvent): AgentAdapter => {
      emit = emitEvent;
      adapter = {
        send: vi.fn(),
        approve: vi.fn(),
        stop: vi.fn(),
        dispose: vi.fn(),
      } as AgentAdapter & { send: ReturnType<typeof vi.fn> };
      return adapter;
    },
  });
  void emit;
  const made = manager.createAgent({
    name: 'Scout',
    role: 'Helper',
    color: '#2fbf71',
    voice: null,
    adapter: 'claude-cli',
    model: null,
    permissionProfile: 'read_only',
    workspacePath: root,
  });
  if (!made.ok) throw new Error(made.error);
  agentId = made.agent.config.id;
  setSessionId(db, agentId, 'sess-1');
});

afterEach(() => {
  manager.dispose();
  db.close();
  rmSync(root, { recursive: true, force: true });
});

describe('the last look before a turn is sent', () => {
  it('sends the turn when the session is still free after the restore point', async () => {
    expect(manager.startTurn(agentId, 'hello', mintTicket('send-message')).ok).toBe(true);
    await new Promise((r) => setTimeout(r, 0)); // the job starts on the next tick
    finishSnapshot();
    await new Promise((r) => setTimeout(r, 0));
    expect(adapter.send).toHaveBeenCalledTimes(1);
  });

  it('sends nothing when Claude took the session while the restore point was saved', async () => {
    expect(manager.startTurn(agentId, 'hello', mintTicket('send-message')).ok).toBe(true);
    holder = { state: 'live', status: 'idle', pid: 7 };
    await new Promise((r) => setTimeout(r, 0));
    finishSnapshot();
    await new Promise((r) => setTimeout(r, 0));
    expect(adapter.send).not.toHaveBeenCalled();
    const state = manager.get(agentId)!;
    expect(state.busy).toBe(false);
    expect(state.messages.filter((m) => m.text === SESSION_PAUSED_NOTE)).toHaveLength(1);
  });
});
