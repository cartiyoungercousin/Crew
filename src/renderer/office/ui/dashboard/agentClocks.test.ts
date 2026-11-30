import { describe, expect, it } from 'vitest';
import type { AgentEvent } from '@shared/events';
import { ClockTracker } from './agentClocks';

const agent = (visual: string, id = 'a') =>
  ({ config: { id }, visual }) as Parameters<ClockTracker['observe']>[0];

const turnStart = (ts: number, parentId?: string): AgentEvent => ({
  seq: ts,
  agentId: 'a',
  turnId: 't',
  ts,
  type: 'turn_start',
  payload: { userMessage: 'go' },
  ...(parentId ? { parentId } : {}),
});
const turnEnd = (ts: number): AgentEvent => ({
  seq: ts,
  agentId: 'a',
  turnId: 't',
  ts,
  type: 'turn_end',
  payload: { reason: 'done' },
});
const thinking = (ts: number): AgentEvent => ({
  seq: ts,
  agentId: 'a',
  turnId: 't',
  ts,
  type: 'thinking',
  payload: {},
});

describe('what the window saw of an agent', () => {
  it('a snapshot knows nothing of the time: the state is seen, not its start', () => {
    const t = new ClockTracker();
    t.observe(agent('editing'), null, 5000);
    expect(t.all().get('a')).toEqual({
      visual: 'editing',
      since: null,
      turnStartedAt: null,
      turnEndedAt: null,
    });
  });

  it('stamps a state change with the event time, and keeps it while the state holds', () => {
    const t = new ClockTracker();
    t.observe(agent('idle'), null, 1);
    t.observe(agent('thinking'), turnStart(100));
    expect(t.all().get('a')).toMatchObject({ visual: 'thinking', since: 100, turnStartedAt: 100 });
    // more events in the same state do not move it
    t.observe(agent('thinking'), thinking(150));
    expect(t.all().get('a')!.since).toBe(100);
    t.observe(agent('editing'), thinking(200));
    expect(t.all().get('a')!.since).toBe(200);
  });

  it('tracks a turn from start to end, and a new turn clears the old end', () => {
    const t = new ClockTracker();
    t.observe(agent('idle'), null, 1);
    t.observe(agent('thinking'), turnStart(100));
    t.observe(agent('done'), turnEnd(400));
    expect(t.all().get('a')).toMatchObject({ turnStartedAt: 100, turnEndedAt: 400, since: 400 });
    t.observe(agent('thinking'), turnStart(900));
    expect(t.all().get('a')).toMatchObject({ turnStartedAt: 900, turnEndedAt: null, since: 900 });
  });

  it('a replay is no turn: it sets neither a start nor an end', () => {
    const t = new ClockTracker();
    t.observe(agent('idle'), null, 1);
    t.observe(agent('thinking'), { ...turnStart(100), replay: true });
    t.observe(agent('done'), { ...turnEnd(101), replay: true });
    expect(t.all().get('a')).toMatchObject({ turnStartedAt: null, turnEndedAt: null });
  });

  it("a helper's turn events do not start or end the agent's own turn", () => {
    const t = new ClockTracker();
    t.observe(agent('thinking'), turnStart(100));
    t.observe(agent('thinking'), turnStart(500, 'helper-1'));
    expect(t.all().get('a')!.turnStartedAt).toBe(100);
  });

  it('a change that arrives without an event time (a settings update) is stamped with now', () => {
    const t = new ClockTracker();
    t.observe(agent('idle'), null, 1);
    t.observe(agent('error'), null, 777);
    expect(t.all().get('a')!.since).toBe(777);
  });

  it('forgets an agent that is gone, and keeps the others apart', () => {
    const t = new ClockTracker();
    t.observe(agent('idle', 'a'), null, 1);
    t.observe(agent('idle', 'b'), null, 1);
    t.forget('a');
    expect([...t.all().keys()]).toEqual(['b']);
  });
});
