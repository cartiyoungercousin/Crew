// A workflow run keeps the agent's name as it was when the run started (agentName on each step).

import type { WorkflowRunView } from '@shared/workflow';

export function withLiveNames(
  run: WorkflowRunView,
  names: ReadonlyMap<string, string> | readonly { config: { id: string; name: string } }[],
): WorkflowRunView {
  const lookup =
    names instanceof Map
      ? names
      : new Map(
          (names as readonly { config: { id: string; name: string } }[]).map((a) => [
            a.config.id,
            a.config.name,
          ]),
        );
  if (run.steps.every((s) => (lookup.get(s.agentId) ?? s.agentName) === s.agentName)) return run;
  return {
    ...run,
    steps: run.steps.map((s) => {
      const live = lookup.get(s.agentId);
      return live === undefined || live === s.agentName ? s : { ...s, agentName: live };
    }),
  };
}
