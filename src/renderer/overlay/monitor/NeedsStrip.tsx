import type { CSSProperties } from 'react';
import type { AgentState } from '@shared/agent';
import { approvalSummary, formatClock, needsYouQueue, waitedMs } from '@shared/monitor';
import { tip } from '../../shared/theme/TooltipHost';
import { useClock } from '../../shared/useClock';

const MAX_CHIPS = 3;

interface Props {
  agents: readonly AgentState[];
  // Open the drawer on its Approvals tab, on this agent.
  onOpen: (agentId: string) => void;
  clearEdge: 'left' | 'right' | null;
}

export function NeedsStrip({ agents, onOpen, clearEdge }: Props) {
  const queue = needsYouQueue(agents);
  const now = useClock(queue.length > 0);
  if (queue.length === 0) return null;
  const shown = queue.slice(0, MAX_CHIPS);
  const more = queue.length - shown.length;
  return (
    <div
      className="mn-strip"
      data-hit
      data-clear={clearEdge ?? undefined}
      role="status"
      aria-live="polite"
    >
      <span className="mn-strip-title">Needs you</span>
      {shown.map((entry) => (
        <button
          key={entry.agentId}
          type="button"
          className="mn-chip"
          style={{ ['--accent' as string]: entry.color } as CSSProperties}
          onClick={() => onOpen(entry.agentId)}
          aria-label={`${entry.name} is waiting: ${approvalSummary(entry.approval)}`}
          {...tip(approvalSummary(entry.approval), { side: 'top' })}
        >
          <span className="mn-dot" aria-hidden="true" />
          <span className="mn-chip-name">{entry.name}</span>
          <span
            className="mn-chip-timer"
            data-danger={entry.approval.dangerReason ? 'true' : undefined}
          >
            {formatClock(waitedMs(entry.since, now))}
          </span>
        </button>
      ))}
      {more > 0 && <span className="mn-strip-more">+{more}</span>}
    </div>
  );
}
