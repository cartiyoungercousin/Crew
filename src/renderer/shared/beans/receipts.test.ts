import { describe, expect, it } from 'vitest';
import {
  dayHeading,
  receiptTerms,
  streakText,
  upkeepSentence,
  earnedOn,
  formatReceipt,
  groupReceipts,
  previousDay,
  receiptSum,
  receiptText,
  streakInfo,
  type ReceiptContext,
} from './receipts';
import { row, turn } from './kit.testutil';

const names: Record<string, string> = { scout: 'Scout', mika: 'Mika' };
const ctx = (titles: Record<string, string> = {}): ReceiptContext => ({
  agentName: (id) => names[id] ?? null,
  taskTitle: (e) => titles[e.id] ?? null,
});

describe('formatReceipt: the sentence and the sum', () => {
  it('writes a finished turn like the receipts in the plan', () => {
    const e = turn({ id: 't1' });
    const r = formatReceipt(e, ctx({ t1: 'fix login bug' }));
    expect(r.title).toBe('Scout finished fix login bug');
    expect(receiptSum(r)).toBe('+10 +6 files +2 commands = +18');
    expect(receiptText(r)).toBe('Scout finished fix login bug · +10 +6 files +2 commands = +18');
  });

  it('says "a task" when this window never saw the title, and "An agent" when the agent was let go', () => {
    expect(formatReceipt(turn(), ctx()).title).toBe('Scout finished a task');
    expect(formatReceipt(turn({ agentId: 'gone' }), ctx()).title).toBe('An agent finished a task');
  });

  it('shortens a long task title', () => {
    const long =
      'Refactor the whole authentication flow so that sessions survive a restart and cookies rotate';
    const r = formatReceipt(turn({ id: 'x' }), ctx({ x: long }));
    expect(r.title.length).toBeLessThanOrEqual('Scout finished '.length + 48);
    expect(r.title.endsWith('…')).toBe(true);
  });

  it('shows the comfort bonus as its own term', () => {
    const e = row('turn_done', [
      { label: 'Done', amount: 10 },
      { label: '4 files', amount: 8 },
      { label: 'Comfort +12%', amount: 2 },
    ]);
    const r = formatReceipt(e, ctx());
    expect(receiptSum(r)).toBe('+10 +8 files +2 comfort = +20');
    expect(r.parts[2]!.detail).toBe('Comfort +12%');
    expect(r.note).toBeNull();
  });

  it('shows the busy-day halving and explains it', () => {
    const e = row('turn_done', [
      { label: 'Done', amount: 10 },
      { label: '2 files', amount: 4 },
      { label: 'Busy day (half)', amount: -7 },
    ]);
    const r = formatReceipt(e, ctx());
    expect(receiptSum(r)).toBe('+10 +4 files −7 busy day = +7');
    expect(r.note).toMatch(/after 60 finished tasks/);
  });

  it('keeps a one-line reward to the number alone', () => {
    const e = row('review_accepted', [{ label: 'Review accepted', amount: 25 }]);
    const r = formatReceipt(e, ctx());
    expect(r.title).toBe('You accepted Scout’s review');
    expect(receiptSum(r)).toBe('+25');
    expect(receiptText(r)).toBe('You accepted Scout’s review · +25');
  });

  it('writes the first brew with its streak', () => {
    const e = row('daily_first', [
      { label: 'First task today', amount: 10 },
      { label: '3-day streak', amount: 10 },
    ]);
    const r = formatReceipt(e, ctx());
    expect(r.title).toBe('First brew of the day');
    expect(receiptSum(r)).toBe('+10 first task +10 streak = +20');
  });

  it('answers a request without ever saying allow or deny', () => {
    const e = row('approval_quick', [{ label: 'Quick answer', amount: 2 }]);
    const r = formatReceipt(e, ctx());
    expect(r.title).toBe('You answered Scout’s request');
    expect(receiptText(r)).not.toMatch(/allow|deny|denied|approve/i);
  });

  it('covers every earn reason with a sentence', () => {
    const cases: [Parameters<typeof row>[0], string][] = [
      ['tests_green', 'Scout got the tests passing'],
      ['handoff_delivered', 'Scout picked up a handoff'],
      ['workflow_done', 'A workflow run finished'],
    ];
    for (const [reason, title] of cases) {
      const r = formatReceipt(row(reason, [{ label: 'x', amount: 5 }]), ctx());
      expect(r.title).toBe(title);
      expect(r.kind).toBe('earn');
    }
    const ach = formatReceipt(
      row('achievement', [{ label: 'Pass it on', amount: 50 }], { agentId: null }),
      ctx(),
    );
    expect(ach.title).toBe('Achievement: Pass it on');
  });

  it('writes spending as the item, with a negative total and no terms', () => {
    const buy = formatReceipt(
      row('purchase', [{ label: 'Reading lamp', amount: -120 }], { agentId: null }),
      ctx(),
    );
    expect(buy.title).toBe('Bought Reading lamp');
    expect(buy.kind).toBe('spend');
    expect(buy.parts).toEqual([]);
    expect(receiptSum(buy)).toBe('−120');
    const up = formatReceipt(
      row('tier_upgrade', [{ label: 'Upgrade to Villa', amount: -3000 }], { agentId: null }),
      ctx(),
    );
    expect(up.title).toBe('Upgrade to Villa');
    const back = formatReceipt(
      row('refund', [{ label: 'Refund: Upgrade to Villa', amount: 3000 }], { agentId: null }),
      ctx(),
    );
    expect(back.kind).toBe('credit');
  });
});

