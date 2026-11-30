import { describe, expect, it } from 'vitest';
import type { AgentEvent } from './events';
import { EventScript } from './runFixture';
import { RunBuilder, runExtras, type RunTurn } from './runRecord';
import {
  LOOP_FAILS,
  MAX_WAITS,
  askKey,
  commandHead,
  foldAsked,
  foldFacts,
  parseFacts,
  unionMs,
  zeroKinds,
} from './turnFacts';

const META = { agentName: 'Scout', roomId: 'room-1', terminal: false, engine: 'claude-cli' };

function record(script: EventScript): RunTurn {
  const first = script.events[0] as Extract<AgentEvent, { type: 'turn_start' }>;
  const builder = new RunBuilder(first, META);
  for (const event of script.events.slice(1)) builder.push(event);
  return builder.turn;
}

describe('unionMs', () => {
  it('counts overlapping spans once and ignores empty ones', () => {
    expect(unionMs([])).toBe(0);
    expect(unionMs([[0, 10]])).toBe(10);
    expect(
      unionMs([
        [0, 10],
        [5, 20],
        [30, 40],
      ]),
    ).toBe(30);
    expect(
      unionMs([
        [5, 5],
        [9, 3],
      ]),
    ).toBe(0);
    // contained span and unsorted input
    expect(
      unionMs([
        [10, 20],
        [0, 100],
      ]),
    ).toBe(100);
  });
});

describe('foldFacts: approvals and waiting', () => {
  it('times each answered card and counts the time cards were open once', () => {
    const s = new EventScript().start('Do it');
    s.ask('Edit', 'edit', 'src/a.ts', 'allow_once', { waitMs: 4000 });
    s.wait(100).tool('Edit', 'edit', 'src/a.ts', { ms: 100 });
    s.ask('Bash', 'command', 'npm install', 'always_allow', { waitMs: 10_000 });
    s.ask('Bash', 'command', 'git push', 'deny', { waitMs: 2000 });
    s.end('done');
    const f = foldFacts(record(s));
    expect(f.allowedBy[1]).toBe(1); // an edit
    expect(f.allowedBy[2]).toBe(1); // a command
    expect(f.refusedBy[2]).toBe(1);
    expect(f.always).toBe(1);
    expect(f.waits).toEqual([4000, 10_000, 2000]);
    expect(f.waitMs).toBe(16_000);
  });

  it('does not count a card that was never answered, or cards that overlap twice', () => {
    const s = new EventScript().start('x');
    s.ask('Edit', 'edit', 'a.ts', null);
    s.end('stopped');
    const f = foldFacts(record(s));
    expect(f.waits).toEqual([]);
    expect(f.waitMs).toBe(0);
    expect(f.allowedBy).toEqual(zeroKinds());
  });

  it('keeps at most MAX_WAITS single waits but the whole wait time', () => {
    const s = new EventScript().start('x');
    for (let i = 0; i < MAX_WAITS + 4; i++) {
      s.ask('Edit', 'edit', `f${i}.ts`, 'allow_once', { waitMs: 1000 });
      s.wait(10);
    }
    s.end('done');
    const f = foldFacts(record(s));
    expect(f.waits).toHaveLength(MAX_WAITS);
    expect(f.waitMs).toBe((MAX_WAITS + 4) * 1000);
  });
});

describe('foldFacts: tools, failures and loops', () => {
  it('counts calls that ran by kind, and the failed ones; refused calls never ran', () => {
    const s = new EventScript().start('x');
    s.tool('Read', 'read', 'a.ts');
    s.tool('Grep', 'read', 'foo');
    s.tool('Edit', 'edit', 'a.ts');
    s.tool('Bash', 'command', 'npm test', { ok: false, error: 'Exit code 1' });
    s.ask('Bash', 'command', 'rm x', 'deny', { waitMs: 100 });
    s.end('done');
    const f = foldFacts(record(s));
    expect(f.tools).toEqual([2, 1, 1, 0, 0, 0]);
    expect(f.failed).toEqual([0, 0, 1, 0, 0, 0]);
    expect(f.refusedBy[2]).toBe(1);
  });

  it(`flags a call that failed ${LOOP_FAILS} times with the same input as a loop`, () => {
    const s = new EventScript().start('x');
    for (let i = 0; i < LOOP_FAILS; i++)
      s.tool('Bash', 'command', 'npm test', { ok: false, error: 'Exit code 1' });
    s.tool('Bash', 'command', 'npm run lint', { ok: false, error: 'Exit code 1' });
    s.end('done');
    expect(foldFacts(record(s)).loops).toBe(1);
    const t = new EventScript().start('y');
    t.tool('Bash', 'command', 'npm test', { ok: false });
    t.tool('Bash', 'command', 'npm test', { ok: false });
    t.end('done');
    expect(foldFacts(record(t)).loops).toBe(0);
  });
});

