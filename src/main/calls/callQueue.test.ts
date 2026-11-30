import { describe, expect, it } from 'vitest';
import { MAX_QUEUE, RING_GAP_MS, SNOOZE_MS, type CallSeverity } from '@shared/calls';
import { ManualScheduler } from '../agents/Scheduler';
import { CallQueue, type CallCandidate, type CallQueueEvent } from './callQueue';

function setup(allow: (s: CallSeverity) => boolean = () => true) {
  const clock = new ManualScheduler();
  const events: CallQueueEvent[] = [];
  const queue = new CallQueue({
    scheduler: clock,
    now: () => clock.now,
    allows: (s) => allow(s),
    onChanged: () => undefined,
    onEvent: (e) => events.push(e),
  });
  const candidate = (over: Partial<CallCandidate> = {}): CallCandidate => ({
    agentId: 'a1',
    agentName: 'Maya',
    category: 'slowApproval',
    severity: 'important',
    text: 'Maya needs an answer: an approval has waited 10 minutes',
    since: clock.now,
    ...over,
  });
  const rings = () => events.filter((e) => e.kind === 'ring').map((e) => e.call.id);
  return { clock, queue, events, candidate, rings };
}

describe('CallQueue', () => {
  it('rings the first call at once and queues the rest behind it', () => {
    const { queue, candidate } = setup();
    expect(queue.add(candidate())).toBe('ringing');
    expect(queue.add(candidate({ agentId: 'a2', agentName: 'Leo' }))).toBe('queued');
    const state = queue.state();
    expect(state.ringing?.agentName).toBe('Maya');
    expect(state.queue.map((c) => c.agentName)).toEqual(['Leo']);
  });

  it('orders the queue by severity, then by age', () => {
    const { queue, candidate, clock } = setup();
    queue.add(candidate({ agentId: 'first' }));
    clock.advance(1000);
    queue.add(candidate({ agentId: 'info', severity: 'info', category: 'attention' }));
    clock.advance(1000);
    queue.add(candidate({ agentId: 'late', since: clock.now }));
    clock.advance(1000);
    queue.add(candidate({ agentId: 'early', since: 1 }));
    expect(queue.state().queue.map((c) => c.agentId)).toEqual(['early', 'late', 'info']);
  });

  it('waits 30 s after a ring ends before the next one rings', () => {
    const { queue, candidate, clock, rings } = setup();
    queue.add(candidate());
    queue.add(candidate({ agentId: 'a2', agentName: 'Leo' }));
    const first = queue.state().ringing!;
    queue.dismiss(first.id);
    expect(queue.state().ringing).toBeNull();
    expect(queue.state().queue).toHaveLength(1);
    clock.advance(RING_GAP_MS - 1);
    expect(queue.state().ringing).toBeNull();
    clock.advance(1);
    expect(queue.state().ringing?.agentName).toBe('Leo');
    expect(rings()).toHaveLength(2);
  });

  it('lets a critical call ring without waiting the 30 s', () => {
    const { queue, candidate } = setup();
    queue.add(candidate());
    queue.dismiss(queue.state().ringing!.id);
    queue.add(candidate({ agentId: 'a2', severity: 'critical', category: 'dangerApproval' }));
    expect(queue.state().ringing?.severity).toBe('critical');
  });

  it('lets a critical call take the ring from a lesser one, which goes back to waiting', () => {
    const { queue, candidate } = setup();
    queue.add(candidate());
    queue.add(candidate({ agentId: 'a2', severity: 'critical', category: 'dangerApproval' }));
    expect(queue.state().ringing?.agentId).toBe('a2');
    expect(queue.state().queue.map((c) => c.agentId)).toEqual(['a1']);
    // ...and it rings again when the critical one is over, after the gap
    queue.answer(queue.state().ringing!.id);
    expect(queue.state().ringing).toBeNull();
  });

  it('does not take the ring from another critical call', () => {
    const { queue, candidate } = setup();
    queue.add(candidate({ agentId: 'a1', severity: 'critical', category: 'dangerApproval' }));
    queue.add(candidate({ agentId: 'a2', severity: 'critical', category: 'dangerApproval' }));
    expect(queue.state().ringing?.agentId).toBe('a1');
    expect(queue.state().queue.map((c) => c.agentId)).toEqual(['a2']);
  });

  it('collapses the same agent and category while one is ringing or queued', () => {
    const { queue, candidate, rings } = setup();
    queue.add(candidate());
    expect(queue.add(candidate({ text: 'newer words' }))).toBe('duplicate');
    queue.add(candidate({ agentId: 'a2' }));
    expect(queue.add(candidate({ agentId: 'a2', text: 'again' }))).toBe('duplicate');
    expect(queue.state().ringing?.text).toBe('newer words');
    expect(queue.state().queue).toHaveLength(1);
    expect(rings()).toHaveLength(1);
  });

  it('raises a duplicate to the higher severity (a warning that became a rejection)', () => {
    const { queue, candidate } = setup();
    queue.add(candidate({ agentId: 'busy', category: 'attention', severity: 'info' }));
    queue.add(candidate({ agentId: 'x', category: 'usageLimit', severity: 'important' }));
    queue.add(candidate({ agentId: 'x', category: 'usageLimit', severity: 'critical' }));
    expect(queue.state().ringing?.agentId).toBe('x');
    expect(queue.state().ringing?.severity).toBe('critical');
  });

  it('snoozes an agent and category for 15 minutes, only that pair', () => {
    const { queue, candidate, clock } = setup();
    queue.add(candidate());
    queue.snooze(queue.state().ringing!.id);
    expect(queue.add(candidate())).toBe('snoozed');
    expect(queue.add(candidate({ category: 'collision' }))).not.toBe('snoozed');
    expect(queue.add(candidate({ agentId: 'a2' }))).not.toBe('snoozed');
    clock.advance(SNOOZE_MS - 1);
    expect(queue.isSnoozed('a1', 'slowApproval')).toBe(true);
    clock.advance(1);
    expect(queue.isSnoozed('a1', 'slowApproval')).toBe(false);
    expect(queue.add(candidate())).not.toBe('snoozed');
  });

  it('a snooze also removes that pair from the waiting calls', () => {
    const { queue, candidate } = setup();
    queue.add(candidate({ agentId: 'busy', category: 'attention', severity: 'critical' }));
    queue.add(candidate());
    const waiting = queue.state().queue[0]!;
    queue.snooze(waiting.id);
    expect(queue.state().queue).toHaveLength(0);
    expect(queue.isSnoozed('a1', 'slowApproval')).toBe(true);
  });

  it('answer, snooze and dismiss each end the call and say so once', () => {
    const { queue, candidate, events } = setup();
    queue.add(candidate({ agentId: 'a1' }));
    queue.add(candidate({ agentId: 'a2' }));
    queue.add(candidate({ agentId: 'a3' }));
    queue.answer(queue.state().ringing!.id);
    expect(queue.answer('call-1')).toBeNull(); // already over
    queue.dismiss(queue.state().queue[0]!.id);
    queue.snooze(queue.state().queue[0]!.id);
    expect(events.map((e) => e.kind)).toEqual(['ring', 'answer', 'dismiss', 'snooze']);
  });

  it('drops calls do-not-disturb does not allow, on add and before a queued call rings', () => {
    let quiet = false;
    const { queue, candidate, clock } = setup((s) => !quiet || s === 'critical');
    queue.add(candidate());
    queue.add(candidate({ agentId: 'a2' }));
    quiet = true;
    expect(queue.add(candidate({ agentId: 'a3' }))).toBe('suppressed');
    queue.dismiss(queue.state().ringing!.id);
    clock.advance(RING_GAP_MS);
    expect(queue.state().ringing).toBeNull(); // the queued call was dropped when the quiet hours began
    expect(queue.state().queue).toHaveLength(0);
    expect(queue.add(candidate({ agentId: 'a4', severity: 'critical' }))).toBe('ringing');
  });

  it('ends calls whose fact went away, and the calls of an agent that left', () => {
    const { queue, candidate, events } = setup();
    queue.add(candidate({ ref: 'req-1' }));
    queue.add(candidate({ agentId: 'a2', category: 'collision' }));
    queue.add(candidate({ agentId: 'a2', category: 'sessionEnded' }));
    queue.resolveWhere((c) => c.ref === 'req-1');
    expect(queue.state().ringing).toBeNull();
    queue.forgetAgent('a2', ['sessionEnded']);
    expect(queue.state().queue.map((c) => c.category)).toEqual(['sessionEnded']);
    expect(events.filter((e) => e.kind === 'resolved')).toHaveLength(2);
  });

  it('does not count a call that ended on its own as a ring that ended for the 30 s gap only when it was the ringing one', () => {
    const { queue, candidate } = setup();
    queue.add(candidate({ agentId: 'a1' }));
    queue.add(candidate({ agentId: 'a2' }));
    // the waiting call goes away: the ring on a1 is untouched and no gap starts
    queue.resolveWhere((c) => c.agentId === 'a2');
    expect(queue.state().ringing?.agentId).toBe('a1');
    queue.add(candidate({ agentId: 'a3', severity: 'critical', category: 'dangerApproval' }));
    expect(queue.state().ringing?.agentId).toBe('a3');
  });

  it('keeps the waiting list bounded', () => {
    const { queue, candidate } = setup();
    for (let i = 0; i < MAX_QUEUE + 10; i++) queue.add(candidate({ agentId: `agent-${i}` }));
    expect(queue.state().queue.length).toBeLessThanOrEqual(MAX_QUEUE);
  });

  it('a disposed queue rings nothing and holds no timer', () => {
    const { queue, candidate, clock } = setup();
    queue.add(candidate());
    queue.add(candidate({ agentId: 'a2' }));
    queue.dismiss(queue.state().ringing!.id);
    expect(clock.pending).toBe(1);
    queue.dispose();
    expect(clock.pending).toBe(0);
    expect(queue.add(candidate({ agentId: 'a3' }))).toBe('suppressed');
  });
});
