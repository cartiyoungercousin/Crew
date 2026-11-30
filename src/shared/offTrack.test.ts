import { describe, expect, it } from 'vitest';
import type { AgentEvent, AgentEventPayloads } from './events';
import {
  OffTrackTracker,
  burnOf,
  failingTestFiles,
  failureSignature,
  isLongRunningCommand,
  minutesText,
  namesTestFile,
  normalizeCommand,
  tokensText,
  type OffTrackContext,
} from './offTrack';
import {
  CIRCLE_CALL_COUNT,
  EDIT_LOOP_COUNT,
  REPEAT_FAIL_COUNT,
  REPEAT_FAIL_COUNT_WITH_PROGRESS,
  STALL_QUIET_MS,
  STALL_TOOL_MS,
  TOKEN_TURN_ABSOLUTE,
} from './offTrackConfig';

const MIN = 60_000;

class Script {
  readonly tracker = new OffTrackTracker();
  now = 1_000_000;
  private seq = 0;
  private n = 0;

  private send<K extends keyof AgentEventPayloads>(
    type: K,
    payload: AgentEventPayloads[K],
    parentId?: string,
  ): void {
    this.seq += 1;
    this.tracker.observe({
      seq: this.seq,
      agentId: 'a',
      turnId: 't1',
      ts: this.now,
      type,
      payload,
      ...(parentId !== undefined ? { parentId } : {}),
    } as AgentEvent);
  }

  wait(ms: number): this {
    this.now += ms;
    return this;
  }

  turn(): this {
    this.send('turn_start', { userMessage: 'go' });
    return this;
  }

  endTurn(usage?: AgentEventPayloads['turn_end']['usage']): this {
    this.send('turn_end', { reason: 'done', ...(usage ? { usage } : {}) });
    return this;
  }

  call(
    tool: string,
    target: string,
    result: {
      ok: boolean;
      tail?: string;
      error?: string;
      kind?: AgentEventPayloads['tool_start']['kind'];
    },
    gapMs = 20_000,
  ): string {
    const id = `u${++this.n}`;
    const kind =
      result.kind ??
      (tool === 'Bash'
        ? 'command'
        : tool === 'Edit' || tool === 'Write'
          ? 'edit'
          : tool === 'Read'
            ? 'read'
            : 'other');
    this.send('tool_start', { toolUseId: id, tool, kind, target });
    this.wait(2000);
    if (result.tail !== undefined) {
      this.send('tool_output', { toolUseId: id, tail: result.tail, tool, isError: !result.ok });
    }
    this.send('tool_result', {
      toolUseId: id,
      ok: result.ok,
      ...(result.error !== undefined ? { error: result.error } : {}),
    });
    this.wait(gapMs);
    return id;
  }

  bash(
    command: string,
    ok: boolean,
    tail = ok ? 'done' : 'Exit code 1\nsomething broke',
    gapMs?: number,
  ): string {
    return this.call('Bash', command, { ok, tail }, gapMs);
  }

  edit(path: string): string {
    return this.call('Edit', path, { ok: true, tail: 'The file has been updated.' });
  }

  test(command: string, files: string[], gapMs?: number): string {
    const tail =
      files.length === 0
        ? 'All tests passed'
        : files.map((f) => ` FAIL  ${f} > suite > case`).join('\n');
    const id = this.call('Bash', command, { ok: files.length === 0, tail }, gapMs);
    this.send('test_result', { toolUseId: id, command, passed: files.length === 0 });
    return id;
  }

  open(
    tool: string,
    target: string,
    kind: AgentEventPayloads['tool_start']['kind'] = 'command',
  ): string {
    const id = `u${++this.n}`;
    this.send('tool_start', { toolUseId: id, tool, kind, target });
    return id;
  }

  usage(usage: AgentEventPayloads['turn_usage']['usage']): this {
    this.send('turn_usage', { usage });
    return this;
  }

  ctx(over: Partial<OffTrackContext> = {}): OffTrackContext {
    return {
      now: this.now,
      busy: true,
      waitingForOwner: false,
      usageLimited: false,
      compacting: false,
      helpersRunning: 0,
      backgroundCommands: 0,
      typicalRatePerMin: null,
      ...over,
    };
  }

