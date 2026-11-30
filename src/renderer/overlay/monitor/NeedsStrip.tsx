import { useRef, type CSSProperties } from 'react';
import type { AgentState } from '@shared/agent';
import { approvalSummary, formatClock, needsYouQueue, waitedMs } from '@shared/monitor';
import { tip } from '../../shared/theme/TooltipHost';
import { useClock } from '../../shared/useClock';
import { useFloorZone, type FloorZoneReport } from './floorZone';

const MAX_CHIPS = 3;

interface Props {
  agents: readonly AgentState[];
  onOpen: (agentId: string) => void;
  clearEdge: 'left' | 'right' | null;
  onFloorZone?: FloorZoneReport;
}

/** What a screen reader hears when the queue changes: who, never the ticking timers */
export function needsYouAnnouncement(names: readonly string[]): string {
  if (names.length === 0) return '';
  if (names.length === 1) return `${names[0]} needs you`;
  if (names.length === 2) return `${names[0]} and ${names[1]} need you`;
  return `${names.length} agents need you`;
}

export function NeedsStrip({ agents, onOpen, clearEdge, onFloorZone }: Props) {
  const queue = needsYouQueue(agents);
  const now = useClock(queue.length > 0);
  const ref = useRef<HTMLDivElement>(null);
  useFloorZone(ref, 'needs', queue.length > 0, clearEdge ?? '', onFloorZone);
  const live = (
    <span className="mn-sr" role="status">
      {needsYouAnnouncement(queue.map((e) => e.name))}
    </span>
  );
  if (queue.length === 0) return <>{live}</>;
  const shown = queue.slice(0, MAX_CHIPS);
  const more = queue.length - shown.length;
  return (
    <>
      {live}
      <div
        ref={ref}
        className="mn-strip"
        data-hit
        data-clear={clearEdge ?? undefined}
        role="region"
        aria-label="Needs you"
      >
        <span className="mn-strip-title" aria-hidden="true">
          Needs you
        </span>
        {shown.map((entry) => (
          <button
            key={entry.agentId}
            type="button"
            className="mn-chip"
            style={{ ['--accent' as string]: entry.color } as CSSProperties}
            onClick={() => onOpen(entry.agentId)}
            aria-label={`${entry.name} is waiting: ${approvalSummary(entry.approval)}. Open`}
            {...tip(approvalSummary(entry.approval), { side: 'top' })}
          >
            <span className="mn-dot" aria-hidden="true" />
            <span className="mn-chip-name">{entry.name}</span>
            <span
              className="mn-chip-timer"
              data-danger={entry.approval.dangerReason ? 'true' : undefined}
              aria-hidden="true"
            >
              {formatClock(waitedMs(entry.since, now))}
            </span>
          </button>
        ))}
        {more > 0 && (
          <button
            type="button"
            className="mn-strip-more"
            onClick={() => onOpen(queue[MAX_CHIPS]!.agentId)}
            aria-label={`${more} more waiting. Open`}
            {...tip(
              queue
                .slice(MAX_CHIPS)
                .map((e) => e.name)
                .join(', '),
              { side: 'top' },
            )}
          >
            +{more}
          </button>
        )}
      </div>
    </>
  );
}
