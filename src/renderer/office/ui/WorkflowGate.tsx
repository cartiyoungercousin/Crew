import { useState } from 'react';
import { Check, X } from 'lucide-react';
import type { GateDecisionInput, WorkflowRunView } from '@shared/workflow';
import { formatDuration, reviewFacts } from '@shared/workflowRunTimeline';
import { Icon } from '../../shared/theme/Icon';
import { useAgents } from '../../shared/useAgents';
import { AgentSticker } from './AgentSticker';
import { ErrorNote } from './ErrorNote';
import { errorMessage } from './format';

const LABEL: Record<GateDecisionInput['kind'], string> = {
  approve: 'Approve',
  reject: 'Reject',
  accept: 'Accept',
  send_back: 'Send back',
  pick: 'Pick this one',
  continue: 'Carry on',
  stop: 'Stop the run',
};

function Fact({ ok, children }: { ok?: boolean; children: string }) {
  return (
    <li className="wf-fact" data-ok={ok === undefined ? undefined : ok}>
      {ok !== undefined && <Icon icon={ok ? Check : X} stroke={3} />}
      <span>{children}</span>
    </li>
  );
}

export function WorkflowGate({ run }: { run: WorkflowRunView }) {
  const gate = run.gate;
  const agents = useAgents();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!gate) return null;

  const decide = async (decision: GateDecisionInput) => {
    setBusy(true);
    setError(null);
    try {
      const result = await window.crew.decideWorkflowGate(run.id, decision);
      if (!result.ok) setError(result.error);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const withNote = (kind: Exclude<GateDecisionInput['kind'], 'pick'>): GateDecisionInput => ({
    kind,
    ...(note.trim() !== '' ? { note: note.trim() } : {}),
  });
  const facts = gate.kind === 'review' || gate.kind === 'approve' ? reviewFacts(run) : null;
  const factAgent = facts ? agents.find((a) => a.config.id === facts.agentId) : undefined;

  return (
    <div className="wf-gate" role="group" aria-label={`Gate: ${gate.name}`} data-kind={gate.kind}>
      <strong>{gate.kind === 'budget' ? 'Out of turns' : `Your decision: ${gate.name}`}</strong>
      {gate.prompt !== '' && <p className="small">{gate.prompt}</p>}

      {facts && (
        <div className="wf-gate-facts" aria-label="Facts for this decision">
          <div className="wf-fact-col">
            <span className="wfe-label">What changed</span>
            <ul>
              {factAgent && <li className="wf-fact">{factAgent.config.name} did the work</li>}
              <Fact>{`${facts.files.length} ${facts.files.length === 1 ? 'file' : 'files'}`}</Fact>
              <Fact>{`+${facts.added} -${facts.removed} lines`}</Fact>
            </ul>
            {facts.files.length > 0 && (
              <ul className="wf-fact-files">
                {facts.files.slice(0, 5).map((f) => (
                  <li key={f}>
                    <code>{f}</code>
                  </li>
                ))}
                {facts.files.length > 5 && (
                  <li className="muted small">and {facts.files.length - 5} more</li>
                )}
              </ul>
            )}
          </div>
          <div className="wf-fact-col">
            <span className="wfe-label">Test result</span>
            <ul>
              {facts.check ? (
                <Fact ok={facts.check.passed}>
                  {facts.check.passed
                    ? 'The check passed'
                    : `The check failed (exit ${facts.check.exitCode})`}
                </Fact>
              ) : (
                <li className="wf-fact muted">No check ran</li>
              )}
            </ul>
          </div>
        </div>
      )}

      {gate.kind === 'pick' && (
        <ul className="wf-pick wf-pick-columns">
          {gate.options.map((o) => (
            <li key={o.agentId} className="wf-pick-option">
              <span className="wf-pick-head">
                <AgentSticker agentId={o.agentId} size={28} />
                <strong>{o.agentName}</strong>
              </span>
              <ul className="wf-pick-facts">
                {o.check ? (
                  <Fact ok={o.check.passed}>
                    {o.check.passed ? 'Check passed' : `Check failed (exit ${o.check.exitCode})`}
                  </Fact>
                ) : (
                  <li className="wf-fact muted">No check</li>
                )}
                <Fact>{`+${o.added} -${o.removed} lines`}</Fact>
                <Fact>{`${o.filesChanged.length} ${o.filesChanged.length === 1 ? 'file' : 'files'}`}</Fact>
                <Fact>{formatDuration(o.durationMs)}</Fact>
                {o.branch !== '' && (
                  <li className="wf-fact">
                    <code>{o.branch}</code>
                  </li>
                )}
              </ul>
              <button
                type="button"
                className="compact"
                disabled={busy}
                onClick={() =>
                  void decide({
                    kind: 'pick',
                    agentId: o.agentId,
                    ...(note.trim() !== '' ? { note: note.trim() } : {}),
                  })
                }
              >
                {LABEL.pick}
              </button>
            </li>
          ))}
          {gate.options.length === 0 && <li className="muted small">No version finished.</li>}
        </ul>
      )}
      {(gate.allow.includes('send_back') ||
        gate.allow.includes('reject') ||
        gate.kind === 'pick') && (
        <label className="wf-field">
          <span className="muted small">
            A note (optional; sent to the next step as {'{gate.note}'})
          </span>
          <textarea
            rows={2}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            aria-label="Gate note"
          />
        </label>
      )}
      <div className="wf-run-actions">
        {gate.allow
          .filter((k) => k !== 'pick')
          .map((kind) => (
            <button
              key={kind}
              type="button"
              className={
                kind === 'stop' || kind === 'reject'
                  ? 'danger compact'
                  : kind === 'send_back'
                    ? 'secondary compact'
                    : 'compact'
              }
              disabled={busy}
              onClick={() =>
                void decide(withNote(kind as Exclude<GateDecisionInput['kind'], 'pick'>))
              }
            >
              {LABEL[kind]}
            </button>
          ))}
        {gate.kind === 'budget' && (
          <button
            type="button"
            className="compact"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setError(null);
              try {
                const r = await window.crew.topUpWorkflowRun(run.id);
                if (!r.ok) setError(r.error);
              } catch (e) {
                setError(errorMessage(e));
              } finally {
                setBusy(false);
              }
            }}
          >
            Allow up to {Math.max(1, run.worstCaseTurns - run.turnsUsed)} more
          </button>
        )}
      </div>
      {error && <ErrorNote error={error} />}
    </div>
  );
}