  find(kind?: string, over?: Partial<OffTrackContext>) {
    const all = this.tracker.evaluate(this.ctx(over));
    return kind ? all.find((f) => f.kind === kind) : all[0];
  }
}

describe('normalizeCommand', () => {
  it('collapses whitespace and numbers', () => {
    expect(normalizeCommand('npm   test -- --shard=1/4')).toBe(
      normalizeCommand('npm test -- --shard=2/4'),
    );
    expect(normalizeCommand('cd app && npm test 2>&1')).toBe('npm test');
  });
  it('keeps different commands apart', () => {
    expect(normalizeCommand('npm test')).not.toBe(normalizeCommand('npm run build'));
  });
});

describe('test output reading', () => {
  it('finds the failing files of vitest, jest, pytest and go', () => {
    expect(
      failingTestFiles(' FAIL  src/a.test.ts > suite > case\n FAIL  |unit| src/b.spec.tsx'),
    ).toEqual(['src/a.test.ts', 'src/b.spec.tsx']);
    expect(failingTestFiles('FAIL src/c.test.js')).toEqual(['src/c.test.js']);
    expect(failingTestFiles('FAILED tests/test_x.py::test_one - assert 1 == 2')).toEqual([
      'tests/test_x.py',
    ]);
    expect(failingTestFiles('FAIL   pkg/auth   0.012s')).toEqual(['pkg/auth']);
    expect(failingTestFiles('Build failed: unexpected token')).toEqual([]);
  });
  it('knows a command that names a test file', () => {
    expect(namesTestFile('npx vitest run src/a.test.ts')).toBe(true);
    expect(namesTestFile('pytest tests/test_x.py')).toBe(true);
    expect(namesTestFile('npm test')).toBe(false);
  });
  it('flattens numbers and paths in a failure signature', () => {
    expect(failureSignature('Exit code 1\nError at /home/x/y/app.ts:12:5\nTook 3.4s')).toBe(
      failureSignature('Exit code 1\nError at /home/q/z/app.ts:99:1\nTook 8.1s'),
    );
  });
  it('recognises long-running commands', () => {
    for (const c of [
      'npm run dev',
      'vite',
      'npx vitest --watch',
      'tail -f app.log',
      'docker compose up',
      'next dev',
      'sleep 600',
    ]) {
      expect(isLongRunningCommand(c), c).toBe(true);
    }
    for (const c of ['npm test', 'git status', 'npm run build', 'node script.js']) {
      expect(isLongRunningCommand(c), c).toBe(false);
    }
  });
  it('words minutes and tokens plainly', () => {
    expect(minutesText(12 * MIN)).toBe('12 min');
    expect(minutesText(65 * MIN)).toBe('1 h 5 min');
    expect(minutesText(10_000)).toBe('1 min');
    expect(tokensText(2_400_000)).toBe('2.4M');
    expect(tokensText(850_000)).toBe('850k');
  });
});

