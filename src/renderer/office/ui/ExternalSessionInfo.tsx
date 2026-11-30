import { useEffect, useState } from 'react';
import type { AgentState } from '@shared/agent';
import { RESTART_TO_ANSWER_NOTE, SEEN_FROM_TRANSCRIPT_NOTE } from '@shared/external';
import { terminalWaitText } from '@shared/dashboard';
import { elapsedText, externalInfoLines } from '@shared/externalInfo';
import { engineLabel } from '@shared/engines';

export function ExternalSessionInfo({ agent }: { agent: AgentState }) {
  const info = externalInfoLines(agent);
  const running = info !== null && info.background.length > 0;
  const [now, setNow] = useState(() => Date.now());
  // The elapsed times tick (every 20 s) only while something is running.
  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => setNow(Date.now()), 20_000);
    return () => window.clearInterval(timer);
  }, [running]);
  if (!info) return null;
  return (
    <div className="external-info" data-testid="external-info">
      {info.transcriptOnly && (
        <div className="external-seen" data-testid="seen-from-transcript">
          <strong>{SEEN_FROM_TRANSCRIPT_NOTE}.</strong>
          <span className="muted small"> {RESTART_TO_ANSWER_NOTE}.</span>
        </div>
      )}
      {agent.terminalWait && (
        <div className="external-seen" role="status" data-testid="terminal-wait">
          <strong>{engineLabel(agent.config)} is waiting for you.</strong>
          <span className="small"> {terminalWaitText(agent.terminalWait)}</span>
          <span className="muted small"> Answer it where the session runs.</span>
        </div>
      )}
      {info.watchOnly && (
        <div className="external-seen" data-testid="engine-watch-only">
          <span className="muted small">{info.watchOnly}</span>
        </div>
      )}
      <div className="muted small">{info.nameLine}</div>
      {info.team.length > 0 && (
        <div className="external-team small" data-testid="external-team">
          <span className="muted">Team: </span>
          {info.team.join(', ')}
        </div>
      )}
      {info.background.length > 0 && (
        <div className="external-background-block" data-testid="external-background-block">
          <div className="muted small">Background tasks ({info.background.length})</div>
          <ul className="external-subagents small" data-testid="external-background">
            {info.background.map((t) => (
              <li key={t.id}>
                <strong>{t.description}</strong>
                <span className="muted">
                  {' '}
                  running{t.startedAt > 0 ? ` · ${elapsedText(t.startedAt, now)}` : ''}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
