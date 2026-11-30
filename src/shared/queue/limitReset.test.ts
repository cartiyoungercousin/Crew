// "Send when the limit resets"

import { describe, expect, it } from 'vitest';
import { planQueue } from './evaluate';
import {
  LIMIT_RESET_MARGIN_MS,
  hasLimitContinue,
  isLimitContinueItem,
  limitContinueAt,
  limitResumeFacts,
  limitResetConditions,
  limitResetOptions,
  limitStillOn,
  offersLimitContinue,
} from './model';
import { T0, config, item, world } from './queueTestKit';
import {
  limitContinueText,
  limitContinuesNote,
  limitResetChipText,
  limitResetHint,
  limitWaitText,
} from './text';
import { LIMIT_CONTINUE_TEXT } from './model';
import { DEFAULT_CONDITIONS } from './types';
import { parseOptions } from './validate';

const MIN = 60_000;
const armed = () => true;

describe('limitResetConditions', () => {
  it('is one minute after the reset the tool gave', () => {
    expect(limitResetConditions({ status: 'rejected', resetsAt: T0 + 2 * MIN }, T0)).toEqual({
      notBefore: T0 + 2 * MIN + LIMIT_RESET_MARGIN_MS,
    });
    expect(LIMIT_RESET_MARGIN_MS).toBe(60_000);
  });

  it('is null with no limit, no reset time, or a reset that has passed', () => {
    expect(limitResetConditions(null, T0)).toBeNull();
    expect(limitResetConditions(undefined, T0)).toBeNull();
    expect(limitResetConditions({ status: 'rejected' }, T0)).toBeNull();
    expect(limitResetConditions({ status: 'rejected', resetsAt: T0 }, T0)).toBeNull();
    expect(limitResetConditions({ status: 'rejected', resetsAt: T0 - MIN }, T0)).toBeNull();
    expect(limitResetConditions({ status: 'rejected', resetsAt: Number.NaN }, T0)).toBeNull();
  });

  it('a warning with a future reset still gives a time (the chip); the menu offers it only for a refusal', () => {
    const warned = { status: 'warning' as const, resetsAt: T0 + MIN };
    expect(limitResetConditions(warned, T0)).not.toBeNull();
    expect(offersLimitContinue(warned, T0)).toBe(false);
    expect(offersLimitContinue({ status: 'rejected', resetsAt: T0 + MIN }, T0)).toBe(true);
    expect(offersLimitContinue({ status: 'rejected' }, T0)).toBe(false);
    expect(offersLimitContinue({ status: 'rejected', resetsAt: T0 - 1 }, T0)).toBe(false);
  });

  it('the one-click options: the schedule and quiet hours, nothing else; and they pass validation as sent', () => {
    const options = limitResetOptions({ status: 'rejected', resetsAt: T0 + 2 * MIN }, T0)!;
    expect(options).toEqual({
      conditions: { ...DEFAULT_CONDITIONS, notBefore: T0 + 3 * MIN, hours: 'outside-quiet' },
      limits: { expireAfterMs: null, expireAt: null, maxTurnMs: null },
      onFail: null,
    });
    expect(parseOptions(options, T0)).toEqual({ ok: true, value: options });
    expect(limitResetOptions({ status: 'rejected' }, T0)).toBeNull();
  });

  it('knows when this agent already has its continue in the line', () => {
    const at = T0 + 3 * MIN;
    expect(hasLimitContinue([item({ conditions: { notBefore: at } })], at)).toBe(true);
    expect(hasLimitContinue([item({ conditions: { notBefore: at + 1 } })], at)).toBe(false);
    expect(hasLimitContinue([item({ conditions: { notBefore: at }, status: 'done' })], at)).toBe(
      false,
    );
  });
});

describe('limitStillOn', () => {
  it('holds while the tool refused and its reset (plus the minute) has not passed', () => {
    const limit = { status: 'rejected' as const, resetsAt: T0 + MIN };
    expect(limitStillOn(limit, T0)).toEqual({ until: T0 + MIN });
    expect(limitStillOn(limit, T0 + MIN + LIMIT_RESET_MARGIN_MS - 1)).toEqual({ until: T0 + MIN });
    expect(limitStillOn(limit, T0 + MIN + LIMIT_RESET_MARGIN_MS)).toBeNull();
  });

  it('only a refusal with a reset time ahead holds; no time, a warning or no limit never does', () => {
    expect(limitStillOn({ status: 'rejected' }, T0)).toBeNull();
    expect(limitStillOn({ status: 'warning', resetsAt: T0 + MIN }, T0)).toBeNull();
    expect(limitStillOn(null, T0)).toBeNull();
  });
});

