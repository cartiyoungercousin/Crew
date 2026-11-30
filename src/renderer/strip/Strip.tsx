import { useLayoutEffect, useRef, type CSSProperties } from 'react';
import { needYouWords } from '@shared/monitor';
import { buildStrip, waitText, type StripRow } from '@shared/stripModel';
import { tip } from '../shared/theme/TooltipHost';
import { useAgents } from '../shared/useAgents';
import { useSteadyAgents } from '../shared/stateHold';
import { useOffTrack } from '../shared/offTrackStore';
import { useHotkey } from '../shared/useHotkeys';
import { useClock } from '../shared/useClock';

function Row({ row }: { row: StripRow }) {
  return (
    <li>
      <button
        type="button"
        className="strip-row"
        data-status={row.status}
        data-needs={row.needsYou ? 'true' : undefined}
        style={{ '--agent': row.color } as CSSProperties}
        onClick={() => void window.crew.focusAgentInOffice(row.agentId)}
        data-offtrack={row.offTrack !== null ? 'true' : undefined}
        aria-label={`${row.name}: ${row.text}${row.waiting > 1 ? `, ${row.waiting} requests` : ''}${row.offTrack !== null ? `, looks off track: ${row.offTrack}` : ''}. Open`}
        {...tip(
          row.offTrack !== null
            ? `Open ${row.name}\nLooks off track: ${row.offTrack}`
            : `Open ${row.name}`,
          { side: 'left' },
        )}
      >
        <span className="strip-bar" aria-hidden="true" />
        <span className="strip-mono" aria-hidden="true">
          {row.monogram}
        </span>
        <span className="strip-name">{row.name}</span>
        <span className="strip-state">
          <span className="strip-sq" aria-hidden="true" />
          <span className="strip-state-text">
            {row.text}
            {row.waiting > 1 ? ` (${row.waiting})` : ''}
          </span>
          {row.waitedMs !== null && row.needsYou && (
            <span className="strip-wait">{waitText(row.waitedMs)}</span>
          )}
          {row.offTrack !== null && <span className="strip-off" aria-hidden="true" />}
        </span>
      </button>
    </li>
  );
}

export function Strip() {
  // each agent's state is held a moment (stateHold.ts)
  const agents = useSteadyAgents(useAgents());
  const overlayKey = useHotkey('overlay');
  // ticks while a request waits, so "2 min" moves; otherwise the strip is idle
  const now = useClock(agents.some((a) => a.pendingApprovals.length > 0));
  const offTrack = useOffTrack();
  const model = buildStrip(agents, now, undefined, offTrack);
  const innerRef = useRef<HTMLDivElement>(null);

  // the window is as tall as its rows
  useLayoutEffect(() => {
    const el = innerRef.current;
    if (!el) return;
    const send = () => window.crew.stripResize(Math.ceil(el.getBoundingClientRect().height));
    send();
    const observer = new ResizeObserver(send);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      className="strip"
      ref={innerRef}
      role="region"
      aria-label="Agent status"
      data-testid="strip"
    >
      <header className="strip-head">
        <span className="strip-title">Crew</span>
        <span className="strip-counts">
          <span className="strip-count" data-tone={model.needsYou > 0 ? 'signal' : 'off'}>
            <b>{model.needsYou}</b> {needYouWords(model.needsYou)}
          </span>
          {model.errors > 0 && (
            <span className="strip-count" data-tone="fault">
              <b>{model.errors}</b> error{model.errors === 1 ? '' : 's'}
            </span>
          )}
        </span>
        <span className="strip-spacer" />
        <button
          type="button"
          className="strip-btn"
          onClick={() => void window.crew.focusOffice()}
          data-testid="strip-open"
          {...tip('Open Crew', { side: 'bottom' })}
        >
          Open
        </button>
        <button
          type="button"
          className="strip-btn"
          onClick={() => void window.crew.toggleDeskMode()}
          aria-label="Turn the status strip off"
          data-testid="strip-off"
          {...tip(
            overlayKey.kbd
              ? `Turn the strip off (${overlayKey.kbd} brings it back)`
              : 'Turn the strip off',
            { side: 'bottom' },
          )}
        >
          Off
        </button>
      </header>
      {model.rows.length === 0 ? (
        <p className="strip-empty">No agents yet.</p>
      ) : (
        <ul className="strip-list">
          {model.rows.map((row) => (
            <Row key={row.agentId} row={row} />
          ))}
        </ul>
      )}
      {model.more > 0 && (
        <button type="button" className="strip-more" onClick={() => void window.crew.focusOffice()}>
          + {model.more} more
        </button>
      )}
    </div>
  );
}