describe('repeating failure', () => {
  it('flags the same command failing 3 times in a row', () => {
    const s = new Script().turn();
    s.bash('npm test', false);
    s.bash('npm test', false);
    expect(s.find('failing')).toBeUndefined();
    s.bash('npm test', false);
    const f = s.find('failing');
    expect(f?.reason).toBe('`npm test` failed 3 times in a row');
    s.bash('npm test', false);
    expect(s.find('failing')?.reason).toBe('`npm test` failed 4 times in a row');
    expect(s.find('failing')?.key).toBe(f?.key); // the same episode, the count grew
  });

  it('treats numbers and whitespace as the same command', () => {
    const s = new Script().turn();
    s.bash('npm run build -- --attempt 1', false);
    s.bash('npm  run build -- --attempt 2', false);
    s.bash('npm run build -- --attempt 3', false);
    expect(s.find('failing')).toBeDefined();
  });

  it('is over after a passing run', () => {
    const s = new Script().turn();
    s.bash('npm test', false);
    s.bash('npm test', false);
    s.bash('npm test', false);
    expect(s.find('failing')).toBeDefined();
    s.bash('npm test', true);
    expect(s.find('failing')).toBeUndefined();
    s.bash('npm test', false);
    expect(s.find('failing')).toBeUndefined();
  });

  it('does not flag different commands', () => {
    const s = new Script().turn();
    s.bash('npm test', false);
    s.bash('npm run build', false);
    s.bash('npm run lint', false);
    expect(s.find('failing')).toBeUndefined();
  });

  it('counts failures that are interleaved with other commands, within the window', () => {
    const s = new Script().turn();
    s.bash('npm test', false);
    s.bash('git status', true);
    s.bash('npm test', false);
    s.bash('ls', true);
    s.bash('npm test', false);
    expect(s.find('failing')).toBeDefined();
  });

  it('does not stitch failures that are far apart', () => {
    const s = new Script().turn();
    s.bash('npm test', false, undefined, 25 * MIN);
    s.bash('npm test', false, undefined, 25 * MIN);
    s.bash('npm test', false);
    expect(s.find('failing')).toBeUndefined();
  });

  it('counts a failure the transcript reported (output only, no tool_start seen)', () => {
    const s = new Script().turn();
    for (let i = 1; i <= REPEAT_FAIL_COUNT; i++) {
      (s as unknown as { send: (t: string, p: unknown) => void }).send('tool_output', {
        toolUseId: `x${i}`,
        tail: 'Exit code 2\nboom',
        tool: 'Bash',
        isError: true,
        command: 'make build',
      });
      s.wait(5000);
    }
    expect(s.find('failing')?.reason).toBe('`make build` failed 3 times in a row');
  });

  it('is progress, not a loop, when different files are edited between the failures', () => {
    const s = new Script().turn();
    s.test('npm test', ['src/a.test.ts']);
    s.edit('src/a.ts');
    s.test('npm test', ['src/a.test.ts']);
    s.edit('src/b.ts');
    s.test('npm test', ['src/a.test.ts']);
    expect(s.find('failing')).toBeUndefined();
    // ...but not forever: after a higher count it is flagged
    for (let i = 3; i < REPEAT_FAIL_COUNT_WITH_PROGRESS; i++) {
      s.edit(`src/c${i}.ts`);
      s.test('npm test', ['src/a.test.ts']);
    }
    expect(s.find('failing')).toBeDefined();
  });

  it('flags the same failure with no change in between', () => {
    const s = new Script().turn();
    s.test('npm test', ['src/a.test.ts']);
    s.test('npm test', ['src/a.test.ts']);
    s.test('npm test', ['src/a.test.ts']);
    expect(s.find('failing')?.reason).toBe('`npm test` failed 3 times in a row');
  });

  it('flags the same file edited between and still failing (one file is not progress on the failure)', () => {
    const s = new Script().turn();
    s.test('npm test', ['src/a.test.ts']);
    s.edit('src/a.ts');
    s.test('npm test', ['src/a.test.ts']);
    s.edit('src/a.ts');
    s.test('npm test', ['src/a.test.ts']);
    expect(s.find('failing')).toBeDefined();
  });

  it('starts over when the failure reads differently (other tests fail now)', () => {
    const s = new Script().turn();
    s.test('npm test', ['src/a.test.ts']);
    s.test('npm test', ['src/b.test.ts']);
    s.test('npm test', ['src/c.test.ts']);
    expect(s.find('failing')).toBeUndefined();
  });

  it('flags one test file that keeps failing across different commands, with no pass in between', () => {
    const s = new Script().turn();
    s.test('npx vitest run src/a.test.ts', ['src/a.test.ts']);
    s.test('npm test', ['src/a.test.ts', 'src/b.test.ts']);
    s.test('npx vitest run src/a.test.ts --reporter=dot', ['src/a.test.ts']);
    expect(s.find('failing')?.reason).toBe('a.test.ts failed 3 runs in a row');
  });

  it('a passing run of that file ends the test-file streak', () => {
    const s = new Script().turn();
    s.test('npx vitest run src/a.test.ts', ['src/a.test.ts']);
    s.test('npm test', ['src/a.test.ts']);
    s.test('npx vitest run src/a.test.ts', []);
    s.test('npx vitest run src/a.test.ts', ['src/a.test.ts']);
    expect(s.find('failing')).toBeUndefined();
  });

  it('ignores calls the owner or a guard refused, and an Esc', () => {
    const s = new Script().turn();
    for (let i = 0; i < 4; i++) {
      s.call('Bash', 'rm -rf build', {
        ok: false,
        tail: "The user doesn't want to proceed with this tool use.",
      });
    }
    for (let i = 0; i < 4; i++) {
      s.call('Bash', 'npm publish', {
        ok: false,
        error: '[Request interrupted by user for tool use]',
      });
    }
    expect(s.find('failing')).toBeUndefined();
  });

  it('a hook session: the failure arrives as tool_result ok:false first, the output later', () => {
    const s = new Script().turn();
    for (let i = 0; i < 3; i++)
      s.call('Bash', 'cargo build', { ok: false, error: 'Exit code 101' });
    expect(s.find('failing')).toBeDefined();
  });

  it('a result that said ok but whose transcript output says error still counts as failed', () => {
    const s = new Script().turn();
    for (let i = 0; i < 3; i++) {
      const id = s.call('Bash', 'npm run lint', { ok: true });
      (s as unknown as { send: (t: string, p: unknown) => void }).send('tool_output', {
        toolUseId: id,
        tail: 'Exit code 1\nlint errors',
        tool: 'Bash',
        isError: true,
      });
    }
    expect(s.find('failing')).toBeDefined();
  });

  it('a new prompt from the owner starts everything over', () => {
    const s = new Script().turn();
    s.bash('npm test', false);
    s.bash('npm test', false);
    s.bash('npm test', false);
    expect(s.find('failing')).toBeDefined();
    s.endTurn().turn();
    expect(s.find('failing')).toBeUndefined();
  });
});

