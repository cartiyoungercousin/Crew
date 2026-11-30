import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BUILTIN_GUARD_RULES, type GuardRule } from '@shared/guard';
import type { AgentEvent } from '@shared/events';
import type { GuardRequest } from '../approvals/guard';
import { openBetterSqlite } from '../storage/betterSqliteDriver';
import { runMigrations } from '../storage/migrations';
import type { Db } from '../storage';
import { GuardService, realpathOfExisting } from './GuardService';

let db: Db;
let now: number;
let changes: GuardRule[][];
let service: GuardService;

const AGENT = { name: 'Scout', workspacePath: '/work/proj' };

function make(extra: Partial<ConstructorParameters<typeof GuardService>[0]> = {}): GuardService {
  return new GuardService({
    db,
    getAgent: (id) => (id === 'a1' ? AGENT : undefined),
    onRulesChanged: (rules) => changes.push(rules),
    now: () => now,
    platform: 'linux',
    home: '/home/me',
    realpath: null,
    ...extra,
  });
}

beforeEach(() => {
  db = openBetterSqlite(':memory:');
  runMigrations(db);
  now = new Date(2026, 10, 18, 12, 0, 0).getTime();
  changes = [];
  service = make();
});
afterEach(() => db.close());

const request = (over: Partial<GuardRequest> = {}): GuardRequest => ({
  source: 'internal',
  event: 'PreToolUse',
  agentId: 'a1',
  tool: 'Bash',
  toolInput: { command: 'ls' },
  kind: 'command',
  target: 'ls',
  workspace: '/work/proj',
  ...over,
});
const bash = (command: string) => request({ toolInput: { command }, target: command });

describe('the default rules', () => {
  it('ship turned on (except the turn budget), global and built-in', () => {
    const rules = service.list();
    expect(rules.map((r) => r.id)).toEqual(BUILTIN_GUARD_RULES.map((b) => b.id));
    expect(rules.every((r) => r.builtin && r.scope === 'global')).toBe(true);
    expect(rules.filter((r) => !r.enabled).map((r) => r.kind)).toEqual(['turn_budget']);
  });

  it('protect .env*, secrets/**, **/*.pem and **/id_rsa*, block git push, ask for publishing', () => {
    const byId = (id: string) => service.list().find((r) => r.id === id)!;
    expect(byId('builtin:protect-env')).toMatchObject({ pattern: '.env*', kind: 'protected_path' });
    expect(byId('builtin:protect-secrets').pattern).toBe('secrets/**');
    expect(byId('builtin:protect-pem').pattern).toBe('**/*.pem');
    expect(byId('builtin:protect-ssh-keys').pattern).toBe('**/id_rsa*');
    expect(byId('builtin:git-push')).toMatchObject({ pattern: 'git push', action: 'block' });
    expect(byId('builtin:publish-npm').action).toBe('ask');
    expect(service.evaluate(bash('git push origin main'))).toMatchObject({
      action: 'block',
      ruleId: 'builtin:git-push',
    });
    expect(service.evaluate(bash('npm publish')).action).toBe('ask');
    expect(service.evaluate(bash('npm test')).action).toBe('none');
  });

  it('check an agent and a terminal session alike (the request says which)', () => {
    expect(service.evaluate(request({ ...bash('git push'), source: 'external' })).action).toBe(
      'block',
    );
    expect(
      service.evaluate(request({ ...bash('git push'), event: 'PermissionRequest' })).action,
    ).toBe('block');
  });
});