describe('days', () => {
  it('names today, yesterday and older days', () => {
    expect(dayHeading('2026-11-18', '2026-11-18')).toBe('Today');
    expect(dayHeading('2026-11-17', '2026-11-18')).toBe('Yesterday');
    expect(dayHeading('2026-11-16', '2026-11-18')).toBe('Mon 16 Nov');
    expect(dayHeading('2026-03-01', '2026-11-18')).toBe('Sun 1 Mar');
  });

  it('steps back across a month and a year', () => {
    expect(previousDay('2026-03-01')).toBe('2026-02-28');
    expect(previousDay('2026-01-01')).toBe('2025-12-31');
    expect(dayHeading('2026-02-28', '2026-03-01')).toBe('Yesterday');
  });
});

describe('groupReceipts', () => {
  const day = (d: string, ts: number) => ({ day: d, ts: Date.UTC(2026, 10, 18, 9) + ts });
  const receipts = [
    turn({ id: 'a', agentId: 'scout', ...day('2026-11-18', 1000) }),
    turn({ id: 'b', agentId: 'mika', ...day('2026-11-18', 5000) }),
    turn({ id: 'c', agentId: 'scout', ...day('2026-11-18', 9000) }),
    row('workflow_done', [{ label: 'Workflow done', amount: 20 }], {
      id: 'w',
      agentId: null,
      ...day('2026-11-18', 3000),
    }),
    row('purchase', [{ label: 'Lamp', amount: -40 }], {
      id: 'p',
      agentId: null,
      ...day('2026-11-18', 7000),
    }),
    turn({ id: 'd', agentId: 'scout', ...day('2026-11-17', 2000) }),
  ].map((e) => formatReceipt(e, ctx()));

  it('lists the newest day first, then one group per agent (latest first), the office, then spending', () => {
    const days = groupReceipts(receipts, '2026-11-18', (id) => names[id] ?? null);
    expect(days.map((d) => d.heading)).toEqual(['Today', 'Yesterday']);
    expect(days[0]!.groups.map((g) => g.name)).toEqual(['Scout', 'Mika', 'Office', 'Spending']);
    expect(days[0]!.groups[0]!.rows.map((r) => r.id)).toEqual(['c', 'a']);
  });

  it('adds up what each agent earned, and what the day earned and spent', () => {
    const [today] = groupReceipts(receipts, '2026-11-18', (id) => names[id] ?? null);
    expect(today!.groups.find((g) => g.name === 'Scout')!.subtotal).toBe(36);
    expect(today!.groups.find((g) => g.name === 'Office')!.subtotal).toBe(20);
    expect(today!.groups.find((g) => g.name === 'Spending')!.subtotal).toBe(40);
    expect(today!.earned).toBe(18 + 18 + 18 + 20);
    expect(today!.spent).toBe(40);
  });

  it('names a group for an agent that was let go', () => {
    const [d] = groupReceipts(
      [formatReceipt(turn({ agentId: 'gone' }), ctx())],
      '2026-11-18',
      () => null,
    );
    expect(d!.groups[0]!.name).toBe('Former agent');
  });

  it('puts achievements with the office, not with the agent that happened to be there', () => {
    const ach = formatReceipt(
      row('achievement', [{ label: 'x', amount: 50 }], { agentId: 'scout' }),
      ctx(),
    );
    const [d] = groupReceipts([ach], '2026-11-18', (id) => names[id] ?? null);
    expect(d!.groups[0]!.name).toBe('Office');
  });
});

describe('earnedOn', () => {
  it('sums only today’s earnings: no spending, no refund, no other day', () => {
    const rows = [
      turn(),
      turn(),
      row('purchase', [{ label: 'Lamp', amount: -40 }]),
      row('refund', [{ label: 'Refund', amount: 100 }]),
      turn({ day: '2026-11-17' }),
    ];
    expect(earnedOn(rows, '2026-11-18')).toBe(36);
    expect(earnedOn([], '2026-11-18')).toBe(0);
  });
});

