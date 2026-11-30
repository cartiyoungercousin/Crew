import { describe, expect, it } from 'vitest';
import {
  MIN_SCHEDULE_MINUTES,
  buildCron,
  defaultPicker,
  describeCron,
  describePicker,
  describeSchedule,
  minCronGapMinutes,
  nextRuns,
  parseCron,
  pickerFromCron,
  type SchedulePicker,
} from './workflowTriggers';

const PICKERS: SchedulePicker[] = [
  { frequency: 'every_minutes', minutes: 15 },
  { frequency: 'every_hours', hours: 2 },
  { frequency: 'hourly', minute: 30 },
  { frequency: 'daily', hour: 7, minute: 5 },
  { frequency: 'weekdays', hour: 9, minute: 0 },
  { frequency: 'weekly', day: 5, hour: 16, minute: 0 },
  { frequency: 'weekly', day: 0, hour: 22, minute: 45 },
  { frequency: 'monthly', dayOfMonth: 1, hour: 10, minute: 0 },
];

describe('the friendly schedule picker and its cron line', () => {
  it('builds the cron line shown under the picker', () => {
    expect(buildCron({ frequency: 'weekdays', hour: 9, minute: 0 })).toBe('0 9 * * 1-5');
    expect(buildCron({ frequency: 'weekly', day: 5, hour: 16, minute: 0 })).toBe('0 16 * * 5');
    expect(buildCron({ frequency: 'every_hours', hours: 2 })).toBe('0 */2 * * *');
    expect(buildCron({ frequency: 'every_minutes', minutes: 30 })).toBe('*/30 * * * *');
    expect(buildCron({ frequency: 'monthly', dayOfMonth: 1, hour: 10, minute: 0 })).toBe(
      '0 10 1 * *',
    );
  });

  it('turns every picker choice into a valid cron line and back to the same choice', () => {
    for (const picker of PICKERS) {
      const cron = buildCron(picker);
      expect(parseCron(cron), cron).not.toBeNull();
      expect(pickerFromCron(cron), cron).toEqual(picker);
    }
  });

  it('every default choice is a valid schedule that is not more frequent than every 5 minutes', () => {
    const frequencies: SchedulePicker['frequency'][] = [
      'every_minutes',
      'every_hours',
      'hourly',
      'daily',
      'weekdays',
      'weekly',
      'monthly',
    ];
    for (const frequency of frequencies) {
      const picker = defaultPicker(frequency);
      expect(picker.frequency).toBe(frequency);
      const cron = buildCron(picker);
      expect(parseCron(cron), cron).not.toBeNull();
      expect(minCronGapMinutes(cron, Date.UTC(2026, 0, 1)) ?? Infinity).toBeGreaterThanOrEqual(
        MIN_SCHEDULE_MINUTES,
      );
      expect(pickerFromCron(cron)).toEqual(picker);
    }
  });

  it('reads Sunday as 0 or 7 and gives the same schedule back', () => {
    expect(pickerFromCron('0 8 * * 7')).toEqual({
      frequency: 'weekly',
      day: 0,
      hour: 8,
      minute: 0,
    });
    expect(buildCron(pickerFromCron('0 8 * * 7')!)).toBe('0 8 * * 0');
  });

  it('does not pretend to understand a line the picker cannot make (the editor shows Custom)', () => {
    for (const cron of [
      '0 9,17 * * *',
      '0 9 * 3 *',
      '*/10 9-17 * * 1-5',
      '0 9 1 * 1',
      '30 */2 * * *',
      'nonsense',
      '0 25 * * *',
    ]) {
      expect(pickerFromCron(cron), cron).toBeNull();
    }
  });

  it('says it in words: "Weekdays at 9:00", "Every Friday at 16:00", "Every 2 hours while Crew is open"', () => {
    expect(describePicker({ frequency: 'weekdays', hour: 9, minute: 0 })).toBe('Weekdays at 9:00');
    expect(describePicker({ frequency: 'weekly', day: 5, hour: 16, minute: 0 })).toBe(
      'Every Friday at 16:00',
    );
    expect(describePicker({ frequency: 'every_hours', hours: 2 })).toBe(
      'Every 2 hours while Crew is open',
    );
    expect(describePicker({ frequency: 'every_hours', hours: 1 })).toBe(
      'Every hour while Crew is open',
    );
    expect(describePicker({ frequency: 'every_minutes', minutes: 30 })).toBe(
      'Every 30 minutes while Crew is open',
    );
    expect(describePicker({ frequency: 'daily', hour: 7, minute: 5 })).toBe('Every day at 7:05');
    expect(describePicker({ frequency: 'hourly', minute: 15 })).toBe('Every hour at :15');
    expect(describePicker({ frequency: 'monthly', dayOfMonth: 3, hour: 10, minute: 0 })).toBe(
      'Day 3 of every month at 10:00',
    );
  });

  it('describes a cron line from the picker wording when it fits, else the generic reading', () => {
    expect(describeSchedule('0 9 * * 1-5')).toBe('Weekdays at 9:00');
    expect(describeSchedule('0 */3 * * *')).toBe('Every 3 hours while Crew is open');
    expect(describeSchedule('0 9,17 * * *')).toBe('Custom schedule (0 9,17 * * *)');
    expect(describeSchedule('nonsense')).toBe('Not a valid schedule');
    // The older reader also knows "every N hours" now
    expect(describeCron('0 */2 * * *')).toBe('Every 2 hours');
  });

  it('lists the next times it will fire, in order', () => {
    const from = new Date(2026, 10, 18, 8, 30).getTime();
    const runs = nextRuns('0 9 * * 1-5', from, 3);
    expect(runs).toHaveLength(3);
    const days = runs.map((r) => new Date(r).getDay());
    expect(days).toEqual([3, 4, 5]);
    expect(runs.every((r) => new Date(r).getHours() === 9 && new Date(r).getMinutes() === 0)).toBe(
      true,
    );
    expect(runs[0]!).toBeGreaterThan(from);
    expect(nextRuns('nonsense', from)).toEqual([]);
  });
});