describe('going in circles', () => {
  it('flags the same read 5 times with nothing new in between', () => {
    const s = new Script().turn();
    for (let i = 0; i < CIRCLE_CALL_COUNT - 1; i++)
      s.call('Read', '/p/src/app.ts', { ok: true, tail: 'contents' });
    expect(s.find('circles')).toBeUndefined();
    s.call('Read', '/p/src/app.ts', { ok: true, tail: 'contents' });
    expect(s.find('circles')?.reason).toBe('Read app.ts 5 times with nothing new in between');
  });

  it('an edit in between is progress', () => {
    const s = new Script().turn();
    for (let i = 0; i < 4; i++) s.call('Read', '/p/src/app.ts', { ok: true, tail: 'x' });
    s.edit('/p/src/app.ts');
    s.call('Read', '/p/src/app.ts', { ok: true, tail: 'x' });
    expect(s.find('circles')).toBeUndefined();
  });

  it('new output is progress (the same command printing something else each time)', () => {
    const s = new Script().turn();
    for (let i = 0; i < 6; i++) s.bash('node check.js', true, `line ${'x'.repeat(i + 1)} changed`);
    expect(s.find('circles')).toBeUndefined();
  });

  it('flags the same command with the same output', () => {
    const s = new Script().turn();
    for (let i = 0; i < 5; i++) s.bash('node check.js', true, 'status: pending');
    // the output is not an error, so no signature: the call itself repeated
    expect(s.find('circles')?.reason).toBe('`node check.js` ran 5 times with nothing new');
  });

  it('never counts bookkeeping tools or polling commands', () => {
    const s = new Script().turn();
    for (let i = 0; i < 8; i++) s.call('TodoWrite', 'plan', { ok: true });
    for (let i = 0; i < 8; i++) s.bash('git status', true);
    for (let i = 0; i < 8; i++) s.bash('sleep 30', true);
    for (let i = 0; i < 8; i++) s.call('TaskOutput', 'task-1', { ok: true, kind: 'other' });
    expect(s.find('circles')).toBeUndefined();
  });

  it('does not count calls older than the window', () => {
    const s = new Script().turn();
    for (let i = 0; i < 5; i++) s.call('Read', '/p/a.ts', { ok: true, tail: 'x' }, 10 * MIN);
    expect(s.find('circles')).toBeUndefined();
  });

  it('flags one file edited back and forth while commands fail', () => {
    const s = new Script().turn();
    for (let i = 0; i < EDIT_LOOP_COUNT; i++) {
      s.edit('src/app.ts');
      s.bash('npm run typecheck', false, `Exit code 2\nerror variant ${i}`);
    }
    const f = s.find('circles');
    expect(f?.reason).toMatch(/^app\.ts edited 6 times in \d+ min, still failing$/);
  });

  it('does not flag one file edited many times while everything passes', () => {
    const s = new Script().turn();
    for (let i = 0; i < 10; i++) {
      s.edit('src/app.ts');
      s.bash('npm run typecheck', true);
    }
    expect(s.find('circles')).toBeUndefined();
  });

  it('does not flag many edits spread over several files', () => {
    const s = new Script().turn();
    for (let i = 0; i < 8; i++) {
      s.edit(`src/f${i % 4}.ts`);
      s.bash('npm run typecheck', false, `Exit code 2\nvariant ${i}`);
    }
    expect(s.find('circles')).toBeUndefined();
  });
});

