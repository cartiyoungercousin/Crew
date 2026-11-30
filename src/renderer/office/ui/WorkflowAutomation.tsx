import { useEffect, useState } from 'react';
import { OUTCOME_TEXT, RE_ARM_TEXT, type ArmSheet } from '@shared/workflowArming';
import type { RunHistoryFilter, RunSummary } from '@shared/workflowHistory';
import type { DryRunPreview } from '@shared/workflowPreview';
import { useAutomation, useWorkflowNotices } from '../../shared/useWorkflows';
import { ErrorNote } from './ErrorNote';
import { errorMessage } from './format';
import { Select } from './Select';

export function AutomationStrip({ compact = false }: { compact?: boolean }) {
  const status = useAutomation();
  const notices = useWorkflowNotices();
  const [error, setError] = useState<string | null>(null);
  const act = async (fn: () => Promise<unknown>) => {
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  const anyGrant = status.grants.length > 0;
  const counter = (
    <span
      className="wf-counter"
      data-testid="automated-turns"
      title="Turns started by workflows you armed. Armed workflows only run within the budget you set."
    >
      Automated turns (armed workflows): <strong>{status.turnsToday}</strong> / {status.dailyCap}{' '}
      today
    </span>
  );
  if (compact) return status.armedCount > 0 || anyGrant || status.turnsToday > 0 ? counter : null;
  return (
    <section className="wf-section wf-automation" aria-label="Automation">
      <div className="wf-counter-row">{counter}</div>
      {anyGrant && (
        <div className="wf-actions">
          <button
            type="button"
            className="secondary compact"
            disabled={status.armedCount === 0}
            onClick={() => void act(() => window.crew.pauseAllWorkflows())}
          >
            Pause all
          </button>
          <button
            type="button"
            className="danger compact"
            onClick={() => void act(() => window.crew.stopAllWorkflows())}
          >
            Stop all
          </button>
        </div>
      )}
      {status.rearmPending > 0 && (
        <div className="confirm-box" role="status">
          <strong>{RE_ARM_TEXT(status.rearmPending)}</strong>
          <p className="muted small">
            {status.rearmReason === 'restart'
              ? 'They came back snoozed when Crew started. Nothing runs until you re-arm them. Missed schedules never catch up.'
              : 'You paused them. Nothing runs until you resume.'}
          </p>
          <div className="confirm-actions">
            <button
              type="button"
              className="compact"
              onClick={() => void act(() => window.crew.rearmAllWorkflows())}
            >
              {status.rearmReason === 'restart' ? 'Re-arm' : 'Resume'}
            </button>
          </div>
        </div>
      )}
      {status.recentDrops.length > 0 && (
        <details>
          <summary className="small">
            {status.recentDrops.length} trigger{status.recentDrops.length === 1 ? '' : 's'} did not
            start a run
          </summary>
          <ul className="wf-drops small">
            {status.recentDrops.map((d) => (
              <li key={d.id}>
                {new Date(d.ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}:{' '}
                {OUTCOME_TEXT[d.outcome]} ({d.summary})
              </li>
            ))}
          </ul>
        </details>
      )}
      {notices.length > 0 && (
        <p className="muted small" role="status">
          {notices[0]?.workflowName}: {notices[0]?.text}
        </p>
      )}
      {error && <ErrorNote error={error} />}
    </section>
  );
}

const hours = Array.from({ length: 24 }, (_, h) => h);

export function ArmSheetView({
  workflowId,
  onBack,
  onDone,
}: {
  workflowId: string;
  onBack: () => void;
  onDone: () => void;
}) {
  const [sheet, setSheet] = useState<ArmSheet | null | undefined>(undefined);
  const [perRun, setPerRun] = useState(0);
  const [perDay, setPerDay] = useState(0);
  const [quietOn, setQuietOn] = useState(false);
  const [start, setStart] = useState(22);
  const [end, setEnd] = useState(7);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void window.crew.getArmSheet(workflowId).then((s) => {
      setSheet(s);
      if (!s) return;
      setPerRun(s.grant?.perRunBudget ?? s.perRunDefault);
      setPerDay(s.grant?.perDayBudget ?? s.perDayDefault);
      const q = s.grant?.quiet ?? s.quietDefault;
      if (q) {
        setQuietOn(true);
        setStart(q.start);
        setEnd(q.end);
      }
    });
  }, [workflowId]);

  if (sheet === undefined) return <p className="muted small">Loading…</p>;
  if (sheet === null) {
    return (
      <>
        <ErrorNote error="That workflow is gone." />
        <button type="button" className="secondary" onClick={onBack}>
          Back
        </button>
      </>
    );
  }
  const maxPerDay = Math.min(perDay, sheet.globalDailyCap);
  const arm = async () => {
    setBusy(true);
    setError(null);
    try {
      const result = await window.crew.armWorkflow({
        workflowId,
        perRunBudget: perRun,
        perDayBudget: perDay,
        quiet: quietOn ? { start, end } : null,
      });
      if (result.ok) onDone();
      else setError(result.error);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const number = (value: string) => Math.max(0, Math.floor(Number(value) || 0));
  return (
    <div className="wf-run-dialog wf-arm">
      <p>
        <strong>{sheet.workflowName}</strong>
        <br />
        <span className="muted small">{sheet.triggerText}</span>
      </p>
      <p className="muted small">
        One run can use up to {sheet.worstCaseTurns} {sheet.worstCaseTurns === 1 ? 'turn' : 'turns'}{' '}
        (the worst case).
      </p>
      <label className="wf-field">
        <span className="muted small">Turns per run (at most {sheet.perRunCap})</span>
        <input
          type="number"
          min={0}
          max={sheet.perRunCap}
          value={perRun}
          onChange={(e) => setPerRun(number(e.target.value))}
          aria-label="Turns per run"
        />
      </label>
      <label className="wf-field">
        <span className="muted small">
          Turns per day (at most {sheet.perDayCap}; all armed workflows together:{' '}
          {sheet.globalDailyCap})
        </span>
        <input
          type="number"
          min={0}
          max={sheet.perDayCap}
          value={perDay}
          onChange={(e) => setPerDay(number(e.target.value))}
          aria-label="Turns per day"
        />
      </label>
      <label className="wf-check">
        <input type="checkbox" checked={quietOn} onChange={(e) => setQuietOn(e.target.checked)} />
        Quiet hours (no runs start)
      </label>
      {quietOn && (
        <div className="wf-actions">
          <Select
            value={start}
            onChange={(e) => setStart(Number(e.target.value))}
            aria-label="Quiet from"
          >
            {hours.map((h) => (
              <option key={h} value={h}>
                from {String(h).padStart(2, '0')}:00
              </option>
            ))}
          </Select>
          <Select
            value={end}
            onChange={(e) => setEnd(Number(e.target.value))}
            aria-label="Quiet until"
          >
            {hours.map((h) => (
              <option key={h} value={h}>
                until {String(h).padStart(2, '0')}:00
              </option>
            ))}
          </Select>
        </div>
      )}
      <p data-testid="arm-max-per-day">
        <strong>
          {sheet.worstCaseTurns === 0
            ? 'This starts no agent turns. It can only run checks, waits and notifications.'
            : `This can start up to ${maxPerDay} ${maxPerDay === 1 ? 'turn' : 'turns'} a day without asking you.`}
        </strong>
      </p>
      <p className="muted small">
        It runs one at a time, never while the room shows “usage limit reached”, and never approves
        a tool request for you. Editing it disarms it.
      </p>
      {sheet.blocker && <ErrorNote error={sheet.blocker} />}
      {error && <ErrorNote error={error} />}
      <div className="wf-actions">
        <button type="button" className="secondary" onClick={onBack} disabled={busy}>
          Back
        </button>
        <button type="button" onClick={() => void arm()} disabled={busy || sheet.blocker !== null}>
          {busy
            ? 'Arming…'
            : sheet.grant && sheet.grant.status !== 'disarmed'
              ? 'Update arming'
              : 'Arm it'}
        </button>
      </div>
    </div>
  );
}

export function DryRunView({ preview }: { preview: DryRunPreview }) {
  return (
    <div className="wf-dryrun" data-testid="dry-run">
      <ol className="wf-outline">
        {preview.path.map((line, i) => (
          <li
            key={`${line.position}-${i}`}
            style={{ paddingLeft: `calc(var(--sp-4) * ${line.depth})` }}
          >
            {line.text}
          </li>
        ))}
      </ol>
      {preview.checks.length > 0 && (
        <p className="small">
          Checks run:{' '}
          {preview.checks.map((c) => c.command ?? `(${c.error ?? 'cannot run'})`).join(', ')}
        </p>
      )}
      {preview.gates.length > 0 && (
        <p className="small">Gates: {preview.gates.length} (you decide at each one)</p>
      )}
      {preview.untrustedInput && (
        <p className="wf-warning small">
          Some text in the instructions comes from outside (an issue or pull request). A note tells
          the agent not to treat it as instructions.
        </p>
      )}
      {preview.instructions.map((ins) => (
        <details key={ins.position}>
          <summary className="small">
            Instruction for {ins.agents.join(', ') || ins.stepName}
          </summary>
          <pre className="wf-preview-text">{ins.text}</pre>
        </details>
      ))}
    </div>
  );
}

export function HistoryList({
  onBack,
  onReplay,
}: {
  onBack: () => void;
  onReplay?: (runId: string) => void;
}) {
  const [status, setStatus] = useState('');
  const [kind, setKind] = useState('');
  const [rows, setRows] = useState<RunSummary[]>([]);
  useEffect(() => {
    const filter: RunHistoryFilter = {
      limit: 30,
      ...(status !== '' ? { statuses: [status as RunSummary['status']] } : {}),
      ...(kind === 'manual' || kind === 'armed' ? { kind } : {}),
    };
    void window.crew
      .listWorkflowHistory(filter)
      .then(setRows)
      .catch(() => setRows([]));
  }, [status, kind]);
  return (
    <div className="wf-section">
      <div className="wf-actions">
        <Select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">
          <option value="">Any status</option>
          <option value="done">Done</option>
          <option value="stopped">Stopped</option>
          <option value="running">Running</option>
          <option value="paused">Paused</option>
        </Select>
        <Select value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Started by">
          <option value="">Started by anyone</option>
          <option value="manual">You</option>
          <option value="armed">A trigger</option>
        </Select>
      </div>
      {rows.length === 0 && <p className="muted small">No runs yet.</p>}
      <ul className="wf-list">
        {rows.map((r) => (
          <li key={r.id} className="wf-item">
            <strong className="wf-item-name">{r.workflowName || 'Workflow'}</strong>
            <span className="muted small">
              {r.status} · {r.kind === 'armed' ? 'trigger' : 'you'} · {r.turnsUsed}/
              {r.worstCaseTurns} turns · {new Date(r.startedAt).toLocaleString()}
              {r.durationMs !== null ? ` · ${Math.round(r.durationMs / 1000)} s` : ''}
            </span>
            {r.error && <span className="muted small">{r.error}</span>}
            {onReplay && r.status !== 'running' && r.status !== 'paused' && (
              <div className="wf-item-actions">
                <button type="button" className="secondary compact" onClick={() => onReplay(r.id)}>
                  Replay on the whiteboard
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
      <button type="button" className="secondary compact" onClick={onBack}>
        Back
      </button>
    </div>
  );
}
