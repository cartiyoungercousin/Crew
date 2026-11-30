import { useState } from 'react';
import { X } from 'lucide-react';
import { broadcastConfirmation, planBroadcast } from '@shared/broadcast';
import { Icon } from '../../shared/theme/Icon';
import { usePanelSounds } from './audio/useUiSounds';
import { tip } from '../../shared/theme/TooltipHost';
import { useOwnAgents } from '../../shared/useAgents';
import {
  closeBroadcast,
  setBroadcastSelection,
  toggleBroadcastAgent,
  useBroadcastState,
} from './broadcastState';
import { ErrorNote } from './ErrorNote';
import { errorMessage } from './format';
import { BackLink } from './nav/BackLink';

export function BroadcastPanel() {
  const { open, selected } = useBroadcastState();
  const agents = useOwnAgents();
  const [text, setText] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState<string | null>(null);

  usePanelSounds(open);

  if (!open) return null;

  const chosen = agents.filter((a) => selected.includes(a.config.id));
  const plan = planBroadcast(
    chosen.map((a) => a.config.id),
    chosen.map((a) => ({ id: a.config.id, busy: a.busy })),
  );
  const name = (id: string) => agents.find((a) => a.config.id === id)?.config.name ?? id;
  const message = text.trim();
  // everyone picked got busy while the confirmation was up
  const reviewing = confirming && plan.ok;

  const close = () => {
    setConfirming(false);
    setError(null);
    setSummary(null);
    closeBroadcast();
  };

  const confirm = async () => {
    if (!plan.ok || !message) return;
    setSending(true);
    setError(null);
    try {
      const result = await window.crew.broadcastMessage([...plan.idle, ...plan.busy], message);
      if (!result.ok) {
        setError(result.error);
        setConfirming(false);
      } else {
        const parts = [
          `Started ${result.started.length} turn${result.started.length === 1 ? '' : 's'}.`,
        ];
        if (result.skippedBusy.length > 0) {
          parts.push(`Skipped (busy): ${result.skippedBusy.map(name).join(', ')}.`);
        }
        if (result.failed.length > 0) {
          parts.push(`Could not start: ${result.failed.map((f) => name(f.agentId)).join(', ')}.`);
        }
        setSummary(parts.join(' '));
        setText('');
        setConfirming(false);
      }
    } catch (e) {
      setError(errorMessage(e));
      setConfirming(false);
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="broadcast-panel" role="dialog" aria-label="Broadcast a message">
      <header className="broadcast-header">
        <BackLink panel />
        <strong>Broadcast</strong>
        <span className="muted small">Shift-click characters to pick them</span>
        <button
          type="button"
          className="ghost icon-button"
          onClick={close}
          aria-label="Close broadcast"
          {...tip('Close')}
        >
          <Icon icon={X} />
        </button>
      </header>

      <ul className="broadcast-agents">
        {agents.map((a) => (
          <li key={a.config.id}>
            <label>
              <input
                type="checkbox"
                checked={selected.includes(a.config.id)}
                disabled={reviewing}
                onChange={() => toggleBroadcastAgent(a.config.id)}
              />
              <span className="dot" style={{ background: a.config.color }} aria-hidden="true" />
              {a.config.name}
              <span className="muted small"> {a.config.role}</span>
              {a.busy && <span className="badge busy-badge">busy</span>}
            </label>
          </li>
        ))}
      </ul>
      <div className="broadcast-links">
        <button
          type="button"
          className="secondary compact"
          disabled={reviewing}
          onClick={() => setBroadcastSelection(agents.map((a) => a.config.id))}
        >
          Select all
        </button>
        <button
          type="button"
          className="secondary compact"
          disabled={reviewing}
          onClick={() => setBroadcastSelection([])}
        >
          Clear
        </button>
      </div>

      {!reviewing ? (
        <>
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="One message for every selected agent"
            rows={3}
            aria-label="Broadcast message"
          />
          <div className="broadcast-actions">
            <button
              type="button"
              disabled={selected.length === 0 || message === '' || !plan.ok}
              onClick={() => {
                setSummary(null);
                setError(null);
                setConfirming(true);
              }}
            >
              Review…
            </button>
          </div>
        </>
      ) : (
        plan.ok && (
          <div className="confirm-box" role="alertdialog" aria-label="Confirm broadcast">
            <strong data-testid="broadcast-confirmation">
              {broadcastConfirmation(plan.idle.length)}
            </strong>
            <p className="muted small">To: {plan.idle.map(name).join(', ')}</p>
            {plan.busy.length > 0 && (
              <p className="busy-note" data-testid="broadcast-busy">
                Busy, left out (nothing is queued): {plan.busy.map(name).join(', ')}
              </p>
            )}
            <blockquote className="broadcast-quote">{message}</blockquote>
            <div className="confirm-actions">
              <button type="button" disabled={sending} onClick={() => void confirm()}>
                Start {plan.idle.length} turn{plan.idle.length === 1 ? '' : 's'}
              </button>
              <button
                type="button"
                className="secondary compact"
                disabled={sending}
                onClick={() => setConfirming(false)}
              >
                Back
              </button>
            </div>
          </div>
        )
      )}
      {!plan.ok && selected.length > 0 && <p className="busy-note">{plan.error}</p>}
      {summary && (
        <p className="muted small" data-testid="broadcast-summary">
          {summary}
        </p>
      )}
      {error && <ErrorNote error={error} />}
    </div>
  );
}
