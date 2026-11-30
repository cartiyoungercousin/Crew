import { useRef } from 'react';
import type { AgentState } from '@shared/agent';
import { tip } from '../../shared/theme/TooltipHost';
import { useFloorZone, type FloorZoneReport } from './floorZone';

interface Props {
  /** The agents that have no buddy on the screen (desk mode shows at most ten) */
  hidden: readonly AgentState[];
  onOpen: (agentId: string) => void;
  clearEdge: 'left' | 'right' | null;
  // The stretch of the floor the chip covers, so the buddies keep out from under it.
  onFloorZone?: FloorZoneReport;
}

export function MoreBuddies({ hidden, onOpen, clearEdge, onFloorZone }: Props) {
  const ref = useRef<HTMLButtonElement>(null);
  const first = hidden[0];
  useFloorZone(ref, 'more', first !== undefined, clearEdge ?? '', onFloorZone);
  if (!first) return null;
  const names = hidden.map((a) => a.config.name);
  const text =
    names.length <= 4
      ? `Not on the screen: ${names.join(', ')}`
      : `Not on the screen: ${names.slice(0, 4).join(', ')} and ${names.length - 4} more`;
  return (
    <button
      ref={ref}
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
