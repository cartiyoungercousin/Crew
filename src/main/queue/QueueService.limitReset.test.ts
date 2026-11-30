// "Send when the limit resets" in the real QueueService, on a fake clock

import { afterEach, describe, expect, it } from 'vitest';
import { ticketUnspent } from '../agents/tickets';
import { LIMIT_CONTINUE_TEXT, LIMIT_RESET_MARGIN_MS, limitResetOptions } from '@shared/queue/model';
import { T0, makeHarness, type Harness } from './queueTestKit';

let h: Harness;
afterEach(() => {
  h?.service.dispose();
  h?.db.close();
});

const MIN = 60_000;

function clickContinue(agentId = 'a1') {
  const state = h.agents.get(agentId)!;
  const options = limitResetOptions(state.limit, h.now());
  expect(options).not.toBeNull();
  const ticket = h.ticket();
  const result = h.service.enqueue({ agentId, text: LIMIT_CONTINUE_TEXT, options }, ticket);
  if (!result.ok) throw new Error(result.error);
  return { id: result.itemId!, ticket };
}

function limitedFor(ms: number, agentId = 'a1'): number {
  const resetsAt = h.now() + ms;
  h.agents.startManual(agentId, 'the turn that hit the limit');
  h.agents.setLimit(agentId, { status: 'rejected', resetsAt });
  h.agents.endTurn(agentId, 'error');
  return resetsAt;
}

