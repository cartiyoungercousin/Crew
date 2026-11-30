import { describe, expect, it } from 'vitest';
import { EventScript } from './runFixture';
import { RunBuilder } from './runRecord';
import type { AgentEvent } from './events';
import { buildWrapped } from './wrapped/build';
import { foldTurn } from './wrapped/fold';
import { cardModel } from './wrapped/card';

const META = { agentName: 'Agent 1', roomId: 'room-1', terminal: true };
const usage = (output: number) => ({ input: 10, cacheRead: 100, cacheWrite: 5, output });

function build(script: EventScript): RunBuilder {
  const first = script.events[0] as Extract<AgentEvent, { type: 'turn_start' }>;
  const builder = new RunBuilder(first, META);
  for (const event of script.events.slice(1)) builder.push(event);
  return builder;
}

describe('RunBuilder: usage of a terminal session', () => {
  it('keeps the running total from turn_usage when the turn ends without usage', () => {
    const s = new EventScript().start('Prepare the release');
    s.push('turn_usage', { usage: usage(20) });
    s.push('turn_usage', { usage: usage(70) });
    s.wait(100).end('done');
    expect(build(s).turn.usage).toEqual(usage(70));
  });

  it('ignores a helper-scoped total (the lead already counts it)', () => {
    const s = new EventScript().start('Prepare the release');
    s.push('turn_usage', { usage: usage(20) });
    s.push('turn_usage', { usage: usage(9999) }, 'helper-1');
    s.wait(100).end('done');
    expect(build(s).turn.usage).toEqual(usage(20));
  });

  it('takes a late total that arrives after the turn ended (the transcript lags the Stop hook)', () => {
    const s = new EventScript().start('Prepare the release');
    s.wait(100).end('done');
    const builder = build(s);
    expect(builder.turn.usage).toBeUndefined();
    const late = new EventScript().push('turn_usage', { usage: usage(40) });
    builder.push(late);
    expect(builder.turn.usage).toEqual(usage(40));
  });

  it('feeds the Wrapped tokens hero for a terminal turn', () => {
    const s = new EventScript().start('Prepare the release');
    s.push('turn_usage', { usage: { input: 1000, cacheRead: 9000, cacheWrite: 0, output: 2000 } });
    s.wait(60_000).end('done');
    const turn = build(s).turn;
    const now = turn.endedAt! + 60_000;
    const stats = buildWrapped(
      {
        turns: [foldTurn(turn)],
        beansByDay: {},
        achievementTimes: [],
        roomLevels: {},
        historyFull: false,
      },
      'all',
      { now },
    );
    expect(stats.tokens?.total).toBe(12_000);
    expect(cardModel(stats, { now })?.hero).toMatchObject({
      kind: 'tokens',
      value: '12k',
      label: 'tokens spent',
    });
  });
});
