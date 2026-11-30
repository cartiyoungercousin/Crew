// Fixtures for the queue's tests (pure data; never imported by app code)

import { makeItem } from './model';
import type { AgentFacts, World } from './evaluate';
import {
  DEFAULT_QUEUE_CONFIG,
  type QueueConditions,
  type QueueConfig,
  type QueueItem,
  type QueueLimits,
  type TurnFacts,
} from './types';

export const T0 = new Date(2026, 10, 23, 12, 0, 0).getTime();

export const agentFacts = (over: Partial<AgentFacts> = {}): AgentFacts => ({
  exists: true,
  external: false,
  name: 'Scout',
  busy: false,
  currentTurnId: null,
  last: null,
  ...over,
});

export const turn = (over: Partial<TurnFacts> = {}): TurnFacts => ({
  turnId: 't-prev',
  outcome: 'done',
  tests: null,
  endedAt: T0 - 1000,
  ...over,
});

export function world(
  over: Omit<Partial<World>, 'agent'> & {
    agent?: Partial<AgentFacts>;
    others?: Record<string, AgentFacts>;
  } = {},
): World {
  const { agent, others, ...rest } = over;
  return {
    now: T0,
    agent: agentFacts(agent),
    other: (id) => others?.[id] ?? null,
    quiet: { enabled: false, start: 22, end: 7 },
    present: true,
    gapLeftMs: 0,
    startedToday: 0,
    dailyCap: 60,
    blocked: null,
    ...rest,
  };
}

export const config = (over: Partial<QueueConfig> = {}): QueueConfig => ({
  ...DEFAULT_QUEUE_CONFIG,
  ...over,
});

let counter = 0;
export function item(
  over: Omit<Partial<QueueItem>, 'conditions' | 'limits'> & {
    conditions?: Partial<QueueConditions>;
    limits?: Partial<QueueLimits>;
  } = {},
): QueueItem {
  counter += 1;
  const { conditions, limits, ...rest } = over;
  const base = makeItem({
    id: over.id ?? `i${counter}`,
    agentId: over.agentId ?? 'a1',
    text: over.text ?? `message ${counter}`,
    now: over.createdAt ?? T0 - 60_000,
    order: over.order ?? counter,
    options: {
      conditions: {
        prev: 'any',
        after: null,
        notBefore: null,
        presence: false,
        hours: 'any',
        ...conditions,
      },
      limits: { expireAfterMs: null, expireAt: null, maxTurnMs: null, ...limits },
      onFail: over.onFail ?? null,
    },
  });
  return { ...base, ...rest, conditions: base.conditions, limits: base.limits };
}
