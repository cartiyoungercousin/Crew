import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AgentConfig } from '@shared/agent';
import type { AgentEvent, RawAgentEvent } from '@shared/events';
import type { HookDecision } from '@shared/hook';
import type { ExternalEventName, ExternalReply } from '@shared/external';
import type { HookHandler } from '../approvals/ApprovalServer';
import { setGuardEvaluator } from '../approvals/guard';
import type { AgentAdapter, EmitEvent } from '../agents/AgentAdapter';
import { AgentManager } from '../agents/AgentManager';
import { ManualScheduler } from '../agents/Scheduler';
import { UsageMeter } from '../agents/UsageMeter';
import { mintTicket, spendTicket } from '../agents/tickets';
import { ClaudeCodeCLIAdapter, type ApprovalSupport } from '../agents/cli/ClaudeCodeCLIAdapter';
import { createFakeSpawn } from '../agents/cli/fakeCli';
import { ExternalSessionManager } from '../external/ExternalSessionManager';
import { seedDefaultAgent } from '../storage/agents';
import { openBetterSqlite } from '../storage/betterSqliteDriver';
import { runMigrations } from '../storage/migrations';
import type { Db } from '../storage';
import { GuardService } from './GuardService';

let db: Db;
let guard: GuardService;

const WS = 'C:\\Users\\me\\projects\\app';

beforeEach(() => {
  db = openBetterSqlite(':memory:');
  runMigrations(db);
  guard = new GuardService({
    db,
    getAgent: () => ({ name: 'Scout', workspacePath: WS }),
    platform: 'win32',
    home: 'C:/Users/me',
    realpath: null,
  });
  setGuardEvaluator((request) => guard.evaluate(request));
});
afterEach(() => {
  setGuardEvaluator(null);
  db.close();
});

