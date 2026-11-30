import { useCallback, useEffect, useState } from 'react';
import {
  HOOKS_PROMISE,
  type ExternalHooksPreview,
  type ExternalHooksStatus,
} from '@shared/external';
import { MAX_PERMISSION_TIMEOUT_SECONDS, MIN_PERMISSION_TIMEOUT_SECONDS } from '@shared/external';
import { useSetting } from '../../shared/useSettings';
import { errorMessage } from './format';
import { Select } from './Select';
import { isProMode, rt } from '../../shared/uiModeBoot';

const STATE_TEXT: Record<ExternalHooksStatus['state'], string> = {
  not_installed: 'Not installed',
  installed: 'Installed',
  outdated: 'Installed, but outdated',
  invalid: 'Cannot read the settings file',
};

// One line of the diff, colored by its first character.
function DiffLine({ line }: { line: string }) {
  const kind = line.startsWith('+') ? 'add' : line.startsWith('-') ? 'del' : 'ctx';
  return (
    <div className="diff-line" data-kind={kind}>
      {line === '' ? ' ' : line}
    </div>
  );
}

export function TerminalSessionsSettings() {
  const [status, setStatus] = useState<ExternalHooksStatus | null>(null);
  const [preview, setPreview] = useState<ExternalHooksPreview | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [working, setWorking] = useState(false);
  const [timeout, setTimeoutSeconds] = useSetting('external.permissionTimeoutSeconds');
  const [discover, setDiscover] = useSetting('external.discoverTranscripts');
  const [autoConnect, setAutoConnect] = useSetting('rooms.autoConnect');

  const refresh = useCallback(async () => {
    try {
      setStatus(await window.crew.externalHooksStatus());
    } catch (e) {
      setError(errorMessage(e));
    }
  }, []);
  useEffect(() => {
    let cancelled = false;
    window.crew
      .externalHooksStatus()
      .then((first) => {
        if (!cancelled) setStatus(first);
      })
      .catch((e) => {
        if (!cancelled) setError(errorMessage(e));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const run = async (action: () => Promise<void>) => {
    setWorking(true);
    setError(null);
    setMessage(null);
    try {
      await action();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setWorking(false);
    }
  };

  const showPreview = () =>
    run(async () => {
      const result = await window.crew.externalHooksPreview();
      if ('error' in result) {
        setPreview(null);
        setError(result.error);
        return;
      }
      setPreview(result);
      setStatus(result.status);
    });

  const install = () =>
    run(async () => {
      if (!preview) return;
      const result = await window.crew.externalHooksInstall(preview.fingerprint);
      setPreview(null);
      if (!result.ok) {
        setError(result.error);
        await refresh();
        return;
      }
      setStatus(result.status);
      setMessage(
        result.changed
          ? `Installed.${result.backupPath ? ` Backup saved as ${result.backupPath}.` : ''} Start a new Claude Code session in a terminal to see it here.`
          : 'Already installed. Nothing was changed.',
      );
    });

  const uninstall = () =>
    run(async () => {
      setPreview(null);
      const result = await window.crew.externalHooksUninstall();
      if (!result.ok) {
        setError(result.error);
        await refresh();
        return;
      }
      setStatus(result.status);
      setMessage(
        result.changed
          ? `Removed Crew's entries.${result.backupPath ? ` Backup saved as ${result.backupPath}.` : ''}`
          : 'Nothing of Crew was in the file.',
      );
    });

  const state = status?.state ?? null;
  const installedLike = state === 'installed' || state === 'outdated';

  return (
    <section className="setting-block" data-testid="terminal-sessions-section">
      <h3 className="setting-title">Terminal sessions</h3>
      <p className="setting-help">
        Show Claude Code sessions you start in a terminal as read-only{' '}
        {isProMode() ? 'rows' : 'characters'}, with a card for their permission requests (only your
        click answers). Crew never sends them anything. Installing adds Crew&apos;s hooks to Claude
        Code&apos;s settings file; nothing changes until you confirm, and you can remove them here.
      </p>

      <div className="setting-row">
        <span>Status</span>
        <strong data-testid="hooks-state" data-state={state ?? 'loading'}>
          {state ? STATE_TEXT[state] : 'Checking…'}
        </strong>
      </div>
      {status && (
        <div className="setting-help" data-testid="hooks-path">
          Settings file: <code className="path-wrap">{status.settingsPath}</code>
          {!status.fileExists && ' (does not exist yet; it would be created)'}
        </div>
      )}
      {status?.detail && (
        <div className={state === 'invalid' ? 'error-text' : 'muted small'}>{status.detail}</div>
      )}
      {installedLike && status && (
        <div className="setting-help">
          Events: {status.installedEvents.join(', ')}. Command: <code>{status.command}</code>
        </div>
      )}

      <div className="setting-actions">
        {state !== 'invalid' && (
          <button
            type="button"
            className="compact"
            disabled={working || preview !== null || state === 'installed' || status === null}
            onClick={() => void showPreview()}
            data-testid="hooks-preview"
          >
            {state === 'outdated' ? 'Preview repair' : 'Preview what will change'}
          </button>
        )}
        {installedLike && (
          <button
            type="button"
            className="secondary compact"
            disabled={working}
            onClick={() => void uninstall()}
            data-testid="hooks-uninstall"
          >
            Uninstall
          </button>
        )}
        <button
          type="button"
          className="secondary compact"
          disabled={working}
          onClick={() => void refresh()}
        >
          Re-check
        </button>
      </div>

      {preview && (
        <div className="hooks-preview" data-testid="hooks-preview-box">
          <strong>{preview.summary}</strong>
          <p className="setting-help">{HOOKS_PROMISE}</p>
          <div className="setting-help">
            File: <code className="path-wrap">{preview.status.settingsPath}</code>
          </div>
          <div className="setting-help">
            {preview.backupPath
              ? `Before writing, the current file is copied to ${preview.backupPath}.`
              : 'The file does not exist yet, so there is nothing to back up.'}
          </div>
          <div className="diff-box" role="region" aria-label="Changes to the settings file">
            {preview.diff.split('\n').map((line, i) => (
              <DiffLine key={i} line={line} />
            ))}
          </div>
          <div className="setting-actions">
            <button
              type="button"
              className="compact"
              disabled={working || preview.diff === ''}
              onClick={() => void install()}
              data-testid="hooks-install"
            >
              {state === 'outdated' ? 'Repair' : 'Install'}
            </button>
            <button
              type="button"
              className="secondary compact"
              disabled={working}
              onClick={() => setPreview(null)}
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {message && (
        <div className="setting-help" data-testid="hooks-message">
          {message}
        </div>
      )}
      {error && (
        <div className="error-text" data-testid="hooks-error">
          {error}
        </div>
      )}

      <label className="setting-line">
        <span className="setting-label">Sessions that are already running</span>
        <Select
          aria-label="Show sessions that are already running"
          value={discover}
          onChange={(e) => setDiscover(e.target.value as typeof discover)}
        >
          <option value="ask">Ask me when Crew finds some</option>
          <option value="on">Show them (read from their transcripts)</option>
          <option value="off">Do not look</option>
        </Select>
      </label>
      <label className="switch-row" data-testid="auto-connect-row">
        <span>
          <strong>{rt('Add a room automatically for new project folders')}</strong>
        </span>
        <input
          type="checkbox"
          className="switch"
          role="switch"
          aria-label={rt('Add a room automatically for new project folders')}
          checked={autoConnect}
          onChange={(e) => setAutoConnect(e.target.checked)}
        />
      </label>
      <p className="setting-help">
        {rt(
          'When a new chat starts in a folder that has no room, Crew adds one for it. Never for your home folder, temp or app-data folders, or a folder whose room you removed. Needs the setting above on "Show them".',
        )}
      </p>
      <p className="setting-help">
        Hooks are read when a session starts, so a session that was already running is found by
        reading its transcript file instead (read-only; nothing is sent to it). It cannot show
        permission cards until you restart it with the hooks installed.
      </p>

      <label className="setting-line">
        <span className="setting-label">Wait for my answer on a permission card</span>
        <span className="setting-inline">
          <input
            type="number"
            min={MIN_PERMISSION_TIMEOUT_SECONDS}
            max={MAX_PERMISSION_TIMEOUT_SECONDS}
            step={5}
            value={timeout}
            aria-label="Permission card timeout in seconds"
            style={{ width: 72 }}
            onChange={(e) => {
              const n = Math.round(Number(e.target.value));
              if (
                Number.isFinite(n) &&
                n >= MIN_PERMISSION_TIMEOUT_SECONDS &&
                n <= MAX_PERMISSION_TIMEOUT_SECONDS
              ) {
                setTimeoutSeconds(n);
              }
            }}
          />
          <span className="setting-label">seconds</span>
        </span>
      </label>
      <p className="setting-help">
        If you do not answer in time, the card goes away and the session&apos;s own prompt appears
        in the terminal as usual. When Crew is not running, those sessions behave exactly as if it
        were not installed.
      </p>
    </section>
  );
}