describe('stalled', () => {
  it('flags a working agent with nothing open and nothing written for 10 minutes', () => {
    const s = new Script().turn();
    s.bash('ls', true);
    s.wait(STALL_QUIET_MS - 30_000);
    expect(s.find('stalled')).toBeUndefined();
    s.wait(2 * MIN);
    expect(s.find('stalled')?.reason).toMatch(/^No progress for 1[0-2] min$/);
  });

  it('is over with the next event', () => {
    const s = new Script().turn().wait(STALL_QUIET_MS + MIN);
    expect(s.find('stalled')).toBeDefined();
    s.bash('ls', true);
    expect(s.find('stalled')).toBeUndefined();
  });

  it('a finished turn (not busy) never stalls', () => {
    const s = new Script()
      .turn()
      .endTurn()
      .wait(2 * STALL_QUIET_MS);
    expect(s.find('stalled', { busy: false })).toBeUndefined();
  });

  it('waiting for the owner, a usage limit and a compaction are waiting, not stalling', () => {
    const s = new Script().turn().wait(2 * STALL_QUIET_MS);
    expect(s.find('stalled', { waitingForOwner: true })).toBeUndefined();
    expect(s.find('stalled', { usageLimited: true })).toBeUndefined();
    expect(s.find('stalled', { compacting: true })).toBeUndefined();
  });

  it('waiting on helpers or a background command is not a stall', () => {
    const s = new Script().turn().wait(2 * STALL_QUIET_MS);
    expect(s.find('stalled', { helpersRunning: 2 })).toBeUndefined();
    expect(s.find('stalled', { backgroundCommands: 1 })).toBeUndefined();
  });

  it('flags one command open for 30 minutes', () => {
    const s = new Script().turn();
    s.open('Bash', 'node slow-script.js');
    s.wait(STALL_TOOL_MS - MIN);
    expect(s.find('stalled')).toBeUndefined();
    s.wait(2 * MIN);
    expect(s.find('stalled')?.reason).toMatch(
      /^`node slow-script\.js` has been running for 3[0-2] min$/,
    );
  });

  it('a dev server, a watcher or a helper open for hours is not stalled', () => {
    const s = new Script().turn();
    s.open('Bash', 'npm run dev');
    s.open('Bash', 'npx vitest --watch');
    s.open('Task', 'review the change', 'subagent');
    s.open('Monitor', 'build', 'other');
    s.wait(3 * 60 * MIN);
    expect(s.find('stalled')).toBeUndefined();
  });

  it('a call that has finished is not open', () => {
    const s = new Script().turn();
    s.bash('node build.js', true);
    s.wait(STALL_TOOL_MS + MIN);
    // nothing open, but quiet far longer than 10 minutes: the quiet rule says so, not the tool rule
    expect(s.find('stalled')?.key).toBe('stalled:quiet');
  });
});