describe('foldFacts: compaction, context and limits', () => {
  it('counts compactions, keeps the fullest context and the strongest limit event', () => {
    const s = new EventScript().start('x');
    s.push('context_usage', { used: 50_000, window: 200_000 });
    s.push('usage_limit', { status: 'warning', limitType: 'five_hour' });
    s.push('context_usage', { used: 150_000, window: 200_000 });
    s.push('context_usage', { used: 90_000, window: 200_000 });
    s.push('compaction', { phase: 'start' });
    s.push('compaction', { phase: 'end', preTokens: 150_000 });
    s.push('usage_limit', { status: 'rejected' });
    s.end('error');
    const f = foldFacts(record(s));
    expect(f.compactions).toBe(1);
    expect(f.context).toEqual({ used: 150_000, window: 200_000 });
    expect(f.limit).toBe('rejected');
  });

  it('a warning alone is a warning, and a turn with none says nothing', () => {
    const s = new EventScript().start('x');
    s.push('usage_limit', { status: 'warning' });
    s.end('done');
    expect(foldFacts(record(s)).limit).toBe('warning');
    const t = new EventScript().start('x');
    t.end('done');
    const f = foldFacts(record(t));
    expect(f.limit).toBeUndefined();
    expect(f.context).toBeUndefined();
  });

  it("ignores a helper's context and a window of 0", () => {
    const s = new EventScript().start('x');
    s.push('context_usage', { used: 5, window: 0 });
    s.push('context_usage', { used: 900, window: 1000 }, 'helper-1');
    s.end('done');
    expect(foldFacts(record(s)).context).toBeUndefined();
  });
});

describe('parseFacts (reading a stored value back)', () => {
  it('round-trips a folded value through JSON', () => {
    const s = new EventScript().start('x');
    s.ask('Edit', 'edit', 'a.ts', 'allow_once', { waitMs: 3000 });
    s.push('context_usage', { used: 10, window: 100 });
    s.end('done');
    const f = foldFacts(record(s));
    expect(parseFacts(JSON.parse(JSON.stringify(f)))).toEqual(f);
  });

  it('refuses what is not facts and cleans what is half right', () => {
    expect(parseFacts(null)).toBeUndefined();
    expect(parseFacts('x')).toBeUndefined();
    expect(parseFacts({ v: 1, tools: [1, 2] })).toBeUndefined();
    const good = foldFacts(record(new EventScript().start('x').end('done')));
    const odd = parseFacts({
      ...good,
      waits: [1, 'a', -5, 30],
      waitMs: 'many',
      context: { used: 1, window: 0 },
      limit: 'nope',
    });
    expect(odd?.waits).toEqual([1, 30]);
    expect(odd?.waitMs).toBe(0);
    expect(odd?.context).toBeUndefined();
    expect(odd?.limit).toBeUndefined();
  });
});

describe('what was asked (never a command, a path or a secret)', () => {
  it('reduces a command to its head', () => {
    expect(commandHead('git status -sb')).toBe('git status');
    expect(commandHead('npm run build')).toBe('npm run');
    expect(commandHead('pytest -q tests/')).toBe('pytest');
    expect(commandHead('git -C ../x log')).toBe('git');
    expect(commandHead('CI=1 npm test')).toBe('npm test');
    expect(commandHead('/usr/bin/ls -la')).toBe('ls');
    expect(commandHead('   ')).toBe('');
    expect(commandHead(`${'a'.repeat(80)} x`).length).toBe(40);
  });

  it('groups web calls by host and other tools by name', () => {
    expect(askKey({ tool: 'WebFetch', kind: 'web', input: 'https://example.com/a/b?q=1' })).toBe(
      'WebFetch (example.com)',
    );
    expect(askKey({ tool: 'Edit', kind: 'edit', input: 'src/secret-plan.ts' })).toBe('Edit');
    expect(askKey({ tool: 'Bash', kind: 'command', input: 'rm -rf build' })).toBe('rm');
  });

  it('lists each answered card as a group and an answer, risky ones marked', () => {
    const s = new EventScript().start('x');
    s.ask('Bash', 'command', 'git status', 'allow_once', { waitMs: 100 });
    s.ask('Bash', 'command', 'git push origin main', 'deny', {
      waitMs: 100,
      dangerReason: 'Pushes code to a remote',
    });
    s.ask('Edit', 'edit', 'src/a.ts', 'always_allow', { waitMs: 100 });
    s.ask('Edit', 'edit', 'src/b.ts', null);
    s.end('done');
    const asked = foldAsked(record(s));
    expect(asked).toEqual([
      { key: 'git status', decision: 'allow' },
      { key: 'git push', decision: 'refuse', risky: true },
      { key: 'Edit', decision: 'always' },
    ]);
    expect(JSON.stringify(asked)).not.toContain('origin');
    expect(JSON.stringify(asked)).not.toContain('src/a.ts');
  });

  it('puts the facts, the groups and the engine on the extras the Modules view reads', () => {
    const s = new EventScript().start('x');
    s.ask('Edit', 'edit', 'a.ts', 'allow_once', { waitMs: 100 });
    s.end('done');
    const extra = runExtras(record(s));
    expect(extra.facts?.allowedBy[1]).toBe(1);
    expect(extra.asked).toEqual([{ key: 'Edit', decision: 'allow' }]);
    expect(extra.engine).toBe('claude-cli');
  });
});
