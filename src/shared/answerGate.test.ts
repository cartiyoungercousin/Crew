import { describe, expect, it } from 'vitest';
import { ANSWER_SETTLE_MS, ANSWERED_MS, AnswerGate, type GateClock } from './answerGate';

function fakeClock() {
  let now = 1_000;
  let nextId = 1;
  const timers = new Map<number, { at: number; run: () => void }>();
  const clock: GateClock = {
    now: () => now,
    setTimer: (run, ms) => {
      const id = nextId++;
      timers.set(id, { at: now + ms, run });
      return id;
    },
    clearTimer: (handle) => void timers.delete(handle as number),
  };
  return {
    clock,
    advance(ms: number) {
      now += ms;
      for (const [id, t] of [...timers]) {
        if (t.at <= now) {
          timers.delete(id);
          t.run();
        }
      }
    },
    pending: () => timers.size,
  };
}

describe('AnswerGate', () => {
  it('answers a request once, whichever button is pressed', () => {
    const t = fakeClock();
    const gate = new AnswerGate(t.clock);
    expect(gate.answer('A')).toBe(true);
    t.advance(ANSWER_SETTLE_MS);
    expect(gate.answer('A')).toBe(false);
    expect(gate.hasAnswered('A')).toBe(true);
    // main ignored it (the request is still listed after a few seconds): the user can answer again
    t.advance(ANSWERED_MS);
    expect(gate.hasAnswered('A')).toBe(false);
    expect(gate.answer('A')).toBe(true);
  });

  it('the second click of a double-click does not answer the next request', () => {
    const t = fakeClock();
    const gate = new AnswerGate(t.clock);
    gate.show('A');
    expect(gate.answer('A')).toBe(true);
    t.advance(30);
    gate.show('B');
    t.advance(120); // the second click of the double-click
    expect(gate.answer('B')).toBe(false);
    t.advance(ANSWER_SETTLE_MS);
    expect(gate.answer('B')).toBe(true);
  });

  it('a request that takes the place of another one while it is on screen holds answers', () => {
    const t = fakeClock();
    const gate = new AnswerGate(t.clock);
    gate.show('A');
    gate.show('B'); // A was answered elsewhere (the terminal) and B slid in
    expect(gate.settling).toBe(true);
    expect(gate.answer('B')).toBe(false);
    t.advance(ANSWER_SETTLE_MS - 1);
    expect(gate.answer('B')).toBe(false);
    t.advance(1);
    expect(gate.answer('B')).toBe(true);
  });

  it('the first request on an empty place is not held (the owner was not clicking there)', () => {
    const t = fakeClock();
    const gate = new AnswerGate(t.clock);
    gate.show('A');
    expect(gate.settling).toBe(false);
    expect(gate.answer('A')).toBe(true);
    gate.show(null);
    t.advance(2000);
    gate.show('B'); // a request a while after the last answer
    expect(gate.settling).toBe(false);
    expect(gate.answer('B')).toBe(true);
  });

  it('a request that appears right after an answer is still held', () => {
    const t = fakeClock();
    const gate = new AnswerGate(t.clock);
    gate.show('A');
    gate.answer('A');
    gate.show(null);
    t.advance(100);
    gate.show('B');
    expect(gate.answer('B')).toBe(false);
  });

  it('release lets a failed answer be sent again', () => {
    const t = fakeClock();
    const gate = new AnswerGate(t.clock);
    expect(gate.answer('A')).toBe(true);
    gate.release('A');
    t.advance(ANSWER_SETTLE_MS);
    expect(gate.answer('A')).toBe(true);
  });

  it('tells listeners when it starts and stops settling', () => {
    const t = fakeClock();
    const gate = new AnswerGate(t.clock);
    const seen: boolean[] = [];
    const stop = gate.subscribe(() => seen.push(gate.getSnapshot()));
    gate.answer('A');
    expect(seen.at(-1)).toBe(true);
    t.advance(ANSWER_SETTLE_MS);
    expect(seen.at(-1)).toBe(false);
    stop();
    const before = seen.length;
    gate.answer('B');
    expect(seen.length).toBe(before);
  });

  it('forgets old answers as it goes and stops its timer when disposed', () => {
    const t = fakeClock();
    const gate = new AnswerGate(t.clock);
    for (let i = 0; i < 200; i++) {
      t.advance(ANSWER_SETTLE_MS);
      gate.answer(`r${i}`);
    }
    expect(gate.hasAnswered('r199')).toBe(true);
    expect(gate.hasAnswered('r0')).toBe(false);
    expect(t.pending()).toBe(1);
    gate.dispose();
    expect(t.pending()).toBe(0);
  });
});
