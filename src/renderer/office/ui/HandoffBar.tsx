import { useState } from 'react';
import type { AgentState } from '@shared/agent';
import { HANDOFF_DESKTOP_ENABLED, SESSION_WAITING_FOR_CLAUDE } from '@shared/sessionHandoff';
import type { HandoffResult } from '@shared/sessionHandoff';
import { copyText } from '../../shared/copyText';
import { ErrorNote } from './ErrorNote';
import { errorMessage } from './format';
import './handoff.css';

export function HandoffBar({ agent }: { agent: AgentState }) {
  const id = agent.config.id;
  const [menu, setMenu] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [problem, setProblem] = useState<{ error: string; canCopy: boolean } | null>(null);

  if (agent.config.adapter !== 'claude-cli') return null;

  const run = async (act: () => Promise<HandoffResult>, copy = false) => {
    if (busy) return;
    setBusy(true);
    setNote(null);
    setProblem(null);
    try {
      const result = await act();
      if (result.ok) {
        if (copy && result.command) {
          const copied = await copyText(result.command);
          setNote(
            copied
              ? (result.note ?? 'Copied.')
              : `Could not copy it. Run this in a terminal: ${result.command}`,
          );
        } else if (result.note) setNote(result.note);
        setMenu(false);
      } else {
        setProblem({ error: result.error, canCopy: result.canCopy === true });
      }
    } catch (error) {
      setProblem({ error: errorMessage(error), canCopy: false });
    } finally {
      setBusy(false);
    }
  };

  const away = agent.away === true;
  const canOpen = !away && !agent.busy && agent.turnCount > 0;
  if (!away && !canOpen && note === null && problem === null) return null;

  return (
    <div className="handoff-bar" data-testid="handoff-bar">
      {away ? (
        <div className="handoff-row" role="note" data-testid="handoff-away">
          <span className="handoff-text">
            This session is with Claude. Crew shows what happens there and starts nothing.
          </span>
          <button
            type="button"
            className="secondary compact"
            disabled={busy}
            onClick={() => void run(() => window.crew.handoffTakeBack(id))}
          >
            Take back
          </button>
        </div>
      ) : canOpen ? (
        <div className="handoff-row">
          <button
            type="button"
            className="ghost compact"
            aria-expanded={menu}
            onClick={() => setMenu(!menu)}
          >
            Open in…
          </button>
          {menu && (
            <span className="handoff-menu" role="menu" aria-label="Open this session in">
              <button
                type="button"
                role="menuitem"
                className="secondary compact"
                disabled={busy}
                onClick={() => void run(() => window.crew.handoffTerminal(id), true)}
              >
                Terminal
              </button>
              {HANDOFF_DESKTOP_ENABLED && (
                <button
                  type="button"
                  role="menuitem"
                  className="secondary compact"
                  disabled={busy}
                  onClick={() => void run(() => window.crew.handoffClaudeApp(id))}
                >
                  Claude app
                </button>
              )}
            </span>
          )}
        </div>
      ) : null}
      {note && (
        <p className="handoff-note" role="status">
          {note}
        </p>
      )}
      {problem && (
        <div className="handoff-problem">
          <ErrorNote error={problem.error} agent={agent.config.name} />
          {problem.canCopy && (
            <MakeCopyButton agentId={id} onDone={(text) => (setProblem(null), setNote(text))} />
          )}
        </div>
      )}
    </div>
  );
}

export function HeldSendBanner({
  agentId,
  onCancel,
}: {
  agentId: string;
  onCancel: () => void | Promise<void>;
}) {
  return (
    <div className="handoff-bar" data-testid="held-send-banner">
      <div className="handoff-row" role="status">
        <span className="handoff-text">{SESSION_WAITING_FOR_CLAUDE}</span>
        <MakeCopyButton agentId={agentId} label="Make a copy instead" />
        <button
          type="button"
          className="ghost compact"
          onClick={() => void onCancel()}
          data-testid="held-send-cancel"
        >
          Cancel
        </button>
      </div>
    </div>
  );
}

export function MakeCopyButton({
  agentId,
  onDone,
  label = 'Make a copy',
}: {
  agentId: string;
  onDone?: (text: string) => void;
  label?: string;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const press = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await window.crew.handoffMakeCopy(agentId);
      if (result.ok) onDone?.(result.note ?? 'Done.');
      else setError(result.error);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <button
        type="button"
        className="secondary compact"
        disabled={busy}
        onClick={() => void press()}
        data-testid="make-copy"
      >
        {label}
      </button>
      {error && <ErrorNote error={error} />}
    </>
  );
}
