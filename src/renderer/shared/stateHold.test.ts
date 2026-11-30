import { describe, expect, it } from 'vitest';
import type { AgentState, PendingApproval, VisualState } from '@shared/agent';
import { STEADY_MS, SteadyAgents, glanceHold, type Glance } from './stateHold';

const g = (visual: VisualState, label = '', needsYou = false): Glance => ({
  visual,
  label,
  needsYou,
});

describe('glanceHold', () => {
  it('shows the first state at once and a later one at once when the last change was long ago', () => {
    const h = glanceHold();
    expect(h.push(g('idle'), 0)).toEqual(g('idle'));
    expect(h.push(g('editing', 'Editing a.ts'), 5000)).toEqual(g('editing', 'Editing a.ts'));
  });

  it('never shows a state that came and went inside the dwell (busy, idle, busy again)', () => {
    const h = glanceHold();
    h.push(g('editing', 'Editing a.ts'), 0);
    expect(h.push(g('idle'), 300).visual).toBe('editing');
    expect(h.push(g('editing', 'Editing a.ts'), 600).visual).toBe('editing');
    expect(h.dueAt).toBeNull();
    expect(h.tick(2000)?.visual).toBe('editing');
  });

  it('shows the newest held state once the dwell is over, skipping the ones in between', () => {
    const h = glanceHold();
    h.push(g('thinking'), 0);
    h.push(g('reading', 'Reading a.ts'), 100);
    h.push(g('editing', 'Editing b.ts'), 200);
    expect(h.dueAt).toBe(STEADY_MS);
    expect(h.tick(STEADY_MS - 1)?.visual).toBe('thinking');
    expect(h.tick(STEADY_MS)?.visual).toBe('editing');
    expect(h.dueAt).toBeNull();
  });

  it('holds the words too: a status line changes at most once a second', () => {
    const h = glanceHold();
    h.push(g('editing', 'Editing a.ts'), 0);
    expect(h.push(g('editing', 'Editing b.ts'), 200).label).toBe('Editing a.ts');
    expect(h.push(g('editing', 'Editing c.ts'), 400).label).toBe('Editing a.ts');
    expect(h.tick(STEADY_MS)?.label).toBe('Editing c.ts');
  });

  it('a request for the owner shows at once, and so does its answer', () => {
    const h = glanceHold();
    h.push(g('editing', 'Editing a.ts'), 0);
    expect(h.push(g('needs_approval', 'Edit a.ts', true), 50)).toEqual(
      g('needs_approval', 'Edit a.ts', true),
    );
    // answered a moment later: the buddy must stop asking at once (it is clickable only while it
    // needs the user)
    expect(h.push(g('editing', 'Editing a.ts'), 120)).toEqual(g('editing', 'Editing a.ts'));
  });

  it('an error shows at once, and so does its end', () => {
    const h = glanceHold();
    h.push(g('running', 'npm test'), 0);
    expect(h.push(g('error', 'Error'), 10).visual).toBe('error');
    expect(h.push(g('thinking'), 20).visual).toBe('thinking');
  });
});

function agent(id: string, visual: VisualState, label = '', approvals = 0): AgentState {
  return {
    config: { id, name: id, color: '#888888' },
    visual,
    label,
    pendingApprovals: Array.from(
      { length: approvals },
      (_, i) => ({ requestId: `${id}:${i}`, ts: 1 }) as PendingApproval,
    ),
  } as unknown as AgentState;
}

describe('SteadyAgents', () => {
  it('keeps the agents as they are while nothing is held', () => {
    const book = new SteadyAgents();
    const list = [agent('a', 'idle'), agent('b', 'editing', 'Editing x')];
    const out = book.view(list, 0);
    expect(out[0]).toBe(list[0]);
    expect(out[1]).toBe(list[1]);
    expect(book.view(list, 10)).toBe(out);
  });

  it('a quick busy-idle-busy keeps the row as it was, and the strip order with it', () => {
    const book = new SteadyAgents();
    book.view([agent('a', 'editing', 'Editing x')], 0);
    const idle = book.view([agent('a', 'idle', 'Ready')], 300);
    expect(idle[0]!.visual).toBe('editing');
    expect(idle[0]!.label).toBe('Editing x');
    expect(book.dueAt()).toBe(STEADY_MS);
    const back = book.view([agent('a', 'editing', 'Editing x')], 500);
    expect(back[0]!.visual).toBe('editing');
    expect(book.dueAt()).toBeNull();
  });

  it('shows a held state when it is due, from the same list', () => {
    const book = new SteadyAgents();
    book.view([agent('a', 'editing', 'Editing x')], 0);
    const list = [agent('a', 'done', 'Done')];
    expect(book.view(list, 400)[0]!.visual).toBe('editing');
    expect(book.view(list, STEADY_MS + 1)[0]!.visual).toBe('done');
    expect(book.view(list, STEADY_MS + 1)[0]).toBe(list[0]);
  });

  it('an approval is never held back, and the approvals themselves are always the live ones', () => {
    const book = new SteadyAgents();
    book.view([agent('a', 'editing', 'Editing x')], 0);
    const asked = agent('a', 'editing', 'Edit x', 1);
    const out = book.view([asked], 100);
    expect(out[0]).toBe(asked);
    expect(out[0]!.pendingApprovals).toHaveLength(1);
  });

  it('forgets an agent that went away', () => {
    const book = new SteadyAgents();
    book.view([agent('a', 'editing', 'Editing x')], 0);
    book.view([agent('a', 'idle')], 100);
    expect(book.dueAt()).not.toBeNull();
    book.view([], 200);
    expect(book.dueAt()).toBeNull();
  });
});