describe('editing rules', () => {
  it('creates a rule, validates it and tells everyone', () => {
    const result = service.save({
      kind: 'blocked_command',
      pattern: 'terraform apply',
      action: 'ask',
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.rule).toMatchObject({
      builtin: false,
      enabled: true,
      scope: 'global',
      createdAt: now,
    });
    expect(result.rule.id).toMatch(/^rule-/);
    expect(service.list().at(-1)).toEqual(result.rule);
    expect(changes).toHaveLength(1);
    expect(service.evaluate(bash('terraform apply -auto-approve')).action).toBe('ask');
    expect(service.save({ kind: 'blocked_command', pattern: '', action: 'ask' })).toMatchObject({
      ok: false,
    });
    expect(service.save({ kind: 'blocked_command', pattern: 'x', action: 'allow' })).toMatchObject({
      ok: false,
    });
    expect(changes).toHaveLength(1);
  });

  it('a rule for one project only applies in it', () => {
    service.save({
      kind: 'protected_path',
      pattern: 'notes/**',
      action: 'block',
      scope: '/work/proj',
    });
    const read = (workspace: string) =>
      make({ getAgent: () => ({ name: 'Scout', workspacePath: workspace }) }).evaluate(
        request({
          tool: 'Read',
          toolInput: { file_path: 'notes/a.md' },
          kind: 'read',
          target: 'notes/a.md',
          workspace,
        }),
      );
    expect(read('/work/proj').action).toBe('block');
    expect(read('/work/other').action).toBe('none');
  });

  it('an isolated copy follows the rules of the project it was made from', () => {
    service.save({
      kind: 'blocked_command',
      pattern: 'make deploy',
      action: 'block',
      scope: '/work/proj',
    });
    const withCopy = make({
      getAgent: () => ({
        name: 'Scout',
        workspacePath: '/work/proj.crew/scout',
        worktreeOf: '/work/proj',
      }),
    });
    expect(
      withCopy.evaluate({ ...bash('make deploy'), workspace: '/work/proj.crew/scout' }).action,
    ).toBe('block');
  });

  it('edits the owner’s own rule fully, and a built-in only in action, switch and note', () => {
    const own = service.save({ kind: 'blocked_command', pattern: 'a', action: 'block' });
    if (!own.ok) throw new Error('no rule');
    const edited = service.save({
      id: own.rule.id,
      kind: 'protected_path',
      pattern: 'b/**',
      action: 'ask',
      note: 'mine',
    });
    expect(edited).toMatchObject({
      ok: true,
      rule: { kind: 'protected_path', pattern: 'b/**', action: 'ask', note: 'mine' },
    });

    const edit = service.save({
      id: 'builtin:git-push',
      kind: 'blocked_command',
      pattern: 'something else',
      action: 'ask',
      scope: '/elsewhere',
      note: 'push is fine on Fridays',
    });
    expect(edit).toMatchObject({
      ok: true,
      rule: {
        pattern: 'git push',
        scope: 'global',
        action: 'ask',
        builtin: true,
        note: 'push is fine on Fridays',
      },
    });
    expect(service.evaluate(bash('git push'))).toMatchObject({
      action: 'ask',
      reason: 'push is fine on Fridays',
    });
    expect(
      service.save({ id: 'nope', kind: 'blocked_command', pattern: 'x', action: 'ask' }),
    ).toMatchObject({ ok: false });
  });

  it('the built-in turn budget can change its number but never become an ask', () => {
    const result = service.save({
      id: 'builtin:turn-budget',
      kind: 'turn_budget',
      pattern: '3/day',
      action: 'ask',
      enabled: true,
    });
    expect(result).toMatchObject({
      ok: true,
      rule: { pattern: '3/day', action: 'block', enabled: true },
    });
  });

  it('switches a rule off and on', () => {
    expect(service.toggle('builtin:git-push', false)).toMatchObject({
      ok: true,
      rule: { enabled: false },
    });
    expect(service.evaluate(bash('git push')).action).toBe('none');
    expect(service.toggle('builtin:git-push', true).ok).toBe(true);
    expect(service.evaluate(bash('git push')).action).toBe('block');
    expect(service.toggle('missing', true)).toMatchObject({ ok: false });
  });

  it('deletes the owner’s rule but never a built-in', () => {
    const own = service.save({ kind: 'blocked_command', pattern: 'a', action: 'block' });
    if (!own.ok) throw new Error('no rule');
    expect(service.delete(own.rule.id)).toEqual({ ok: true });
    expect(service.list().some((r) => r.id === own.rule.id)).toBe(false);
    const refused = service.delete('builtin:git-push');
    expect(refused).toMatchObject({ ok: false, error: expect.stringMatching(/built-in/) });
    expect(service.list().some((r) => r.id === 'builtin:git-push')).toBe(true);
    expect(service.delete('missing')).toMatchObject({ ok: false });
    // even straight at the SQL: the delete statement itself skips built-ins
    expect(db.all("SELECT id FROM guard_rules WHERE id = 'builtin:git-push'")).toHaveLength(1);
  });

  it('survives a restart: rules are in the database', () => {
    service.save({ kind: 'blocked_command', pattern: 'persisted', action: 'block' });
    service.toggle('builtin:git-push', false);
    const again = make();
    expect(again.list().some((r) => r.pattern === 'persisted')).toBe(true);
    expect(again.list().find((r) => r.id === 'builtin:git-push')!.enabled).toBe(false);
  });

  it('caps the number of rules', () => {
    for (let i = 0; i < 300; i++) {
      const r = service.save({ kind: 'blocked_command', pattern: `cmd${i}`, action: 'ask' });
      if (!r.ok) {
        expect(service.list().length).toBeGreaterThanOrEqual(300);
        return;
      }
    }
    expect(
      service.save({ kind: 'blocked_command', pattern: 'one more', action: 'ask' }),
    ).toMatchObject({ ok: false });
  });
});

describe('turn budget', () => {
  const user = (agentId: string, ts: number, id: string) =>
    db.run(
      "INSERT INTO messages (id, agent_id, role, content, created_at) VALUES (?, ?, 'user', 'x', ?)",
      [id, agentId, ts],
    );
  beforeEach(() => {
    db.run("INSERT INTO agents (id, name, created_at) VALUES ('a1', 'Scout', 1)");
  });

  it('is off by default: any number of turns pass', () => {
    for (let i = 0; i < 100; i++) user('a1', now - i, `m${i}`);
    expect(service.checkTurn('a1')).toEqual({ ok: true });
  });

  it('refuses the turn once the daily budget is used, with a friendly reason', () => {
    service.save({
      id: 'builtin:turn-budget',
      kind: 'turn_budget',
      pattern: '3/day',
      action: 'block',
      enabled: true,
    });
    user('a1', now - 1000, 'm1');
    user('a1', now - 2000, 'm2');
    expect(service.checkTurn('a1')).toEqual({ ok: true });
    user('a1', now - 3000, 'm3');
    const refused = service.checkTurn('a1');
    expect(refused).toMatchObject({ ok: false });
    expect(refused.ok ? '' : refused.error).toMatch(/Scout.*3 turns today.*guard rules/);
    expect(service.recentBlocks(5)[0]).toMatchObject({
      agentId: 'a1',
      tool: 'turn',
      ruleId: 'builtin:turn-budget',
    });
  });

  it('counts only today (since local midnight), and only this agent', () => {
    service.save({
      id: 'builtin:turn-budget',
      kind: 'turn_budget',
      pattern: '2/day',
      action: 'block',
      enabled: true,
    });
    db.run("INSERT INTO agents (id, name, created_at) VALUES ('a2', 'Mika', 1)");
    user('a1', now - 3 * 24 * 3600 * 1000, 'old1');
    user('a1', now - 2 * 24 * 3600 * 1000, 'old2');
    user('a2', now - 10, 'other1');
    user('a2', now - 20, 'other2');
    user('a1', now - 30, 'today1');
    expect(service.turnUsage('a1')).toMatchObject({ today: 1 });
    expect(service.checkTurn('a1')).toEqual({ ok: true });
  });

  it('a session budget counts since the session began, and a new session resets it', () => {
    service.save({ kind: 'turn_budget', pattern: '2/session', action: 'block' });
    user('a1', now + 1, 'm1');
    user('a1', now + 2, 'm2');
    now += 10;
    expect(service.checkTurn('a1')).toMatchObject({ ok: false });
    service.resetSession('a1');
    expect(service.checkTurn('a1')).toEqual({ ok: true });
    now += 5;
    user('a1', now, 'm3');
    user('a1', now + 1, 'm4');
    now += 10;
    expect(service.checkTurn('a1')).toMatchObject({ ok: false });
  });

  it('a project budget applies to the agents working in that project only', () => {
    service.save({ kind: 'turn_budget', pattern: '0/day', action: 'block', scope: '/work/other' });
    expect(service.checkTurn('a1')).toEqual({ ok: true });
    service.save({ kind: 'turn_budget', pattern: '0/day', action: 'block', scope: '/work/proj' });
    expect(service.checkTurn('a1')).toMatchObject({ ok: false });
  });

  it('a failing check refuses rather than allows', () => {
    service.save({ kind: 'turn_budget', pattern: '5/day', action: 'block' });
    db.close();
    expect(service.checkTurn('a1')).toMatchObject({ ok: false });
    db = openBetterSqlite(':memory:'); // for afterEach
  });
});

describe('recent blocks', () => {
  const block = (n: number): AgentEvent =>
    ({
      type: 'guard_block',
      agentId: 'a1',
      turnId: 't',
      seq: n,
      ts: 1000 + n,
      payload: { ruleId: `r${n}`, reason: `why ${n}`, tool: 'Bash', target: `cmd ${n}` },
    }) as AgentEvent;

  it('remembers guard_block events, newest first, capped', () => {
    for (let i = 0; i < 250; i++) service.handleEvent(block(i));
    service.handleEvent({
      type: 'note',
      agentId: 'a1',
      turnId: 't',
      seq: 1,
      ts: 1,
      payload: { text: 'x' },
    });
    const recent = service.recentBlocks(3);
    expect(recent).toEqual([
      {
        agentId: 'a1',
        ruleId: 'r249',
        reason: 'why 249',
        tool: 'Bash',
        target: 'cmd 249',
        ts: 1249,
      },
      expect.objectContaining({ ruleId: 'r248' }),
      expect.objectContaining({ ruleId: 'r247' }),
    ]);
    expect(service.recentBlocks(1000)).toHaveLength(200);
    expect(service.recentBlocks(0)).toEqual([]);
    expect(service.recentBlocks(-5)).toEqual([]);
  });
});

describe('realpathOfExisting', () => {
  it('resolves what exists and keeps the rest as written', () => {
    const real = realpathOfExisting(process.cwd().replace(/\\/g, '/'));
    expect(real).not.toBeNull();
    const deeper = realpathOfExisting(`${process.cwd().replace(/\\/g, '/')}/does/not/exist.txt`);
    expect(deeper?.endsWith('/does/not/exist.txt')).toBe(true);
  });
});

describe('network shares', () => {
  it('a Read of a path on another computer is never looked up on disk, a project on a share is', () => {
    const asked: string[] = [];
    const guard = make({
      platform: 'win32',
      home: 'C:/Users/me',
      realpath: (p) => {
        asked.push(p);
        return null;
      },
      getAgent: () => ({ name: 'Scout', workspacePath: '\\\\nas\\projects\\app' }),
    });
    const read = (file: string) =>
      guard.evaluate(
        request({
          tool: 'Read',
          kind: 'read',
          toolInput: { file_path: file },
          target: file,
          workspace: '\\\\nas\\projects\\app',
        }),
      );
    read('\\\\attacker.example\\s\\x.txt');
    expect(asked.filter((p) => /attacker/i.test(p))).toEqual([]);
    read('\\\\nas\\projects\\app\\src\\a.ts');
    expect(asked.some((p) => p.toLowerCase() === '//nas/projects/app/src/a.ts')).toBe(true);
  });
});
