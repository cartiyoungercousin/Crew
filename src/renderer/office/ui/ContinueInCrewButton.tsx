import { useCallback, useEffect, useState, type ReactNode } from 'react';
import type { AgentState } from '@shared/agent';
import { CONTINUE_IN_CREW_HINT, sessionHome } from '@shared/external';
import { STILL_OPEN_MS, type ContinueStatus } from '@shared/sessionCatalog';
import { ErrorNote } from './ErrorNote';
import { errorMessage } from './format';
import { continueInCrew, sessionRefOf } from './sessions/continueInCrew';
import { rememberContinue, useContinueMemory } from './sessions/continueMemory';

export function ContinueInCrewButton({ agent }: { agent: AgentState }) {
  const ref = sessionRefOf(agent);
  const sessionId = ref?.sessionId ?? null;
  const memory = useContinueMemory(sessionId);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<ContinueStatus | null>(null);
  const [warning, setWarning] = useState<{ text: string; canFork: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const [asks, setAsks] = useState(0);
  const check = useCallback(() => setAsks((n) => n + 1), []);
  const engine = ref?.engine ?? null;
  const folder = ref?.folder ?? null;
  const activity = `${agent.busy ? 1 : 0}:${agent.messages.length}`;
  useEffect(() => {
    if (memory !== null || sessionId === null || engine === null || folder === null) return;
    let cancelled = false;
    window.crew
      .continueStatus({ engine, sessionId, folder })
      .then((next) => {
        if (cancelled) return;
        setStatus(next);
        setNow(Date.now());
      })
      .catch(() => {
        if (!cancelled) setStatus(null);
      });
    return () => {
      cancelled = true;
    };
  }, [sessionId, engine, folder, memory, asks, activity]);

  // When the session has been quiet long enough to count as closed, ask once more (one timer, never
  // repeating)
  const quietIn = status?.found && status.open ? status.quietInMs : undefined;
  useEffect(() => {
    if (quietIn === undefined || memory !== null) return;
    const timer = window.setTimeout(check, quietIn + 1500);
    return () => window.clearTimeout(timer);
  }, [quietIn, check, memory]);

  if (ref === null || memory !== null) return null;
  const home = sessionHome(agent.config.external?.entrypoint);

  const run = async (fork: boolean) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await continueInCrew(agent, fork);
      if (result.ok) {
        setWarning(null);
        rememberContinue(ref.sessionId, 'continued');
        void window.crew.focusAgentInOffice(result.agentId);
      } else if (result.activeElsewhere) {
        setWarning({ text: result.error, canFork: result.canFork === true });
        check();
      } else {
        setWarning(null);
        setError(result.error);
      }
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const dismiss = (
    <button
      type="button"
      className="secondary compact"
      disabled={busy}
      data-testid="continue-in-crew-dismiss"
      onClick={() => rememberContinue(ref.sessionId, 'dismissed')}
    >
      Not now
    </button>
  );
  const forkButton = (primary: boolean) => (
    <button
      type="button"
      className={primary ? 'compact' : 'secondary compact'}
      disabled={busy}
      onClick={() => void run(true)}
      data-testid="continue-in-crew-fork"
    >
      Start a copy in Crew
    </button>
  );
  const checkAgain = (
    <button
      type="button"
      className="ghost compact"
      disabled={busy}
      data-testid="continue-in-crew-recheck"
      onClick={() => {
        setWarning(null);
        check();
      }}
    >
      Check again
    </button>
  );

  let what: string;
  let actions: ReactNode;
  if (status?.found && status.continuedBy) {
    what = `${status.continuedBy} already carries this conversation on in Crew.`;
    actions = (
      <button
        type="button"
        className="primary"
        disabled={busy}
        data-testid="continue-in-crew"
        onClick={() => void run(false)}
      >
        Open {status.continuedBy}
      </button>
    );
  } else if (status?.found && status.open) {
    const ago = status.lastActiveMs ? Math.floor((now - status.lastActiveMs) / 60000) : 0;
    // a session that reports through Crew's hooks is running right now; otherwise say how long ago
    // it last wrote
    const active =
      status.quietInMs === undefined
        ? 'running now'
        : ago < 1
          ? 'active just now'
          : `active ${ago} min ago`;
    const minutes =
      status.quietInMs !== undefined ? Math.max(1, Math.ceil(status.quietInMs / 60000)) : null;
    const later =
      minutes !== null
        ? `Close it there, and in about ${minutes} min (once it has been quiet for ${STILL_OPEN_MS / 60000} minutes) Crew can carry the same conversation on.`
        : `Close it there, then Crew can carry the same conversation on.`;
    what = `It is still open in ${home.place} (${active}). Crew never writes into a conversation another app is running. ${later}${
      status.canFork
        ? ' Or start a copy now: the same history in a new Crew session; the original is not touched.'
        : ''
    }`;
    actions = (
      <>
        {status.canFork && forkButton(true)}
        {checkAgain}
        {dismiss}
      </>
    );
  } else if (status?.found) {
    what = `It is closed in ${home.place}, so Crew can carry the same conversation on here: the same session and history, with your next message. Leave it closed there while it runs in Crew.`;
    actions = (
      <>
        <button
          type="button"
          className="primary"
          disabled={busy}
          data-testid="continue-in-crew"
          onClick={() => void run(false)}
        >
          Continue here
        </button>
        {dismiss}
      </>
    );
  } else {
    what = CONTINUE_IN_CREW_HINT;
    actions = (
      <>
        <button
          type="button"
          className="primary"
          disabled={busy}
          data-testid="continue-in-crew"
          onClick={() => void run(false)}
        >
          Continue in Crew
        </button>
        {dismiss}
      </>
    );
  }

  return (
    <div className="continue-in-crew" data-testid="continue-in-crew-block">
      <div className="continue-box" aria-hidden="true">
        To type here, move this conversation into Crew.
      </div>
      {warning ? (
        <div role="alert" data-testid="continue-in-crew-warning">
          <p className="muted small">{warning.text}</p>
          <div className="row">
            {warning.canFork && forkButton(true)}
            {checkAgain}
          </div>
        </div>
      ) : (
        <>
          <p className="muted small" data-testid="continue-in-crew-what">
            {what}
          </p>
          <div className="row">{actions}</div>
        </>
      )}
      {error && <ErrorNote error={error} />}
    </div>
  );
}
