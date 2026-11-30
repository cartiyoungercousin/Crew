import { useEffect, useState } from 'react';
import { HOOKS_PROMISE } from '@shared/external';
import type { ExternalHooksPreview } from '@shared/external';
import { errorMessage } from '../format';
import { Modal } from '../Modal';

export function HooksPreviewDialog({ onClose }: { onClose: () => void }) {
  const [preview, setPreview] = useState<ExternalHooksPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    window.crew
      .externalHooksPreview()
      .then((result) => {
        if (cancelled) return;
        if ('error' in result) setError(result.error);
        else setPreview(result);
      })
      .catch((e) => {
        if (!cancelled) setError(errorMessage(e));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const install = async () => {
    if (!preview) return;
    setBusy(true);
    setError(null);
    try {
      const result = await window.crew.externalHooksInstall(preview.fingerprint);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setPreview(null);
      setMessage(
        result.changed
          ? 'Installed. Sessions you start from now on can be answered from Crew; sessions already running keep their own prompts until you restart them.'
          : 'Already installed. Nothing was changed.',
      );
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Let Crew answer prompts from your terminal sessions"
      subtitle="Adds Crew’s hooks to Claude Code’s settings file. You see the exact change first."
      onClose={onClose}
      busy={busy}
      wide
      className="attach-hooks"
      footer={
        <>
          <button type="button" className="secondary" onClick={onClose} disabled={busy}>
            {message ? 'Close' : 'Cancel'}
          </button>
          {preview && (
            <button
              type="button"
              disabled={busy || preview.diff === ''}
              onClick={() => void install()}
              data-testid="attach-hooks-install"
            >
              Install
            </button>
          )}
        </>
      }
    >
      {!preview && !error && !message && <p className="muted">Reading the settings file…</p>}
      {preview && (
        <div className="hooks-preview" data-testid="attach-hooks-preview">
          <strong>{preview.summary}</strong>
          <p className="setting-help" data-testid="attach-hooks-promise">
            {HOOKS_PROMISE}
          </p>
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
              <div
                key={i}
                className="diff-line"
                data-kind={line.startsWith('+') ? 'add' : line.startsWith('-') ? 'del' : 'ctx'}
              >
                {line === '' ? ' ' : line}
              </div>
            ))}
          </div>
          <p className="setting-help">
            Hooks are read when a session starts, so sessions that are already running keep working
            as they are (Crew shows them from their transcripts). Restart one to answer its prompts
            from Crew. You can remove the hooks again in Settings.
          </p>
        </div>
      )}
      {message && (
        <p className="setting-help" data-testid="attach-hooks-message">
          {message}
        </p>
      )}
      {error && (
        <p className="error-text" role="alert" data-testid="attach-hooks-error">
          {error}
        </p>
      )}
    </Modal>
  );
}
