import { describe, expect, it } from 'vitest';
import {
  SESSIONS_KEY,
  aggregateTokens,
  bucketDetail,
  bucketText,
  emptyBucket,
  localDayStart,
  tokenFresh,
  tokenTotal,
  type UsageRow,
} from './tokenStats';

const at = (d: number, h = 12, m = 0) => new Date(2026, 10, d, h, m).getTime(); // November 2026, local time
const NOW = at(23, 15, 30);

const u = (input: number, output: number, cacheRead = 0, cacheWrite = 0) => ({
  input,
  output,
  cacheRead,
  cacheWrite,
});

const row = (patch: Partial<UsageRow> & { usage?: ReturnType<typeof u> }): UsageRow => {
  const { usage, ...rest } = patch;
  return {
    agentId: 'a1',
    roomId: 'room-1',
    startedAt: at(23, 9),
    endedAt: at(23, 9, 5),
    outcome: 'done',
    ...(usage ? { extra: { usage } } : {}),
    ...rest,
  };
};

describe('totals of one usage', () => {
  it('all four add up; "new" is input and cache writes', () => {
    expect(tokenTotal(u(100, 20, 800, 50))).toBe(970);
    expect(tokenFresh(u(100, 20, 800, 50))).toBe(150);
  });
});

describe('local day boundaries', () => {
  it('localDayStart is local midnight, DST-safe by calendar step', () => {
    expect(localDayStart(at(23, 0, 1))).toBe(at(23, 0, 0));
    expect(localDayStart(at(23, 23, 59))).toBe(at(23, 0, 0));
    expect(localDayStart(at(23, 15), 6)).toBe(at(17, 0, 0));
    expect(localDayStart(at(2, 15), 6)).toBe(new Date(2026, 9, 27).getTime());
    expect(localDayStart(at(23, 15), -1)).toBe(at(24, 0, 0));
  });

  it('a turn that ended a minute after midnight is today; one that ended a minute before is not', () => {
    const stats = aggregateTokens(
      [
        row({ endedAt: at(23, 0, 1), usage: u(10, 1) }),
        row({ endedAt: at(22, 23, 59), usage: u(100, 10) }),
      ],
      NOW,
    );
    expect(stats.all.today.input).toBe(10);
    expect(stats.all.week.input).toBe(110);
    expect(stats.all.today.turns).toBe(1);
    expect(stats.all.week.turns).toBe(2);
  });

  it('the week is today and the six local days before; the seventh day back is out', () => {
    const stats = aggregateTokens(
      [
        row({ endedAt: at(17, 0, 0), usage: u(1, 0) }),
        row({ endedAt: at(16, 23, 59), usage: u(1000, 0) }), // one minute before
      ],
      NOW,
    );
    expect(stats.all.week.input).toBe(1);
  });

  it('a turn belongs to the day it ENDED on, even when it began the day before', () => {
    const stats = aggregateTokens(
      [row({ startedAt: at(22, 23, 50), endedAt: at(23, 0, 20), usage: u(5, 5) })],
      NOW,
    );
    expect(stats.all.today.output).toBe(5);
  });

  it('ignores a turn from the future and one that is still running', () => {
    const stats = aggregateTokens(
      [
        row({ endedAt: at(24, 0, 5), usage: u(9, 9) }),
        row({ outcome: 'running', endedAt: undefined, startedAt: at(23, 15), usage: u(7, 7) }),
      ],
      NOW,
    );
    expect(stats.all.week.turns).toBe(0);
  });
});

describe('per agent, per room and overall', () => {
  const rows: UsageRow[] = [
    row({ agentId: 'a1', roomId: 'room-1', usage: u(100, 10, 1000, 0) }),
    row({ agentId: 'a1', roomId: 'room-1', endedAt: at(20), startedAt: at(20), usage: u(50, 5) }),
    row({ agentId: 'a2', roomId: 'room-2', usage: u(200, 20) }),
    row({ agentId: 's1', roomId: null, usage: u(1, 1) }),
  ];

  it('adds each agent and room by day and week', () => {
    const stats = aggregateTokens(rows, NOW);
    expect(stats.byAgent.get('a1')!.today).toMatchObject({ input: 100, cacheRead: 1000, turns: 1 });
    expect(stats.byAgent.get('a1')!.week).toMatchObject({ input: 150, output: 15, turns: 2 });
    expect(stats.byRoom.get('room-2')!.today.input).toBe(200);
    expect(stats.byRoom.get('room-1')!.week.input).toBe(150);
    expect(stats.byRoom.get(SESSIONS_KEY)!.today.input).toBe(1);
    expect(stats.all.today.input).toBe(301);
    expect(stats.all.week.input).toBe(351);
  });

  it('the room key can come from the live agent (a room it was moved to)', () => {
    const stats = aggregateTokens(rows, NOW, {
      roomKeyOf: (r) => (r.agentId === 'a1' ? 'room-9' : 'x'),
    });
    expect(stats.byRoom.get('room-9')!.week.turns).toBe(2);
    expect(stats.byRoom.has('room-1')).toBe(false);
  });

  it('a turn with no usage is a turn but adds nothing, and the bucket says how many were measured', () => {
    const stats = aggregateTokens([row({ usage: u(10, 1) }), row({})], NOW);
    expect(stats.all.today).toMatchObject({ turns: 2, measured: 1, input: 10 });
    expect(bucketDetail(stats.all.today)).toBe(
      '10 new · 0 cached · 1 out · 1 of 2 turns reported their tokens',
    );
  });

  it('an empty window reads as a dash', () => {
    const stats = aggregateTokens([row({})], NOW); // terminal-style: no usage at all
    expect(bucketText(stats.all.today)).toBe('—');
    expect(bucketText(undefined)).toBe('—');
    expect(bucketText(emptyBucket())).toBe('—');
    expect(bucketDetail(stats.all.today)).toBe('1 turn, none reported its tokens');
    expect(bucketDetail(emptyBucket())).toBe('No turns yet');
  });

  it('text uses the compact form of the total', () => {
    const stats = aggregateTokens([row({ usage: u(1000, 200, 8000, 500) })], NOW);
    expect(bucketText(stats.all.today)).toBe('9.7k');
    expect(bucketDetail(stats.all.today)).toBe('1.5k new · 8k cached · 200 out · 1 turn');
  });
});