describe('send when the limit resets (QueueService, fake clock)', () => {
  it('exactly one turn after the reset, none before', () => {
    h = makeHarness();
    const resetsAt = limitedFor(2 * MIN);
    const { id, ticket } = clickContinue();
    const before = h.agents.starts.length;
    expect(h.item(id)).toMatchObject({
      status: 'scheduled',
      startsAt: resetsAt + LIMIT_RESET_MARGIN_MS,
      armed: true,
    });
    // up to the reset and the minute after it: nothing
    h.advance(2 * MIN);
    expect(h.agents.starts.length).toBe(before);
    h.advance(LIMIT_RESET_MARGIN_MS - 1_000);
    expect(h.agents.starts.length).toBe(before);
    expect(ticketUnspent(ticket)).toBe(true);
    // a minute after the reset: one turn, with the fixed words, on the click's own ticket
    h.advance(1_000);
    expect(h.agents.starts.length).toBe(before + 1);
    expect(h.agents.starts.at(-1)).toMatchObject({ agentId: 'a1', text: LIMIT_CONTINUE_TEXT });
    expect(ticketUnspent(ticket)).toBe(false);
    expect(h.item(id)?.status).toBe('running');
    // the turn ends; hours pass: never a second one
    h.agents.endTurn('a1');
    h.advance(MIN);
    expect(h.item(id)?.status).toBe('done');
    h.advance(12 * 60 * MIN);
    expect(h.agents.starts.length).toBe(before + 1);
  });

  it('records the continue that ran (ids, times, outcome) for the away recap, long after the list forgot it', () => {
    h = makeHarness();
    limitedFor(2 * MIN);
    expect(h.service.snapshot().limitResumes).toEqual([]);
    const { id } = clickContinue();
    h.advance(3 * MIN);
    h.agents.endTurn('a1');
    h.advance(MIN);
    h.advance(60 * MIN); // the finished row has left the list
    expect(h.item(id)).toBeUndefined();
    const [fact] = h.service.snapshot().limitResumes;
    expect(fact).toMatchObject({ agentId: 'a1', itemId: id, outcome: 'done' });
    expect(fact.turnId).toBeTruthy();
    expect(fact.endedAt).not.toBeNull();
    expect(Object.keys(fact).sort()).toEqual([
      'agentId',
      'endedAt',
      'itemId',
      'outcome',
      'startedAt',
      'turnId',
    ]);
  });

  it('a turn the tool refuses again is not sent again: the item fails and the queue pauses', () => {
    h = makeHarness();
    limitedFor(2 * MIN);
    const { id } = clickContinue();
    const before = h.agents.starts.length;
    h.advance(3 * MIN);
    expect(h.agents.starts.length).toBe(before + 1);
    h.agents.endTurn('a1', 'error');
    h.advance(MIN);
    expect(h.item(id)?.status).toBe('failed');
    h.advance(24 * 60 * MIN);
    expect(h.agents.starts.length).toBe(before + 1);
    expect(h.snap().agents[0]?.config).toMatchObject({ paused: true, pauseReason: 'failure' });
  });

  it('when the tool still says the limit is on at that time, the item waits with its ticket, then goes once', () => {
    h = makeHarness();
    limitedFor(2 * MIN);
    const { id, ticket } = clickContinue();
    const before = h.agents.starts.length;
    // meanwhile the tool reported a later reset (another tool, another device used the plan)
    const later = T0 + 60 * MIN;
    h.agents.setLimit('a1', { status: 'rejected', resetsAt: later });
    h.advance(10 * MIN);
    expect(h.agents.starts.length).toBe(before);
    expect(h.item(id)).toMatchObject({
      status: 'waiting',
      startsAt: later + LIMIT_RESET_MARGIN_MS,
      armed: true,
    });
    expect(h.item(id)?.reason).toMatch(/^Waiting: the tool says the limit resets at /);
    expect(ticketUnspent(ticket)).toBe(true);
    // the later reset passes (and its minute): one turn
    h.advance(later + LIMIT_RESET_MARGIN_MS - h.now() + 15_000);
    expect(h.agents.starts.length).toBe(before + 1);
    h.agents.endTurn('a1');
    h.advance(60 * MIN);
    expect(h.agents.starts.length).toBe(before + 1);
  });

  it('a limit with no reset time does not hold the queue (nothing says when it ends)', () => {
    h = makeHarness();
    h.agents.startManual('a1', 'first');
    const ticket = h.ticket();
    const result = h.service.enqueue({ agentId: 'a1', text: 'next' }, ticket);
    expect(result.ok).toBe(true);
    h.agents.setLimit('a1', { status: 'rejected' });
    h.agents.endTurn('a1', 'error');
    h.advance(6 * 60 * MIN);
    expect(h.items('a1').find((i) => i.text === 'next')?.reason).not.toBe(
      'Waiting: the usage limit is still on',
    );
  });

  it('after a restart nothing starts, not even past the reset, until the owner resumes; then once', () => {
    h = makeHarness();
    limitedFor(2 * MIN);
    const { id } = clickContinue();
    const before = h.agents.starts.length;
    h.restart();
    h.advance(4 * 60 * MIN);
    expect(h.agents.starts.length).toBe(before);
    expect(h.item(id)).toMatchObject({ status: 'paused', armed: false });
    expect(h.snap().agents[0]?.config).toMatchObject({ paused: true, pauseReason: 'restart' });
    // the user's Resume earns a new ticket; the reset has passed, so it goes now, once
    const ticket = h.ticket();
    h.service.resume('a1', [ticket]);
    expect(h.agents.starts.length).toBe(before + 1);
    expect(h.agents.starts.at(-1)?.text).toBe(LIMIT_CONTINUE_TEXT);
    expect(ticketUnspent(ticket)).toBe(false);
    h.agents.endTurn('a1');
    h.advance(60 * MIN);
    expect(h.agents.starts.length).toBe(before + 1);
  });

  it('can be cancelled before the reset: its ticket is dropped and nothing starts', () => {
    h = makeHarness();
    limitedFor(2 * MIN);
    const { id, ticket } = clickContinue();
    const before = h.agents.starts.length;
    expect(h.service.remove(id)).toEqual({ ok: true });
    h.advance(60 * MIN);
    expect(h.agents.starts.length).toBe(before);
    expect(h.item(id)).toBeUndefined();
    expect(ticketUnspent(ticket)).toBe(true); // never spent: it simply went with the item
  });

  it('obeys the quiet hours when the owner set some', () => {
    h = makeHarness();
    // T0 is 12:00; quiet from 12 to 14 holds the item past the reset until 14:00
    h.quiet.enabled = true;
    h.quiet.start = 12;
    h.quiet.end = 14;
    limitedFor(2 * MIN);
    const { id } = clickContinue();
    const before = h.agents.starts.length;
    h.advance(60 * MIN);
    expect(h.agents.starts.length).toBe(before);
    expect(h.item(id)?.reason).toBe('Waiting for quiet hours to end');
    h.advance(61 * MIN);
    expect(h.agents.starts.length).toBe(before + 1);
  });

  it('one click is one agent: another limited agent gets nothing', () => {
    h = makeHarness({}, [
      ['a1', 'Scout'],
      ['a2', 'Mika'],
    ]);
    limitedFor(2 * MIN, 'a1');
    limitedFor(2 * MIN, 'a2');
    clickContinue('a1');
    h.advance(10 * MIN);
    expect(h.agents.starts.filter((s) => s.text === LIMIT_CONTINUE_TEXT)).toEqual([
      expect.objectContaining({ agentId: 'a1' }),
    ]);
  });
});
