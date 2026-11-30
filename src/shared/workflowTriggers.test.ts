import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { triggerInputText, triggerMatches, type TriggerSignal } from './workflowArming';
import {
  buildCron,
  cronMatches,
  cronOccurrences,
  describeCron,
  describeTrigger,
  minCronGapMinutes,
  nextCronRun,
  parseCron,
  triggerNeedsIntegration,
  triggerProblem,
} from './workflowTriggers';

const at = (y: number, mo: number, d: number, h = 0, mi = 0) =>
  new Date(y, mo - 1, d, h, mi).getTime();

describe('cron', () => {
  it('parses five fields, lists, ranges, steps and Sunday as 0 or 7', () => {
    expect(parseCron('0 9 * * 1-5')).toMatchObject({
      minutes: [0],
      hours: [9],
      weekdays: [1, 2, 3, 4, 5],
    });
    expect(parseCron('*/15 * * * *')?.minutes).toEqual([0, 15, 30, 45]);
    expect(parseCron('0,30 8-10 * * *')).toMatchObject({ minutes: [0, 30], hours: [8, 9, 10] });
    expect(parseCron('0 0 1 */3 *')?.months).toEqual([1, 4, 7, 10]);
    expect(parseCron('0 0 * * 7')?.weekdays).toEqual([0]);
    expect(parseCron('5/20 * * * *')?.minutes).toEqual([5, 25, 45]);
  });

  it.each([
    '',
    '* * * *',
    '* * * * * *',
    '60 * * * *',
    '* 24 * * *',
    '* * 0 * *',
    '* * * 13 *',
    '*/0 * * * *',
    'a b c d e',
    '5-3 * * * *',
  ])('rejects %j', (bad) => expect(parseCron(bad)).toBeNull());

  it('finds the next run strictly after a time, in local time', () => {
    expect(nextCronRun('0 9 * * *', at(2026, 11, 18, 8, 59))).toBe(at(2026, 11, 18, 9, 0));
    expect(nextCronRun('0 9 * * *', at(2026, 11, 18, 9, 0))).toBe(at(2026, 11, 19, 9, 0));
    // Wed 18 Nov 2026: the next weekday morning after Friday 20 is Monday 23
    expect(nextCronRun('0 9 * * 1-5', at(2026, 11, 20, 9, 30))).toBe(at(2026, 11, 23, 9, 0));
    expect(nextCronRun('0 10 * * 1', at(2026, 11, 18, 0, 0))).toBe(at(2026, 11, 23, 10, 0));
    expect(nextCronRun('nonsense', 0)).toBeNull();
    expect(cronMatches(parseCron('30 14 * * *')!, new Date(at(2026, 5, 5, 14, 30)))).toBe(true);
    expect(cronMatches(parseCron('30 14 * * *')!, new Date(at(2026, 5, 5, 14, 31)))).toBe(false);
  });

  it('day-of-month OR day-of-week when both are given (the cron rule)', () => {
    const spec = parseCron('0 0 15 * 1')!;
    expect(cronMatches(spec, new Date(at(2026, 11, 15)))).toBe(true);
    expect(cronMatches(spec, new Date(at(2026, 11, 16)))).toBe(true); // a Monday
    expect(cronMatches(spec, new Date(at(2026, 11, 17)))).toBe(false);
  });

  it('lists the occurrences in (from, to] and measures the gap between runs', () => {
    expect(
      cronOccurrences('*/10 * * * *', at(2026, 11, 18, 9, 0), at(2026, 11, 18, 9, 35)),
    ).toEqual([at(2026, 11, 18, 9, 10), at(2026, 11, 18, 9, 20), at(2026, 11, 18, 9, 30)]);
    expect(cronOccurrences('0 9 * * *', at(2026, 11, 18, 9, 0), at(2026, 11, 18, 9, 59))).toEqual(
      [],
    );
    expect(minCronGapMinutes('*/5 * * * *', at(2026, 1, 1))).toBe(5);
    expect(minCronGapMinutes('* * * * *', at(2026, 1, 1))).toBe(1);
    expect(minCronGapMinutes('0 9 * * 1-5', at(2026, 1, 1))).toBe(24 * 60);
  });

  it('says it in friendly words, with the cron text underneath', () => {
    expect(describeCron('0 9 * * 1-5')).toBe('Weekdays at 09:00');
    expect(describeCron('0 9 * * *')).toBe('Every day at 09:00');
    expect(describeCron('0 10 * * 1')).toBe('Mondays at 10:00');
    expect(describeCron('0 16 * * 5')).toBe('Fridays at 16:00');
    expect(describeCron('0 10 * * 0,6')).toBe('Weekends at 10:00');
    expect(describeCron('0 10 * * 1,3')).toBe('Monday, Wednesday at 10:00');
    expect(describeCron('*/15 * * * *')).toBe('Every 15 minutes');
    expect(describeCron('0 * * * *')).toBe('Every hour');
    expect(describeCron('30 * * * *')).toBe('Every hour at :30');
    expect(describeCron('0 8 1 * *')).toBe('Day 1 of every month at 08:00');
    expect(describeCron('5 4 * 6 *')).toBe('Custom schedule (5 4 * 6 *)');
    expect(describeCron('nope')).toBe('Not a valid schedule');
  });

  it('the friendly picker builds the cron line', () => {
    expect(buildCron({ frequency: 'daily', hour: 9, minute: 5 })).toBe('5 9 * * *');
    expect(buildCron({ frequency: 'weekdays', hour: 9, minute: 0 })).toBe('0 9 * * 1-5');
    expect(buildCron({ frequency: 'weekly', day: 1, hour: 10, minute: 0 })).toBe('0 10 * * 1');
    expect(buildCron({ frequency: 'monthly', dayOfMonth: 3, hour: 7, minute: 15 })).toBe(
      '15 7 3 * *',
    );
    expect(buildCron({ frequency: 'hourly', minute: 20 })).toBe('20 * * * *');
    expect(buildCron({ frequency: 'every_minutes', minutes: 10 })).toBe('*/10 * * * *');
    for (const p of [
      { frequency: 'daily', hour: 9, minute: 5 },
      { frequency: 'weekly', day: 5, hour: 16, minute: 0 },
    ] as const) {
      expect(parseCron(buildCron(p))).not.toBeNull();
      expect(describeCron(buildCron(p))).not.toMatch(/Custom|valid/);
    }
  });
});

