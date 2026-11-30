import { describe, expect, it } from 'vitest';
import type { AgentState } from './agent';
import { buildStrip, monogramOf, waitText } from './stripModel';

function agent(
  id: string,
  name: string,
  visual: string,
  pending: number[] = [],
  adapter = 'claude-cli',
): AgentState {
  return {
    config: { id, name, color: '#74b9e8', adapter },
    visual,
    pendingApprovals: pending.map((ts, i) => ({ requestId: `${id}-${i}`, ts })),
  } as unknown as AgentState;
}

describe('the strip rows', () => {
  const now = 1_000_000;

  it('puts the agents that need you first (longest wait first), then errors, working, the rest', () => {
    const model = buildStrip(
      [
        agent('a', 'Idle one', 'idle'),
        agent('b', 'Worker', 'editing'),
        agent('c', 'Broken', 'error'),
        agent('d', 'Asker new', 'needs_approval', [now - 5_000]),
        agent('e', 'Asker old', 'needs_approval', [now - 90_000]),
      ],
      now,
    );
    expect(model.rows.map((r) => r.agentId)).toEqual(['e', 'd', 'c', 'b', 'a']);
    expect(model.needsYou).toBe(2);
    expect(model.errors).toBe(1);
    expect(model.rows[0]!.waitedMs).toBe(90_000);
  });

  it('keeps the agents in their own order inside a rank (nothing jumps around)', () => {
    const model = buildStrip(
      [agent('1', 'A', 'idle'), agent('2', 'B', 'idle'), agent('3', 'C', 'idle')],
      now,
    );
    expect(model.rows.map((r) => r.agentId)).toEqual(['1', '2', '3']);
  });

  it('says the state in words, never by colour alone', () => {
    const model = buildStrip(
      [agent('a', 'A', 'needs_approval', [now]), agent('b', 'B', 'error')],
      now,
    );
    expect(model.rows.map((r) => r.text)).toEqual(['Waiting for you', 'Error']);
  });

  it('shows at most ten rows and counts the rest', () => {
    const many = Array.from({ length: 14 }, (_, i) => agent(String(i), `Agent ${i}`, 'idle'));
    const model = buildStrip(many, now);
    expect(model.rows).toHaveLength(10);
    expect(model.more).toBe(4);
    expect(model.total).toBe(14);
  });

  it('marks a terminal session', () => {
    expect(buildStrip([agent('t', 'T', 'idle', [], 'external')], now).rows[0]!.terminal).toBe(true);
    expect(buildStrip([agent('t', 'T', 'idle')], now).rows[0]!.terminal).toBe(false);
  });
});

describe('monograms and waits', () => {
  it('takes the first letters of up to two words', () => {
    expect(monogramOf('Scout')).toBe('S');
    expect(monogramOf('scout cloud')).toBe('SC');
    expect(monogramOf('  Terminal · atlas-site ')).toBe('TA');
    expect(monogramOf('')).toBe('?');
    expect(monogramOf('!!!')).toBe('?');
  });

  it('marks an agent that looks off track with its reason, without making it "need you", and lists it ahead of its kind', () => {
    const alert = {
      id: 'w|x',
      agentId: 'w2',
      kind: 'failing' as const,
      reason: '`npm test` failed 4 times in a row',
      since: 1,
    };
    const model = buildStrip(
      [agent('w1', 'Calm', 'running'), agent('w2', 'Stuck', 'running')],
      1_000_000,
      undefined,
      [alert],
    );
    expect(model.rows.map((r) => r.agentId)).toEqual(['w2', 'w1']);
    expect(model.rows[0]!.offTrack).toBe('`npm test` failed 4 times in a row');
    expect(model.rows[0]!.needsYou).toBe(false);
    expect(model.rows[1]!.offTrack).toBeNull();
    expect(model.needsYou).toBe(0);
  });

  it('writes a wait in the shortest honest words', () => {
    expect(waitText(0)).toBe('0 s');
    expect(waitText(45_000)).toBe('45 s');
    expect(waitText(120_000)).toBe('2 min');
    expect(waitText(3_900_000)).toBe('1 h 5 min');
  });
});
