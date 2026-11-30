import { describe, expect, it, vi } from 'vitest';
import type { AgentEvent, RawAgentEvent } from '@shared/events';
import { EventBus } from './EventBus';

const raw = (turnId = 't1'): RawAgentEvent => ({
  type: 'thinking',
  agentId: 'a1',
  turnId,
  payload: {},
});

describe('EventBus', () => {
  it('assigns increasing seq and the clock time, and fans out to every subscriber', () => {
    let now = 1000;
    const bus = new EventBus(() => now++);
    const a: AgentEvent[] = [];
    const b: AgentEvent[] = [];
    bus.subscribe((e) => a.push(e));
    bus.subscribe((e) => b.push(e));

    bus.publish(raw());
    bus.publish(raw());

    expect(a.map((e) => e.seq)).toEqual([1, 2]);
    expect(a.map((e) => e.ts)).toEqual([1000, 1001]);
    expect(b).toEqual(a);
    expect(bus.lastSeq).toBe(2);
  });

  it('keeps the raw fields and unsubscribes cleanly', () => {
    const bus = new EventBus();
    const listener = vi.fn();
    const off = bus.subscribe(listener);
    bus.publish({ ...raw('t7'), parentId: 'sub' });
    expect(listener.mock.calls[0]?.[0]).toMatchObject({
      turnId: 't7',
      parentId: 'sub',
      type: 'thinking',
    });
    off();
    bus.publish(raw());
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('a throwing subscriber does not block the others', () => {
    const bus = new EventBus();
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const good = vi.fn();
    bus.subscribe(() => {
      throw new Error('boom');
    });
    bus.subscribe(good);
    bus.publish(raw());
    expect(good).toHaveBeenCalledTimes(1);
    spy.mockRestore();
  });
});
