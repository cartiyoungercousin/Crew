import { describe, expect, it } from 'vitest';
import type { MonitorAgent } from './monitor';
import { nextNeeds } from './nextNeeds';

const agent = (id: string, visual: string, approvalTs: number[] = []): MonitorAgent =>
  ({
    config: { id, name: id, color: '#fff', adapter: 'claude' },
    visual,
    pendingApprovals: approvalTs.map((ts, i) => ({ id: `${id}-${i}`, ts })),
  }) as unknown as MonitorAgent;

describe('nextNeeds', () => {
  it('picks the agent whose request has waited longest', () => {
    const list = [agent('a', 'needs_approval', [200]), agent('b', 'needs_approval', [100, 300])];
    expect(nextNeeds(list)).toBe('b');
  });
  it('prefers a waiting request over an error', () => {
    expect(nextNeeds([agent('e', 'error'), agent('a', 'needs_approval', [500])])).toBe('a');
  });
  it('counts a watched session at its own prompt, by how long it has waited', () => {
    const terminal = {
      ...agent('t', 'needs_approval'),
      terminalWait: { waitId: 'c', kind: 'question' as const, text: '?', ts: 150 },
    };
    expect(nextNeeds([agent('e', 'error'), terminal])).toBe('t');
    expect(nextNeeds([agent('a', 'needs_approval', [200]), terminal])).toBe('t');
    expect(nextNeeds([terminal, agent('a', 'needs_approval', [100])])).toBe('a');
  });
  it('falls back to the first agent in an error state', () => {
    expect(nextNeeds([agent('x', 'idle'), agent('e1', 'error'), agent('e2', 'error')])).toBe('e1');
  });
  it('is null when nothing needs anyone', () => {
    expect(nextNeeds([agent('x', 'idle')])).toBeNull();
    expect(nextNeeds([])).toBeNull();
  });
});