describe('an internal agent (the Claude Code adapter)', () => {
  const config: AgentConfig = {
    id: 'a1',
    name: 'Scout',
    role: 'r',
    color: '#4f8cff',
    voice: null,
    voiceMuted: false,
    workspacePath: WS,
    model: 'haiku',
    adapter: 'claude-cli',
    permissionProfile: 'ask',
  };
  let events: RawAgentEvent[];
  let handlers: Map<string, { turnId: string; handler: HookHandler }>;
  let rules: Set<string>;
  let adapter: ClaudeCodeCLIAdapter;

  beforeEach(() => {
    events = [];
    handlers = new Map();
    rules = new Set();
    const { spawn } = createFakeSpawn();
    const approvals: ApprovalSupport = {
      registerTurn: (agentId, turnId, handler) => {
        const entry = { turnId, handler };
        handlers.set(agentId, entry);
        return () => void handlers.delete(agentId);
      },
      url: 'http://127.0.0.1:4242/hook',
      token: 'tok',
      hookCommand: 'x',
      settingsDir: 'C:\\tmp',
      writeFile: () => {},
      removeFile: () => {},
      isAlwaysAllowed: (_workspace, key) => rules.has(key),
      addAlwaysAllow: (_workspace, key) => void rules.add(key),
    };
    adapter = new ClaudeCodeCLIAdapter(config, (e) => events.push(e), {
      getCliPath: () => 'claude',
      getSessionId: () => null,
      onSessionId: () => {},
      clearSessionId: () => {},
      spawn,
      killTree: () => {},
      ensureDir: () => {},
      approvals,
    });
    adapter.send({ turnId: 't1', text: 'go' });
  });

  const hook = (tool: string, input: Record<string, unknown>, id: string): Promise<HookDecision> =>
    handlers.get('a1')!.handler({
      hookInput: { tool_name: tool, tool_input: input, tool_use_id: id, session_id: 's' },
      signal: new AbortController().signal,
    });
  const ofType = <T extends RawAgentEvent['type']>(type: T) =>
    events.filter((e) => e.type === type) as Extract<RawAgentEvent, { type: T }>[];

  it('git push is denied with the rule’s reason, no card, and a guard_block event', async () => {
    const decision = await hook('Bash', { command: 'git push origin main' }, 'u1');
    expect(decision).toMatchObject({ decision: 'deny' });
    expect(decision.reason).toMatch(/git push is blocked/);
    expect(ofType('tool_request')).toHaveLength(0);
    expect(ofType('guard_block')).toEqual([
      expect.objectContaining({
        agentId: 'a1',
        turnId: 't1',
        payload: {
          ruleId: 'builtin:git-push',
          reason: decision.reason,
          tool: 'Bash',
          target: 'git push origin main',
        },
      }),
    ]);
  });

  it('a protected file is blocked or asked, and a rule can never be answered by a stored always-allow', async () => {
    rules.add('Edit');
    rules.add('Read');
    // block (secrets/**)
    const blocked = await hook(
      'Edit',
      { file_path: 'secrets\\db.txt', old_string: 'a', new_string: 'b' },
      'u1',
    );
    expect(blocked.decision).toBe('deny');
    expect(ofType('guard_block').at(-1)!.payload.ruleId).toBe('builtin:protect-secrets');
    // ask (.env*): the stored "always allow Edit" does NOT answer it, a card appears
    let answered: HookDecision | null = null;
    void hook('Edit', { file_path: '.env', old_string: 'a', new_string: 'b' }, 'u2').then(
      (d) => (answered = d),
    );
    await new Promise((r) => setImmediate(r));
    expect(answered).toBeNull();
    const card = ofType('tool_request').at(-1)!;
    expect(card.payload).toMatchObject({ tool: 'Edit', target: '.env' });
    expect(card.payload.dangerReason).toMatch(/passwords or API keys/);
    // and the user's click is what answers it
    adapter.approve(card.payload.requestId, 'allow_once');
    await new Promise((r) => setImmediate(r));
    expect(answered).toMatchObject({ decision: 'allow' });
  });

  it('without a guard rule the normal flow is unchanged (stored rule allows, otherwise a card)', async () => {
    rules.add('Edit');
    expect(
      await hook('Edit', { file_path: 'src\\a.ts', old_string: 'a', new_string: 'b' }, 'u1'),
    ).toMatchObject({
      decision: 'allow',
    });
    expect(ofType('guard_block')).toHaveLength(0);
    void hook('Write', { file_path: 'src\\b.ts', content: 'x' }, 'u2');
    await new Promise((r) => setImmediate(r));
    expect(ofType('tool_request').at(-1)!.payload.dangerReason).toBeUndefined();
  });

  it('a switched-off rule lets the request through to the normal flow (which still asks)', async () => {
    guard.toggle('builtin:git-push', false);
    void hook('Bash', { command: 'git push' }, 'u1');
    await new Promise((r) => setImmediate(r));
    expect(ofType('guard_block')).toHaveLength(0);
    expect(ofType('tool_request').at(-1)!.payload.target).toBe('git push');
  });

  it('a rule can only make a request stricter: nothing here ever auto-allows', async () => {
    // an Ask rule on a command that would be auto-allowed otherwise (a read inside the workspace)
    guard.save({ kind: 'protected_path', pattern: 'src/**', action: 'ask' });
    let answered: HookDecision | null = null;
    void hook('Read', { file_path: 'src\\a.ts' }, 'u1').then((d) => (answered = d));
    await new Promise((r) => setImmediate(r));
    expect(answered).toBeNull();
    expect(ofType('tool_request')).toHaveLength(1);
  });
});

