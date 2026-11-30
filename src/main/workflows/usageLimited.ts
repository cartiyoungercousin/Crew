// "This room is out of its plan limit": what holds an armed workflow back.

import type { AgentState } from '@shared/agent';
import { limitStillOn } from '@shared/queue/model';

type LimitedAgent = Pick<AgentState, 'limit'> & {
  config: Pick<AgentState['config'], 'workspacePath'>;
};

export function workspaceLimited(
  agents: readonly LimitedAgent[],
  workspace: string,
  now: number,
): boolean {
  return agents.some(
    ({ config, limit }) =>
      config.workspacePath === workspace &&
      limit?.status === 'rejected' &&
      (limit.resetsAt === undefined || limitStillOn(limit, now) !== null),
  );
}
