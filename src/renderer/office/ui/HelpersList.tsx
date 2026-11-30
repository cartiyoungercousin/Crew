import { useEffect, useMemo, useRef, useState } from 'react';
import type { AgentState } from '@shared/agent';
import { elapsedText } from '@shared/externalInfo';
import { helperRows, type HelperRow } from '@shared/helpers';
import { useHelperFocus } from './helperFocus';
import { openHelper } from './helpers/helperNav';
import { tip } from '../../shared/theme/TooltipHost';

export function helperMeta(row: HelperRow, now: number): string {
  const parts: string[] = [];
  if (row.state === 'running') {
    if (row.model) parts.push(row.model);
    if (row.background) parts.push('background');
    parts.push(row.startedAt !== undefined ? elapsedText(row.startedAt, now) : 'running');
  } else {
    parts.push(row.state);
    if (row.model) parts.push(row.model);
    if (row.endedAt !== undefined && row.startedAt !== undefined) {
      parts.push(
        `ran ${elapsedText(row.startedAt, row.endedAt).replace('just started', 'under a minute')}`,
      );
    }
  }
  return parts.join(' · ');
}

// One helper line.
export function HelperLine({
  row,
  now,
  highlighted,
  onOpen,
}: {
  row: HelperRow;
  now: number;
  highlighted?: boolean;
  onOpen?: () => void;
}) {
  const body = (
    <>
      <span className="helper-dot" data-state={row.state} aria-hidden="true" />
      <strong>{row.title}</strong>
      {row.detail && <span className="muted"> {row.detail}</span>}
      <span className="muted"> {helperMeta(row, now)}</span>
    </>
  );
  return (
    <li
      className="helper-line"
      data-state={row.state}
      data-helper-id={row.id}
      data-highlighted={highlighted ? 'true' : undefined}
      style={{ paddingLeft: `${row.depth * 14}px` }}
    >
      {onOpen ? (
        <button
          type="button"
          className="helper-line-open"
          onClick={onOpen}
          data-testid="helper-line-open"
          {...tip('See what this helper is doing')}
        >
          {body}
        </button>
      ) : (
        body
      )}
    </li>
  );
}

export function HelpersList({ agent }: { agent: AgentState }) {
  const [now, setNow] = useState(() => Date.now());
  const anything = agent.subagents.length > 0 || (agent.finishedSubagents?.length ?? 0) > 0;
  useEffect(() => {
    if (!anything) return;
    const timer = window.setInterval(() => setNow(Date.now()), 20_000);
    return () => window.clearInterval(timer);
  }, [anything]);
  const rows = useMemo(
    () => helperRows(agent, now),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [agent.subagents, agent.finishedSubagents, now],
  );
  const focus = useHelperFocus(agent.config.id);
  const box = useRef<HTMLDivElement>(null);
  const [highlight, setHighlight] = useState<string | null>(null);
  const [finishedOpen, setFinishedOpen] = useState(false);
  const focusNonce = focus?.nonce;
  const focusId = focus?.helperId;
  useEffect(() => {
    if (focusId === undefined) return;
    const timer = window.setTimeout(() => {
      setHighlight(focusId);
      if (rows.some((r) => r.id === focusId && r.state !== 'running')) setFinishedOpen(true);
      box.current
        ?.querySelector(`[data-helper-id="${CSS.escape(focusId)}"]`)
        ?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    }, 60);
    const off = window.setTimeout(() => setHighlight(null), 4000);
    return () => {
      window.clearTimeout(timer);
      window.clearTimeout(off);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusNonce, focusId]);
  if (rows.length === 0) return null;
  const running = rows.filter((r) => r.state === 'running');
  const ended = rows.filter((r) => r.state !== 'running');
  return (
    <div className="helpers-list" data-testid="helpers-list" ref={box}>
      <div className="muted small">
        {running.length > 0
          ? `Helpers (${running.length} running)`
          : `Helpers (${ended.length} finished)`}
      </div>
      {running.length > 0 && (
        <ul className="external-subagents small" data-testid="helpers-running">
          {running.map((r) => (
            <HelperLine
              key={r.id}
              row={r}
              now={now}
              highlighted={highlight === r.id}
              onOpen={() => openHelper(agent.config.id, r.id)}
            />
          ))}
        </ul>
      )}
      {ended.length > 0 && (
        <details
          className="helpers-finished small"
          data-testid="helpers-finished"
          open={finishedOpen}
          onToggle={(e) => setFinishedOpen((e.currentTarget as HTMLDetailsElement).open)}
        >
          <summary className="muted">Finished ({ended.length})</summary>
          <ul className="external-subagents">
            {ended.map((r) => (
              <HelperLine
                key={r.id}
                row={r}
                now={now}
                highlighted={highlight === r.id}
                onOpen={() => openHelper(agent.config.id, r.id)}
              />
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