describe('a terminal session (external)', () => {
  let manager: AgentManager;
  let external: ExternalSessionManager;
  let clock: ManualScheduler;
  let events: AgentEvent[];

  beforeEach(() => {
    clock = new ManualScheduler();
    events = [];
    manager = new AgentManager({
      db,
      meter: new UsageMeter(),
      workspaceRoot: '/ws',
      scheduler: clock,
      onEvent: (m) => events.push(m.event),
    });
    external = new ExternalSessionManager({
      host: manager,
      scheduler: clock,
      now: () => clock.now,
      getPermissionTimeoutMs: () => 120_000,
    });
  });
  afterEach(() => {
    external.dispose();
    manager.dispose();
  });

  const fire = (
    event: ExternalEventName,
    payload: Record<string, unknown> = {},
  ): Promise<ExternalReply> =>
    external.handle(
      { event, payload: { session_id: 's1', cwd: WS, ...payload } },
      new AbortController().signal,
    );
  const guardBlocks = () => events.filter((e) => e.type === 'guard_block');

  it('PreToolUse: a rule that would block or ask changes nothing for a terminal session', async () => {
    await fire('UserPromptSubmit', { prompt: 'p' });
    for (const command of ['git push', 'npm publish']) {
      const reply = await fire('PreToolUse', {
        tool_name: 'Bash',
        tool_use_id: command,
        tool_input: { command },
      });
      expect(reply).toEqual({ action: 'none' });
    }
    expect(guardBlocks()).toEqual([]);
    expect(manager.get('ext-s1')!.pendingApprovals).toEqual([]);
  });

  it('PermissionRequest: a rule never denies; its reason is shown on the card Claude asked for', async () => {
    await fire('UserPromptSubmit', { prompt: 'p' });
    void fire('PermissionRequest', {
      tool_name: 'Read',
      tool_input: { file_path: 'C:\\Users\\me\\.ssh\\id_rsa' },
    });
    await new Promise((r) => setImmediate(r));
    expect(guardBlocks()).toHaveLength(0);
    expect(manager.get('ext-s1')!.pendingApprovals).toHaveLength(1);

    void fire('PermissionRequest', { tool_name: 'Read', tool_input: { file_path: 'app\\.env' } });
    await new Promise((r) => setImmediate(r));
    const card = manager.get('ext-s1')!.pendingApprovals[1]!;
    expect(card.dangerReason).toMatch(/passwords or API keys/);
  });

  it('a request no rule matches is untouched', async () => {
    await fire('UserPromptSubmit', { prompt: 'p' });
    expect(
      await fire('PreToolUse', {
        tool_name: 'Bash',
        tool_use_id: 'b',
        tool_input: { command: 'npm test' },
      }),
    ).toEqual({ action: 'none' });
    expect(guardBlocks()).toHaveLength(0);
  });
});