describe('triggers', () => {
  it('describes every trigger kind in one line', () => {
    expect(describeTrigger({ kind: 'manual' })).toMatch(/Manual/);
    expect(describeTrigger({ kind: 'schedule', cron: '0 9 * * 1-5' })).toBe('Weekdays at 09:00');
    expect(describeTrigger({ kind: 'tests', on: 'red' })).toBe('When the tests go red');
    expect(describeTrigger({ kind: 'tests', on: 'green' })).toBe('When the tests go green');
    expect(describeTrigger({ kind: 'folder', path: '/a', glob: '*.md' })).toBe(
      'When a file changes in /a (*.md)',
    );
    expect(describeTrigger({ kind: 'branch', repo: '/r', branch: 'main' })).toBe(
      'When branch main is updated',
    );
    expect(describeTrigger({ kind: 'review', on: 'accepted' })).toBe('When a review is accepted');
    expect(describeTrigger({ kind: 'review', on: 'sent_back' })).toBe('When a review is sent back');
    expect(describeTrigger({ kind: 'review', on: 'new' })).toBe(
      'When the review desk gets a new item',
    );
    expect(describeTrigger({ kind: 'terminal' })).toBe('When a terminal session finishes');
    expect(describeTrigger({ kind: 'task', lane: '' })).toBe('When an agent finishes a task card');
    expect(describeTrigger({ kind: 'github', event: 'ci_failed', label: '' })).toMatch(
      /needs integration/,
    );
    expect(describeTrigger({ kind: 'linear', event: 'x' })).toMatch(/needs integration/);
  });

  it('GitHub and Linear are interfaces only: they need an integration and never match anything', () => {
    expect(triggerNeedsIntegration({ kind: 'github', event: 'pr_opened', label: '' })).toBe(true);
    expect(triggerNeedsIntegration({ kind: 'linear', event: 'x' })).toBe(true);
    expect(triggerNeedsIntegration({ kind: 'tests', on: 'red' })).toBe(false);
    const signal = { kind: 'github', facts: { summary: 'x' } } as unknown as TriggerSignal;
    expect(triggerMatches({ kind: 'github', event: 'pr_opened', label: '' }, signal, 'w')).toBe(
      false,
    );
  });

  it('checks the shape of a trigger from outside', () => {
    expect(triggerProblem({ kind: 'manual' })).toBeNull();
    expect(triggerProblem({ kind: 'schedule', cron: 'x' })).not.toBeNull();
    expect(triggerProblem({ kind: 'tests', on: 'blue' })).not.toBeNull();
    expect(triggerProblem({ kind: 'folder', path: '/a', glob: '' })).toBeNull();
    expect(triggerProblem({ kind: 'folder', path: ' ', glob: '' })).not.toBeNull();
    expect(triggerProblem({ kind: 'review', on: 'maybe' })).not.toBeNull();
    expect(triggerProblem({ kind: 'weird' })).not.toBeNull();
    expect(triggerProblem(null)).not.toBeNull();
    expect(triggerProblem({ kind: 'task', lane: '', requireNext: 'yes' })).not.toBeNull();
  });
});

