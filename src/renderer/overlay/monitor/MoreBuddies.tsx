import type { AgentState } from '@shared/agent';
import { tip } from '../../shared/theme/TooltipHost';

interface Props {
  hidden: readonly AgentState[];
  /** Open the monitor drawer on the first of them (it lists every agent) */
  onOpen: (agentId: string) => void;
  clearEdge: 'left' | 'right' | null;
}

export function MoreBuddies({ hidden, onOpen, clearEdge }: Props) {
  const first = hidden[0];
  if (!first) return null;
  const names = hidden.map((a) => a.config.name);
  const text =
    names.length <= 4
      ? `Not on the screen: ${names.join(', ')}`
      : `Not on the screen: ${names.slice(0, 4).join(', ')} and ${names.length - 4} more`;
  return (
    <button
      type="button"
      className="mn-more"
      data-hit
      data-clear={clearEdge ?? undefined}
      aria-label={`${hidden.length} more ${hidden.length === 1 ? 'agent' : 'agents'}. Open the monitor.`}
      onClick={() => onOpen(first.config.id)}
      {...tip(text, { side: 'top' })}
    >
      +{hidden.length}
    </button>
  );
}