describe('the turn budget in AgentManager.startTurn', () => {
  let meter: UsageMeter;
  let manager: AgentManager;
  let agentId: string;
  let emitFor: (event: Omit<RawAgentEvent, 'agentId'>) => void;
  const spy = { send: vi.fn(), approve: vi.fn(), stop: vi.fn(), dispose: vi.fn() };

  beforeEach(() => {
    Object.values(spy).forEach((fn) => fn.mockReset());
    agentId = seedDefaultAgent(db, '/ws')!.id;
    db.run("UPDATE agents SET workspace_path = ?, adapter = 'claude-cli' WHERE id = ?", [
      WS,
      agentId,
    ]);
    guard = new GuardService({
      db,
      getAgent: () => ({ name: 'Scout', workspacePath: WS }),
      platform: 'win32',
      realpath: null,
    });
    meter = new UsageMeter();
    manager = new AgentManager({
      db,
      meter,
      workspaceRoot: '/ws',
      onEvent: () => {},
      cli: { getCliPath: () => null },
      adapterFactory: (_c: AgentConfig, emit: EmitEvent): AgentAdapter => {
        emitFor = (event) => emit({ ...event, agentId } as RawAgentEvent);
        return spy;
      },
      turnGate: {
        check: (id) => guard.checkTurn(id),
        sessionReset: (id) => guard.resetSession(id),
      },
    });
  });
  afterEach(() => manager.dispose());

  const endTurn = () => {
    const turnId = manager.get(agentId)!.currentTurnId!;
    emitFor({ turnId, type: 'turn_end', payload: { reason: 'done' } });
  };

  it('with no budget (the default) turns start as before', () => {
    for (let i = 0; i < 3; i++) {
      expect(manager.startTurn(agentId, `t${i}`, mintTicket('test'))).toMatchObject({ ok: true });
      endTurn();
    }
    expect(spy.send).toHaveBeenCalledTimes(3);
  });

  it('refuses the turn that goes over the budget: friendly reason, no process, nothing counted', () => {
    guard.save({
      id: 'builtin:turn-budget',
      kind: 'turn_budget',
      pattern: '2/day',
      action: 'block',
      enabled: true,
    });
    expect(manager.startTurn(agentId, 'one', mintTicket('test'))).toMatchObject({ ok: true });
    endTurn();
    expect(manager.startTurn(agentId, 'two', mintTicket('test'))).toMatchObject({ ok: true });
    endTurn();
    expect(meter.snapshot()).toEqual({ userTurns: 2, appInitiatedCalls: 0 });

    const ticket = mintTicket('test');
    const refused = manager.startTurn(agentId, 'three', ticket);
    expect(refused.ok).toBe(false);
    expect(refused.ok ? '' : refused.error).toMatch(
      /Scout has used its turn budget \(2 turns today\)/,
    );
    // the attempt consumed the ticket, started no process and is NOT an app-initiated call
    expect(spendTicket(ticket)).toBe(false);
    expect(spy.send).toHaveBeenCalledTimes(2);
    expect(meter.snapshot()).toEqual({ userTurns: 2, appInitiatedCalls: 0 });
    expect(manager.get(agentId)!.busy).toBe(false);
    expect(manager.get(agentId)!.messages.filter((m) => m.role === 'user')).toHaveLength(2);
    // and the guard remembers it for the timeline
    expect(guard.recentBlocks(1)[0]).toMatchObject({
      agentId,
      tool: 'turn',
      ruleId: 'builtin:turn-budget',
    });
  });

  it('a refused attempt needed a real ticket first: a missing one is still the zero-AI refusal', () => {
    guard.save({
      id: 'builtin:turn-budget',
      kind: 'turn_budget',
      pattern: '0/day',
      action: 'block',
      enabled: true,
    });
    const result = manager.startTurn(agentId, 'x', null);
    expect(result).toMatchObject({ ok: false });
    expect(meter.snapshot().appInitiatedCalls).toBe(1); // the ticketless attempt IS counted, as always
    expect(guard.recentBlocks(5)).toHaveLength(0);
  });

  it('raising or switching off the budget lets turns start again; a new session restarts a session budget', () => {
    guard.save({
      id: 'builtin:turn-budget',
      kind: 'turn_budget',
      pattern: '1/day',
      action: 'block',
      enabled: true,
    });
    manager.startTurn(agentId, 'one', mintTicket('test'));
    endTurn();
    expect(manager.startTurn(agentId, 'two', mintTicket('test')).ok).toBe(false);
    guard.toggle('builtin:turn-budget', false);
    expect(manager.startTurn(agentId, 'two', mintTicket('test')).ok).toBe(true);
    endTurn();

    guard.toggle('builtin:turn-budget', false);
    guard.save({ kind: 'turn_budget', pattern: '1/session', action: 'block' });
    expect(manager.startTurn(agentId, 'three', mintTicket('test')).ok).toBe(false); // session began earlier
    expect(manager.newSession(agentId)).toEqual({ ok: true });
    expect(manager.startTurn(agentId, 'fresh', mintTicket('test')).ok).toBe(true);
  });

  it('the budget never refuses a stop or an approval: only the start of a turn', () => {
    guard.save({
      id: 'builtin:turn-budget',
      kind: 'turn_budget',
      pattern: '0/day',
      action: 'block',
      enabled: true,
    });
    expect(manager.stop(agentId)).toEqual({ ok: true });
    expect(manager.newSession(agentId)).toEqual({ ok: true });
  });
});