describe('matching a signal to a trigger', () => {
  const sig = (
    kind: TriggerSignal['kind'],
    facts: Record<string, string>,
    workflowId?: string,
  ): TriggerSignal => ({
    kind,
    facts,
    ...(workflowId ? { workflowId } : {}),
  });

  it('tests: red or green', () => {
    expect(triggerMatches({ kind: 'tests', on: 'red' }, sig('tests', { tests: 'red' }), 'w')).toBe(
      true,
    );
    expect(
      triggerMatches({ kind: 'tests', on: 'red' }, sig('tests', { tests: 'green' }), 'w'),
    ).toBe(false);
    expect(
      triggerMatches({ kind: 'tests', on: 'green' }, sig('review', { tests: 'green' }), 'w'),
    ).toBe(false);
  });

  it('review: new, accepted or sent back', () => {
    expect(
      triggerMatches(
        { kind: 'review', on: 'accepted' },
        sig('review', { review: 'accepted' }),
        'w',
      ),
    ).toBe(true);
    expect(
      triggerMatches(
        { kind: 'review', on: 'sent_back' },
        sig('review', { review: 'accepted' }),
        'w',
      ),
    ).toBe(false);
    expect(
      triggerMatches({ kind: 'review', on: 'new' }, sig('review', { review: 'new' }), 'w'),
    ).toBe(true);
  });

  it('schedule: only the workflow the slot belongs to', () => {
    const t = { kind: 'schedule', cron: '0 9 * * *' } as const;
    expect(triggerMatches(t, sig('schedule', {}, 'w1'), 'w1')).toBe(true);
    expect(triggerMatches(t, sig('schedule', {}, 'w1'), 'w2')).toBe(false);
    expect(triggerMatches(t, sig('schedule', {}), 'w1')).toBe(false);
  });

  it('folder: the watched folder, and a glob on the changed files (any of them)', () => {
    const t = { kind: 'folder', path: 'C:\\proj\\docs\\', glob: '*.md' } as const;
    expect(
      triggerMatches(t, sig('folder', { root: 'c:/proj/docs', files: 'a.md\nb.txt' }), 'w'),
    ).toBe(true);
    expect(triggerMatches(t, sig('folder', { root: 'c:/proj/docs', files: 'b.txt' }), 'w')).toBe(
      false,
    );
    expect(triggerMatches(t, sig('folder', { root: 'c:/other', files: 'a.md' }), 'w')).toBe(false);
    expect(
      triggerMatches(
        { kind: 'folder', path: '/x', glob: '' },
        sig('folder', { root: '/x', files: 'q' }),
        'w',
      ),
    ).toBe(true);
    expect(
      triggerMatches(
        { kind: 'folder', path: '/x', glob: '' },
        sig('folder', { root: '/x', files: '' }),
        'w',
      ),
    ).toBe(false);
  });

  it('branch: a repository (any if empty) and a branch (any if empty)', () => {
    const t = { kind: 'branch', repo: '/repo', branch: 'main' } as const;
    expect(triggerMatches(t, sig('branch', { repo: '/repo/', branch: 'main' }), 'w')).toBe(true);
    expect(triggerMatches(t, sig('branch', { repo: '/repo', branch: 'dev' }), 'w')).toBe(false);
    expect(triggerMatches(t, sig('branch', { repo: '/else', branch: 'main' }), 'w')).toBe(false);
    expect(
      triggerMatches(
        { kind: 'branch', repo: '', branch: '' },
        sig('branch', { repo: '/x', branch: 'q' }),
        'w',
      ),
    ).toBe(true);
  });

  it('terminal and task (a lane, and "only when another card waits")', () => {
    expect(triggerMatches({ kind: 'terminal' }, sig('terminal', {}), 'w')).toBe(true);
    expect(triggerMatches({ kind: 'task', lane: '' }, sig('task', { next_task: '' }), 'w')).toBe(
      true,
    );
    expect(
      triggerMatches(
        { kind: 'task', lane: '', requireNext: true },
        sig('task', { next_task: '' }),
        'w',
      ),
    ).toBe(false);
    expect(
      triggerMatches(
        { kind: 'task', lane: '', requireNext: true },
        sig('task', { next_task: 'Next' }),
        'w',
      ),
    ).toBe(true);
    expect(
      triggerMatches({ kind: 'task', lane: 'bugs' }, sig('task', { lane: 'features' }), 'w'),
    ).toBe(false);
  });

  it('a manual workflow is never started by a signal', () => {
    for (const kind of [
      'tests',
      'review',
      'terminal',
      'task',
      'folder',
      'branch',
      'schedule',
    ] as const) {
      expect(triggerMatches({ kind: 'manual' }, sig(kind, {}), 'w')).toBe(false);
    }
    expect(triggerInputText(sig('tests', { summary: 'The tests went red' }))).toBe(
      'The tests went red',
    );
    expect(triggerInputText(sig('tests', {}))).toBe('tests');
  });
});

