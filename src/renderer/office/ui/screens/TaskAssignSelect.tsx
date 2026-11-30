import { isExternalAgent } from '@shared/agent';
import { useAgents } from '../../../shared/useAgents';
import { Select } from '../Select';
import { openTaskAssign } from './taskAssignDraft';
import { dropCheck } from './taskLogic';

export function TaskAssignSelect({ taskId, title }: { taskId: string; title: string }) {
  const agents = useAgents().filter((a) => !isExternalAgent(a));
  return (
    <Select
      className="ib-assign"
      value=""
      aria-label={`Assign ${title} to an agent`}
      disabled={agents.length === 0}
      onChange={(e) => {
        if (e.target.value !== '') openTaskAssign({ taskId, agentId: e.target.value });
      }}
    >
      <option value="">Assign to…</option>
      {agents.map((a) => {
        const check = dropCheck(a);
        return (
          <option key={a.config.id} value={a.config.id} disabled={!check.ok}>
            {a.config.name}
            {check.ok ? '' : ' (busy)'}
          </option>
        );
      })}
    </Select>
  );
}
