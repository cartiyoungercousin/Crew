import { describe, expect, it } from 'vitest';
import type { AgentState } from '@shared/agent';
import { LIMIT_RESET_MARGIN_MS } from '@shared/queue/model';
import { workspaceLimited } from './usageLimited';

const T = 1_000_000;
const agent = (limit: { status: 'warning' | 'rejected'; resetsAt?: number } | null) => ({
  config: { workspacePath: '/ws/a' },
  limit: (limit === null ? null : { ...limit, turnId: 't', ts: 0 }) as AgentState['limit'],
});

describe('a room at its plan limit', () => {
  it('is limited until the reset time the tool gave has passed, not until the next turn', () => {
    const agents = [agent({ status: 'rejected', resetsAt: T })];
    expect(workspaceLimited(agents, '/ws/a', T - 1)).toBe(true);
    expect(workspaceLimited(agents, '/ws/a', T + LIMIT_RESET_MARGIN_MS)).toBe(false);
  });

  it('stays limited when the tool gave no time; a warning or another room is no limit', () => {
    expect(workspaceLimited([agent({ status: 'rejected' })], '/ws/a', T)).toBe(true);
    expect(workspaceLimited([agent({ status: 'warning', resetsAt: T })], '/ws/a', 0)).toBe(false);
    expect(workspaceLimited([agent(null)], '/ws/a', 0)).toBe(false);
    expect(workspaceLimited([agent({ status: 'rejected' })], '/ws/b', T)).toBe(false);
  });
});
