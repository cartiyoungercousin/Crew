import { useEffect, useState } from 'react';
import { History, Play } from 'lucide-react';
import type { RunSummary } from '@shared/workflowHistory';
import { formatDuration } from '@shared/workflowRunTimeline';
import { Icon } from '../../shared/theme/Icon';
import { tip } from '../../shared/theme/TooltipHost';
import { useWorkflowRuns } from '../../shared/useWorkflows';

const STATUS_TEXT: Record<RunSummary['status'], string> = {
  running: 'Running',
  paused: 'Paused',
  done: 'Done',
  stopped: 'Stopped',
};

export function WorkflowRunHistory({
  workflowId,
  activeReplay,
  onReplay,
  onWatch,
}: {
  workflowId: string | null;
  activeReplay: string | null;
  onReplay: (runId: string) => void;
  onWatch: (runId: string) => void;
}) {
  const [rows, setRows] = useState<RunSummary[]>([]);
  const [loaded, setLoaded] = useState(false);
  // reload when a run starts or ends (the live list changes)
  const liveKey = useWorkflowRuns()
    .filter((r) => r.workflowId === workflowId)
    .map((r) => `${r.id}:${r.status}`)
    .join(',');

  useEffect(() => {
    if (workflowId === null) return;
    let cancelled = false;
    void window.crew
      .listWorkflowHistory({ workflowId, limit: 20 })
      .then((list) => {
        if (cancelled) return;
        setRows(list);
        setLoaded(true);
      })
      .catch(() => {
        if (!cancelled) setLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, [workflowId, liveKey]);

  if (workflowId === null) {
    return <p className="muted small">Save the workflow to see its runs.</p>;
  }
  return (
    <div className="wfh" data-testid="run-history">
      <span className="wfe-label">
        <Icon icon={History} /> Past runs
      </span>
      {loaded && rows.length === 0 && <p className="muted small">No runs yet.</p>}
      <ul className="wfh-list">
        {rows.map((r) => {
          const active = r.status === 'running' || r.status === 'paused';
          return (
            <li
              key={r.id}
              className="wfh-row"
              data-status={r.status}
              data-active={activeReplay === r.id || undefined}
            >
              <span className="wf-badge" data-status={r.status}>
                {STATUS_TEXT[r.status]}
              </span>
              <span className="wfh-info">
                <span>
                  {new Date(r.startedAt).toLocaleString([], {
                    weekday: 'short',
                    hour: 'numeric',
                    minute: '2-digit',
                  })}
                </span>
                <span className="muted small">
                  {r.kind === 'armed' ? 'a trigger' : 'you'} · {r.turnsUsed}/{r.worstCaseTurns}{' '}
                  turns
                  {r.durationMs !== null ? ` · ${formatDuration(r.durationMs)}` : ''}
                </span>
              </span>
              <button
                type="button"
                className="secondary compact"
                onClick={() => (active ? onWatch(r.id) : onReplay(r.id))}
                {...tip(
                  active
                    ? 'Watch it live'
                    : 'Play it back on the board. No agent is asked for anything.',
                )}
              >
                {active ? (
                  'Watch'
                ) : (
                  <>
                    <Icon icon={Play} /> Replay
                  </>
                )}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
