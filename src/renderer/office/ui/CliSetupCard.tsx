import { useState } from 'react';
import type { AdapterKind } from '@shared/agent';
import {
  ENGINE_INFO,
  isOtherEngine,
  type EngineStatus,
  type EngineStatusMap,
  type OtherEngineKind,
} from '@shared/engines';
import type { CliStatus } from '@shared/state';
import { ErrorNote } from './ErrorNote';
import { errorMessage } from './format';
import { PathText } from './PathText';

interface Props {
  status: CliStatus | null;
}

/** True when Claude Code is installed and logged in, so the message box can be used */
export function cliReady(status: CliStatus | null): boolean {
  return status !== null && status.installed && status.loggedIn;
}

export const SETUP_RECHECKED_EVENT = 'crew:setup-rechecked';

// "Check again": look at the Claude Code install once more. A status check; it never sends a
// prompt.
export function useCliRecheck(): { checking: boolean; error: string | null; recheck: () => void } {
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const recheck = () => {
    setChecking(true);
    setError(null);
    window.crew
      .recheckCli()
      .catch((e: unknown) => setError(errorMessage(e)))
      .finally(() => {
        setChecking(false);
        window.dispatchEvent(new Event(SETUP_RECHECKED_EVENT));
      });
  };
  return { checking, error, recheck };
}

export function SetupCardFor({
  adapter,
  state,
}: {
  adapter: AdapterKind;
  state: { cliStatus: CliStatus | null; engines?: EngineStatusMap } | null;
}) {
  if (isOtherEngine(adapter)) {
    return <EngineSetupCard engine={adapter} status={state?.engines?.[adapter] ?? null} />;
  }
  return <CliSetupCard status={state?.cliStatus ?? null} />;
}

/** replaces the message box when Codex or Gemini is missing or known to be signed out */
export function EngineSetupCard({
  engine,
  status,
}: {
  engine: OtherEngineKind;
  status: EngineStatus | null;
}) {
  const { checking, error, recheck } = useCliRecheck();
  const info = ENGINE_INFO[engine];
  const pending = status === null;
  const missing = status !== null && !status.installed;
  return (
    <footer
      className="setup-card"
      role="status"
      data-setup={pending ? 'checking' : missing ? 'missing' : 'login'}
      data-engine={engine}
    >
      <strong>
        {pending
          ? `Looking for ${info.label}…`
          : missing
            ? `${info.label} isn’t installed`
            : `${info.label} needs a sign-in`}
      </strong>
      {pending ? (
        <p className="muted small">This doesn’t ask the AI anything.</p>
      ) : (
        <p>{missing ? info.installHint : info.signInHint} Crew never sees your login.</p>
      )}
      {status?.path && (
        <p className="muted small setup-found">
          Found at <PathText path={status.path} mode="middle" max={38} />
          {status.version && <> ({status.version})</>}
        </p>
      )}
      {status?.error && <ErrorNote error={status.error} />}
      {error && <ErrorNote error={error} />}
      <div className="setup-actions">
        <button type="button" onClick={recheck} disabled={checking}>
          {checking ? 'Checking…' : 'Check again'}
        </button>
      </div>
    </footer>
  );
}

export function CliSetupCard({ status }: Props) {
  const { checking, error, recheck } = useCliRecheck();

  const pending = status === null;
  const missing = status !== null && !status.installed;

  return (
    <footer
      className="setup-card"
      role="status"
      data-setup={pending ? 'checking' : missing ? 'missing' : 'login'}
    >
      <strong>
        {pending
          ? 'Looking for Claude Code…'
          : missing
            ? 'Claude Code isn’t installed'
            : 'Claude Code needs a sign-in'}
      </strong>
      {pending ? (
        <>
          <div className="skeleton setup-skeleton" />
          <p className="muted small">This doesn’t ask the AI anything.</p>
        </>
      ) : missing ? (
        <p>
          Install it, then check that <code>claude --version</code> works in a new terminal.
        </p>
      ) : (
        <p>
          Run <code>claude</code> in a terminal and sign in. Crew never sees your login.
        </p>
      )}

      {status?.path && (
        <p className="muted small setup-found">
          Found at <PathText path={status.path} mode="middle" max={38} />
          {status.version && <> ({status.version})</>}
        </p>
      )}
      {status?.error && <ErrorNote error={status.error} />}
      {error && <ErrorNote error={error} />}

      <div className="setup-actions">
        <button type="button" onClick={recheck} disabled={checking}>
          {checking ? 'Checking…' : 'Check again'}
        </button>
      </div>
    </footer>
  );
}
