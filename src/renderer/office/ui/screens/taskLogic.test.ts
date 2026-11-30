import { describe, expect, it } from 'vitest';
import type { AgentState } from '@shared/agent';
import type { Task } from '@shared/tasks';
import {
  assignCostLine,
  assignQuestion,
  canAddCard,
  dropCheck,
  editChanged,
  groupTasks,
  onItLabel,
  refusalText,
} from './taskLogic';

function agent(
  adapter: 'claude-code' | 'external' | 'mock',
  busy: boolean,
): Pick<AgentState, 'config' | 'busy'> {
  return { config: { adapter } as AgentState['config'], busy };
}

function task(id: string, status: Task['status'], createdAt: number): Task {
  return { id, title: id, body: '', createdAt, status, agentId: null, turnId: null };
}

describe('dropCheck', () => {
  it('accepts an idle agent of the owner', () => {
    expect(dropCheck(agent('claude-code', false))).toEqual({ ok: true });
    expect(dropCheck(agent('mock', false))).toEqual({ ok: true });
  });

  it('refuses a terminal session, a busy agent and nobody', () => {
    expect(dropCheck(agent('external', false))).toEqual({ ok: false, reason: 'terminal' });
    expect(dropCheck(agent('external', true))).toEqual({ ok: false, reason: 'terminal' });
    expect(dropCheck(agent('claude-code', true))).toEqual({ ok: false, reason: 'busy' });
    expect(dropCheck(undefined)).toEqual({ ok: false, reason: 'missing' });
    expect(dropCheck(null)).toEqual({ ok: false, reason: 'missing' });
  });

  it('says why in plain words', () => {
    expect(refusalText('busy', 'Scout')).toContain('Scout is busy');
    expect(refusalText('terminal', 'Scout')).toContain('terminal');
    expect(refusalText('missing', 'Scout')).toContain('not in the office');
  });
});

describe('cards', () => {
  it('groups by status, newest first', () => {
    const groups = groupTasks([
      task('a', 'inbox', 1),
      task('b', 'done', 2),
      task('c', 'inbox', 3),
      task('d', 'assigned', 4),
    ]);
    expect(groups.inbox.map((t) => t.id)).toEqual(['c', 'a']);
    expect(groups.assigned.map((t) => t.id)).toEqual(['d']);
    expect(groups.done.map((t) => t.id)).toEqual(['b']);
  });

  it('adds a card only with a title', () => {
    expect(canAddCard('')).toBe(false);
    expect(canAddCard('   ')).toBe(false);
    expect(canAddCard('Fix it')).toBe(true);
    expect(canAddCard('x'.repeat(201))).toBe(false);
  });

  it('knows when an edit changed something', () => {
    const t = { title: 'A', body: 'text' };
    expect(editChanged(t, 'A', 'text')).toBe(false);
    expect(editChanged(t, ' A ', 'text ')).toBe(false);
    expect(editChanged(t, 'B', 'text')).toBe(true);
    expect(editChanged(t, 'A', '')).toBe(true);
    expect(editChanged(t, '  ', 'text')).toBe(false);
  });

  it('writes the fixed sentences', () => {
    expect(onItLabel('Scout')).toBe('On it: Scout');
    expect(onItLabel(null)).toBe('On it: Removed agent');
    expect(assignQuestion('Fix it', 'Scout')).toBe('Assign “Fix it” to Scout?');
    expect(assignCostLine('Scout')).toBe('This starts 1 turn for Scout.');
  });
});