describe('streakInfo', () => {
  const brew = (d: string, days: number, ts: number) =>
    row(
      'daily_first',
      days > 1
        ? [
            { label: 'First task today', amount: 10 },
            { label: `${days}-day streak`, amount: Math.min(50, (days - 1) * 5) },
          ]
        : [{ label: 'First task today', amount: 10 }],
      { day: d, ts },
    );

  it('is null with no first-brew row', () => {
    expect(streakInfo([turn()], '2026-11-18')).toBeNull();
  });

  it('reads the run from today’s first brew and says what tomorrow’s pays', () => {
    const info = streakInfo([brew('2026-11-18', 3, 3), brew('2026-11-17', 2, 2)], '2026-11-18')!;
    expect(info).toEqual({ days: 3, doneToday: true, nextBonus: 25 });
  });

  it('keeps yesterday’s run alive until today’s first brew, and says what it will pay', () => {
    const info = streakInfo([brew('2026-11-17', 4, 1)], '2026-11-18')!;
    expect(info).toEqual({ days: 4, doneToday: false, nextBonus: 30 });
  });

  it('a missed day ends the run: 0 days, and the next first brew pays the plain 10', () => {
    const info = streakInfo([brew('2026-11-15', 6, 1)], '2026-11-18')!;
    expect(info).toEqual({ days: 0, doneToday: false, nextBonus: 10 });
  });

  it('a first-ever brew is day 1', () => {
    expect(streakInfo([brew('2026-11-18', 1, 1)], '2026-11-18')).toEqual({
      days: 1,
      doneToday: true,
      nextBonus: 15,
    });
  });

  it('caps the bonus at 60 (10 + 50)', () => {
    expect(streakInfo([brew('2026-11-18', 30, 1)], '2026-11-18')!.nextBonus).toBe(60);
  });
});

describe('local dates and times', () => {
  it('writes a short date and a 12-hour clock from the local fields', async () => {
    const { shortDate, clockTime } = await import('./receipts');
    expect(shortDate(new Date(2026, 10, 18, 12).getTime())).toBe('18 Nov');
    expect(shortDate(new Date(2026, 0, 3, 23, 59).getTime())).toBe('3 Jan');
    expect(clockTime(new Date(2026, 10, 18, 14, 5).getTime())).toBe('2:05 pm');
    expect(clockTime(new Date(2026, 10, 18, 0, 30).getTime())).toBe('12:30 am');
    expect(clockTime(new Date(2026, 10, 18, 12, 0).getTime())).toBe('12:00 pm');
    expect(clockTime(new Date(2026, 10, 18, 9, 41).getTime())).toBe('9:41 am');
  });
});

describe('upkeepSentence and receiptTerms', () => {
  it('makes the economy’s clause a sentence for the day', () => {
    const u = { day: '2026-11-18', tokens: 42_000, line: 'the office drank 42k tokens of coffee' };
    expect(upkeepSentence(u, '2026-11-18')).toBe('The office drank 42k tokens of coffee today.');
    expect(upkeepSentence({ ...u, day: '2026-11-17' }, '2026-11-18')).toBe(
      'The office drank 42k tokens of coffee yesterday.',
    );
    expect(
      upkeepSentence(
        { ...u, tokens: 0, line: 'the office drank 0 tokens of coffee' },
        '2026-11-18',
      ),
    ).toBe('The office hasn’t had any coffee yet today.');
    expect(upkeepSentence(null, '2026-11-18')).toBeNull();
  });

  it('never talks about Beans being spent on it: it is only a line', () => {
    const u = { day: '2026-11-18', tokens: 1, line: 'the office drank 1 tokens of coffee' };
    expect(upkeepSentence(u, '2026-11-18')).not.toMatch(/beans|cost|charge|pay/i);
  });

  it('gives the terms without the total, and nothing for a one-term receipt', () => {
    expect(receiptTerms(formatReceipt(turn(), ctx()))).toBe('+10 +6 files +2 commands');
    expect(
      receiptTerms(
        formatReceipt(row('review_accepted', [{ label: 'Review accepted', amount: 25 }]), ctx()),
      ),
    ).toBe('');
  });
});

describe('streakText', () => {
  it('is quiet, says what the next first brew pays, and never scolds', () => {
    expect(streakText(null)).toBeNull();
    expect(streakText({ days: 3, doneToday: true, nextBonus: 25 })).toBe(
      'Day 3 in a row. Tomorrow’s first brew pays 25.',
    );
    expect(streakText({ days: 1, doneToday: true, nextBonus: 15 })).toBe(
      'First brew done. Tomorrow’s pays 15.',
    );
    expect(streakText({ days: 4, doneToday: false, nextBonus: 30 })).toBe(
      '4 days in a row. Today’s first brew pays 30.',
    );
    expect(streakText({ days: 1, doneToday: false, nextBonus: 15 })).toBe(
      '1 day in a row. Today’s first brew pays 15.',
    );
    expect(streakText({ days: 0, doneToday: false, nextBonus: 10 })).toBe(
      'Today’s first brew pays 10.',
    );
    for (const info of [
      { days: 0, doneToday: false, nextBonus: 10 },
      { days: 9, doneToday: false, nextBonus: 55 },
    ]) {
      expect(streakText(info)).not.toMatch(/lose|lost|miss|break|broke|don.t|hurry/i);
    }
  });
});