describe('the evaluator waits while the limit holds', () => {
  it('the front item waits with the reason and a countdown, and nothing starts', () => {
    const a = item();
    const plan = planQueue(
      [a],
      config(),
      world({ agent: { limited: { until: T0 + 10 * MIN } } }),
      armed,
      false,
    );
    expect(plan.start).toBeNull();
    expect(plan.over).toEqual([]);
    expect(plan.pause).toBeNull();
    expect(plan.items[0]).toEqual({
      id: a.id,
      status: 'waiting',
      reason: limitWaitText(T0 + 10 * MIN, T0),
      startsAt: T0 + 10 * MIN + LIMIT_RESET_MARGIN_MS,
    });
  });

  it('with no reset time it says so and has no countdown', () => {
    const plan = planQueue(
      [item()],
      config(),
      world({ agent: { limited: { until: null } } }),
      armed,
      false,
    );
    expect(plan.start).toBeNull();
    expect(plan.items[0]).toMatchObject({
      status: 'waiting',
      reason: 'Waiting: the usage limit is still on',
      startsAt: null,
    });
  });

  it('it is a wait, never a skip or a pause, whatever the item says to do when a condition fails', () => {
    for (const onFail of ['skip', 'pause', 'wait'] as const) {
      const plan = planQueue(
        [item({ onFail })],
        config({ onFail }),
        world({ agent: { limited: { until: T0 + MIN } } }),
        armed,
        false,
      );
      expect(plan.start, onFail).toBeNull();
      expect(plan.over, onFail).toEqual([]);
      expect(plan.pause, onFail).toBeNull();
    }
  });

  it('a scheduled item not yet due stays scheduled; once no limit holds, the front item starts', () => {
    const later = item({ conditions: { notBefore: T0 + 5 * MIN } });
    const limited = planQueue(
      [later],
      config(),
      world({ agent: { limited: { until: T0 + MIN } } }),
      armed,
      false,
    );
    expect(limited.items[0]).toMatchObject({ status: 'scheduled', startsAt: T0 + 5 * MIN });
    const free = planQueue([item()], config(), world({ agent: { limited: null } }), armed, false);
    expect(free.start).not.toBeNull();
  });

  it('"Run now" (the owner’s own click now) is not held back by it', () => {
    const now = item({ immediate: true });
    const plan = planQueue(
      [now],
      config(),
      world({ agent: { limited: { until: T0 + MIN } } }),
      armed,
      false,
    );
    expect(plan.start).toBe(now.id);
  });
});

describe('the words', () => {
  it('say the time is the tool’s, never a promise', () => {
    const at = new Date(2026, 10, 23, 14, 0).getTime();
    expect(limitResetChipText(at, T0)).toBe('When the limit resets (14:00)');
    expect(limitContinueText(at, T0)).toBe('Continue when the limit resets (14:00)');
    expect(limitWaitText(at, T0)).toBe('Waiting: the tool says the limit resets at 14:00');
    const hint = limitResetHint(at, T0);
    expect(hint).toMatch(/^The tool says it resets at 14:00\./);
    expect(hint).toMatch(/sends once/);
    expect(`${hint} ${limitContinueText(at, T0)}`).not.toMatch(/guarantee|will reset|promise/i);
  });
});

describe('the limit continue on the agent and in the recap', () => {
  const continueItem = (over: Record<string, unknown> = {}) =>
    item({
      text: LIMIT_CONTINUE_TEXT,
      conditions: { ...DEFAULT_CONDITIONS, notBefore: T0 + 5 * MIN },
      ...over,
    });

  it('finds the one scheduled continue by its fixed words and its time', () => {
    expect(isLimitContinueItem(continueItem())).toBe(true);
    expect(isLimitContinueItem(item({ text: LIMIT_CONTINUE_TEXT }))).toBe(false);
    expect(
      isLimitContinueItem(
        item({ text: 'Do the thing', conditions: { ...DEFAULT_CONDITIONS, notBefore: T0 + MIN } }),
      ),
    ).toBe(false);
  });

  it('limitContinueAt is the earliest live continue, none once it ran', () => {
    expect(limitContinueAt([continueItem({ status: 'scheduled' })])).toBe(T0 + 5 * MIN);
    expect(limitContinueAt([continueItem({ status: 'done' })])).toBeNull();
    expect(limitContinueAt([item({ status: 'queued' })])).toBeNull();
  });

  it('the note reads "Continues at 23:13" for today and names the day otherwise', () => {
    const now = new Date(2026, 10, 20, 12, 0).getTime();
    expect(limitContinuesNote(new Date(2026, 10, 20, 23, 13).getTime(), now)).toBe(
      'Continues at 23:13',
    );
    expect(limitContinuesNote(new Date(2026, 10, 21, 2, 0).getTime(), now)).toBe(
      'Continues tomorrow 02:00',
    );
  });

  it('limitResumeFacts keeps only continues that started a turn, with ids, times and outcome', () => {
    const ran = continueItem({
      id: 'r1',
      status: 'done',
      startedAt: T0,
      endedAt: T0 + MIN,
      turnId: 't1',
      outcome: 'done',
    });
    const facts = limitResumeFacts([
      ran,
      continueItem({ id: 'r2' }),
      item({ id: 'x', startedAt: T0, turnId: 't9' }),
    ]);
    expect(facts).toEqual([
      {
        agentId: ran.agentId,
        itemId: 'r1',
        turnId: 't1',
        startedAt: T0,
        endedAt: T0 + MIN,
        outcome: 'done',
      },
    ]);
  });
});