describe('cron when the clocks change (New York, 2027)', () => {
  const zone = process.env.TZ;
  beforeAll(() => {
    process.env.TZ = 'America/New_York';
  });
  afterAll(() => {
    if (zone === undefined) delete process.env.TZ;
    else process.env.TZ = zone;
  });
  // 7 November: 01:00 to 01:59 happens twice, first at 05:00Z, again at 06:00Z
  const utc = (month: number, day: number, h: number, m: number, sec = 0) =>
    Date.UTC(2027, month - 1, day, h, m, sec);

  it('never gives a time that is not after the one asked about', () => {
    const now = utc(11, 7, 6, 32, 10); // the second 01:32
    expect(nextCronRun('*/5 * * * *', now)).toBe(utc(11, 7, 6, 35));
    expect(cronOccurrences('*/5 * * * *', now - 30_000, now)).toEqual([]);
    let cursor = utc(11, 7, 4, 30);
    for (let i = 0; i < 60; i++) {
      const next = nextCronRun('*/5 * * * *', cursor)!;
      expect(next).toBe(cursor + 5 * 60_000); // every five minutes, straight through the repeated hour
      cursor = next;
    }
  });

  it('a schedule for a named hour runs once in the repeated hour, not twice', () => {
    const first = nextCronRun('30 1 * * *', utc(11, 7, 4, 0))!;
    expect(first).toBe(utc(11, 7, 5, 30));
    expect(nextCronRun('30 1 * * *', first)).toBe(utc(11, 8, 6, 30));
  });

  it('spring forward: the hour that does not exist is passed over', () => {
    // 14 March: 01:59 EST is followed by 03:00 EDT (07:00Z)
    expect(nextCronRun('*/30 * * * *', utc(3, 14, 6, 30))).toBe(utc(3, 14, 7, 0));
  });
});
