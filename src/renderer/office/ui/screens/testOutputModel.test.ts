import { describe, expect, it } from 'vitest';
import type { AgentState } from '@shared/agent';
import { MAX_OUTPUT_CHARS, lastOutput, testOutputModel } from './testOutputModel';

const config = { id: 'a1', name: 'Scout', color: '#74B9E8' } as AgentState['config'];
const idle = { label: 'Idle', activeTool: null };

describe('testOutputModel', () => {
  it('says "No test yet" before a test ran', () => {
    const m = testOutputModel({ config, lastTest: null, ...idle }, 1000);
    expect(m).toMatchObject({
      result: 'none',
      resultText: 'No test yet',
      command: null,
      ago: null,
      output: null,
    });
    expect(m.name).toBe('Scout');
    expect(m.color).toBe('#74B9E8');
  });

  it('reports a pass and a fail with the command, the time and the output', () => {
    const test = {
      passed: true,
      command: 'npm test',
      ts: 1000,
      toolUseId: 't',
      output: 'ok 12 tests',
    };
    const pass = testOutputModel({ config, lastTest: test, ...idle }, 1000 + 180_000);
    expect(pass).toMatchObject({
      result: 'pass',
      resultText: 'Passed',
      command: 'npm test',
      ago: '3 min ago',
      output: 'ok 12 tests',
    });
    const fail = testOutputModel({ config, lastTest: { ...test, passed: false }, ...idle }, 1000);
    expect(fail).toMatchObject({ result: 'fail', resultText: 'Failed', ago: 'just now' });
  });

  it('shows "Running" while a test command runs, keeping the previous run underneath', () => {
    const test = { passed: false, command: 'npm test', ts: 1000, toolUseId: 't', output: 'FAIL' };
    const m = testOutputModel(
      {
        config,
        lastTest: test,
        label: 'Running `npm test`',
        activeTool: { toolUseId: 'x', tool: 'Bash', kind: 'command' },
      },
      2000,
    );
    expect(m.result).toBe('running');
    expect(m.output).toBe('FAIL');
  });

  it('has no output when none was captured', () => {
    const test = { passed: true, command: 'npm test', ts: 1, toolUseId: 't' };
    expect(testOutputModel({ config, lastTest: test, ...idle }, 2).output).toBeNull();
    expect(lastOutput('   \n')).toBeNull();
  });
});

describe('lastOutput', () => {
  it('keeps only the last 4 KB, starting on a line', () => {
    const text = `${'x'.repeat(5000)}\nline a\nline b`;
    const out = lastOutput(text) ?? '';
    expect(out.length).toBeLessThanOrEqual(MAX_OUTPUT_CHARS);
    expect(out.endsWith('line b')).toBe(true);
    expect(lastOutput('short')).toBe('short');
  });
});
