import { useLayoutEffect, useRef, type CSSProperties } from 'react';
import { Focus } from 'lucide-react';
import { approvalSummary, formatClock, needsYouQueue, waitedMs } from '@shared/monitor';
import { Icon } from '../../shared/theme/Icon';
import { tip } from '../../shared/theme/TooltipHost';
import { useAgents } from '../../shared/useAgents';
import { useClock } from '../../shared/useClock';
import { setFocusMode, useFocusMode } from '../../shared/useFocusMode';
import { setStripBox } from '../scene/stripBox';
import { useOffice } from './useOffice';

// At most this many chips show; the rest are "+N".
const MAX_CHIPS = 4;

interface Props {
  onSelect: (agentId: string) => void;
}

export function NeedsYouStrip({ onSelect }: Props) {
  const office = useOffice();
  const agents = useAgents();
  const focus = useFocusMode();
  const queue = needsYouQueue(agents);
  const now = useClock(queue.length > 0);
  const strip = useRef<HTMLDivElement>(null);
  // after every draw (the clock draws it each second while anybody waits)
  useLayoutEffect(() => {
    const el = strip.current;
    const last = el ? [...el.children].map((e) => e.getBoundingClientRect()) : [];
    setStripBox(
      last.length > 0
        ? {
            right: Math.max(...last.map((r) => r.right)),
            bottom: Math.max(...last.map((r) => r.bottom)),
          }
        : null,
    );
  });
  useLayoutEffect(() => () => setStripBox(null), []);
  if (queue.length === 0 && !focus) return null;

  const shown = queue.slice(0, MAX_CHIPS);
  const more = queue.length - shown.length;
  return (
    <div ref={strip} className="ny-strip" role="status" aria-live="polite" aria-label="Needs you">
      {focus && (
        <button
          type="button"
          className="ghost compact ny-focus"
          onClick={() => setFocusMode(false)}
          {...tip('Focus mode is on. Click to turn it off.', { side: 'bottom' })}
        >
          <Icon icon={Focus} />
          {queue.length === 0 ? 'All quiet' : 'Focus'}
        </button>
      )}
      {shown.map((entry) => (
        <button
          key={entry.agentId}
          type="button"
          className="ny-chip"
          data-danger={entry.approval.dangerReason ? 'true' : undefined}
          style={{ ['--accent' as string]: entry.color } as CSSProperties}
          onClick={() => {
            office.focusAgent(entry.agentId);
            onSelect(entry.agentId);
          }}
          aria-label={`${entry.name} is waiting: ${approvalSummary(entry.approval)}`}
          {...tip(
            `${approvalSummary(entry.approval)}${entry.count > 1 ? ` (+${entry.count - 1} more)` : ''}${entry.approval.dangerReason ? `\n${entry.approval.dangerReason}` : ''}\nClick to answer`,
            { side: 'bottom' },
          )}
        >
          <span className="ny-dot" aria-hidden="true" />
          <span className="ny-name">{entry.name}</span>
          <span className="ny-what">{approvalSummary(entry.approval)}</span>
          {entry.count > 1 && <span className="ny-count">+{entry.count - 1}</span>}
          {/* hidden from screen readers */}
          <span className="ny-timer" aria-hidden="true">
            {formatClock(waitedMs(entry.since, now))}
          </span>
        </button>
      ))}
      {more > 0 && <span className="ny-more">+{more} more</span>}
    </div>
  );
}
