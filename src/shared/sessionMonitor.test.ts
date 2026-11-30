import { describe, expect, it } from 'vitest';
import type { AgentConfig } from './agent';
import { createAgentState } from './agentReducer';
import {
  compactionText,
  contextLabel,
  contextLevel,
  contextPercent,
  formatWindow,
  hasMonitorData,
  limitText,
  shortModel,
  testText,
  todoSummary,
  todoText,
} from './sessionMonitor';

const config: AgentConfig = {
  id: 'a',
  name: 'A',
  role: 'r',
  color: '#fff',
  voice: null,
  voiceMuted: true,
  workspacePath: '/w',
  model: null,
  adapter: 'external',
  permissionProfile: 'ask',
};

describe('context meter', () => {
  it('formats windows', () => {
    expect(formatWindow(200_000)).toBe('200k');
    expect(formatWindow(1_000_000)).toBe('1M');
    expect(formatWindow(1_500_000)).toBe('1.5M');
    expect(formatWindow(850)).toBe('850');
    expect(formatWindow(0)).toBe('0');
    expect(formatWindow(NaN)).toBe('0');
  });

  it('shows "62% of 200k"', () => {
    expect(contextLabel({ used: 124_000, window: 200_000 })).toBe('62% of 200k');
    expect(contextLabel({ used: 90_000, window: 1_000_000 })).toBe('9% of 1M');
  });

  it('clamps and survives a zero window', () => {
    expect(contextPercent({ used: 500_000, window: 200_000 })).toBe(100);
    expect(contextPercent({ used: 5, window: 0 })).toBe(0);
    expect(contextPercent({ used: -5, window: 10 })).toBe(0);
  });

  it('has color levels', () => {
    expect(contextLevel({ used: 50, window: 100 })).toBe('ok');
    expect(contextLevel({ used: 70, window: 100 })).toBe('warn');
    expect(contextLevel({ used: 90, window: 100 })).toBe('high');
  });
});

describe('model and todos', () => {
  it('shortens model ids it understands', () => {
    expect(shortModel('claude-sonnet-5-5')).toBe('Sonnet 5.5');
    expect(shortModel('claude-opus-5')).toBe('Opus 5');
    expect(shortModel('claude-opus-5-5[1m]')).toBe('Opus 5.5 (1M)');
    expect(shortModel('something-else')).toBe('something-else');
  });

  it('summarizes the list and picks the right text', () => {
    expect(todoSummary([])).toBe('none yet');
    expect(
      todoSummary([
        { content: 'a', status: 'completed' },
        { content: 'b', status: 'pending' },
      ]),
    ).toBe('1/2 done');
    expect(
      todoText({ content: 'Run tests', status: 'in_progress', activeForm: 'Running tests' }),
    ).toBe('Running tests');
    expect(todoText({ content: 'Run tests', status: 'pending', activeForm: 'Running tests' })).toBe(
      'Run tests',
    );
    expect(todoText({ content: 'Run tests', status: 'in_progress' })).toBe('Run tests');
  });
});

describe('limit, test and compaction text', () => {
  const NOW = new Date(2026, 10, 18, 9, 0).getTime();

  it('words a usage limit with the reset time', () => {
    const resetsAt = new Date(2026, 10, 18, 15, 40).getTime();
    expect(limitText({ status: 'rejected', resetsAt, turnId: 't', ts: NOW }, NOW)).toBe(
      'Usage limit reached · resets 15:40',
    );
    expect(
      limitText({ status: 'warning', limitType: 'five_hour', turnId: 't', ts: NOW }, NOW),
    ).toBe('Close to your usage limit (5-hour)');
  });

  it('shows test results as a tick or a cross with the command', () => {
    expect(testText({ passed: true, command: 'npm test', ts: 1, toolUseId: 'a' })).toBe(
      '✓ npm test',
    );
    expect(testText({ passed: false, command: 'vitest', ts: 1, toolUseId: 'a' })).toBe('✗ vitest');
  });

  it('words compaction', () => {
    expect(compactionText({ compacting: true, lastCompactionTs: null })).toBe('Compacting…');
    expect(compactionText({ compacting: false, lastCompactionTs: null })).toBe('');
    expect(compactionText({ compacting: false, lastCompactionTs: NOW })).toBe('Compacted 09:00');
  });
});

describe('hasMonitorData', () => {
  it('is false for a fresh agent and true once anything is known', () => {
    const fresh = createAgentState(config);
    expect(hasMonitorData(fresh)).toBe(false);
    expect(hasMonitorData({ ...fresh, model: 'm' })).toBe(true);
    expect(hasMonitorData({ ...fresh, todos: [{ content: 'a', status: 'pending' }] })).toBe(true);
    expect(hasMonitorData({ ...fresh, compacting: true })).toBe(true);
    expect(hasMonitorData({ ...fresh, lastCompactionTs: 5 })).toBe(true);
  });
});