describe('burning tokens', () => {
  const usage = (n: number) => ({
    input: 0,
    cacheRead: 5_000_000,
    cacheWrite: Math.round(n * 0.7),
    output: Math.round(n * 0.3),
  });

  it('flags one turn that used over 2M tokens', () => {
    const s = new Script().turn().wait(5 * MIN);
    s.usage(usage(TOKEN_TURN_ABSOLUTE + 100_000));
    expect(s.find('tokens')?.reason).toBe('This turn has used 2.1M tokens');
    s.endTurn();
    expect(s.find('tokens', { busy: false })?.reason).toBe('That turn used 2.1M tokens');
  });

  it('does not count cached reads: a long turn that mostly re-read its context is fine', () => {
    const s = new Script().turn().wait(5 * MIN);
    s.usage({ input: 1000, cacheRead: 9_000_000, cacheWrite: 50_000, output: 20_000 });
    expect(burnOf({ input: 1000, cacheRead: 9_000_000, cacheWrite: 50_000, output: 20_000 })).toBe(
      71_000,
    );
    expect(s.find('tokens')).toBeUndefined();
  });

  it('unknown usage is never guessed', () => {
    const s = new Script().turn().wait(30 * MIN);
    s.endTurn(); // no usage reported
    expect(s.find('tokens', { busy: false })).toBeUndefined();
  });

  it('flags a rate far above the agents own usual rate', () => {
    const s = new Script();
    // six ordinary turns: about 40k tokens in 4 minutes
    for (let i = 0; i < 6; i++) {
      s.turn()
        .wait(4 * MIN)
        .endTurn(usage(40_000));
      s.wait(MIN);
    }
    s.turn().wait(3 * MIN);
    s.usage(usage(1_200_000)); // 400k a minute against 10k (floored to 30k): far above
    const f = s.find('tokens');
    expect(f?.reason).toMatch(/^Using tokens \d+x faster than usual \(1\.2M so far\)$/);
  });

  it('a normal turn against the usual rate is not flagged', () => {
    const s = new Script();
    for (let i = 0; i < 6; i++) {
      s.turn()
        .wait(4 * MIN)
        .endTurn(usage(400_000));
      s.wait(MIN);
    }
    s.turn().wait(4 * MIN);
    s.usage(usage(500_000));
    expect(s.find('tokens')).toBeUndefined();
  });

  it('a rate with no usual rate to compare to (too few turns) is not flagged', () => {
    const s = new Script();
    s.turn()
      .wait(4 * MIN)
      .endTurn(usage(40_000));
    s.turn().wait(3 * MIN);
    s.usage(usage(900_000));
    expect(s.find('tokens')).toBeUndefined();
  });

  it("uses the room's usual rate when the agent has no history of its own", () => {
    const s = new Script().turn().wait(3 * MIN);
    s.usage(usage(900_000));
    expect(s.find('tokens', { typicalRatePerMin: 20_000 })).toBeDefined();
    expect(s.find('tokens', { typicalRatePerMin: null })).toBeUndefined();
  });

  it('a short turn never trips the rate rule', () => {
    const s = new Script().turn().wait(30_000);
    s.usage(usage(900_000));
    expect(s.find('tokens', { typicalRatePerMin: 20_000 })).toBeUndefined();
  });

  it('a finished turn stops being flagged after a while', () => {
    const s = new Script().turn().wait(5 * MIN);
    s.usage(usage(TOKEN_TURN_ABSOLUTE + 1));
    s.endTurn();
    s.wait(40 * MIN);
    expect(s.find('tokens', { busy: false })).toBeUndefined();
  });
});

describe('a calm session', () => {
  it('says nothing about a healthy turn', () => {
    const s = new Script().turn();
    s.call('Read', '/p/a.ts', { ok: true, tail: 'x' });
    s.edit('/p/a.ts');
    s.bash('npm test', false);
    s.edit('/p/b.ts');
    s.bash('npm test', true);
    s.bash('git commit -m done', true);
    expect(s.tracker.evaluate(s.ctx())).toEqual([]);
  });
});
