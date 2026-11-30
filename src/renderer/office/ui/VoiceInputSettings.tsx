import { useEffect, useState } from 'react';
import { MAX_PREVIEW_SECONDS, MIN_PREVIEW_SECONDS } from '@shared/settings';
import {
  VOICE_ASSETS,
  WHISPER_RELEASE_TAG,
  formatBytes,
  type VoiceSetupStatus,
} from '@shared/voice';
import { tip } from '../../shared/theme/TooltipHost';
import { useSetting } from '../../shared/useSettings';
import { ErrorNote } from './ErrorNote';
import { errorMessage } from './format';
import { Select } from './Select';

function useVoiceStatus(): VoiceSetupStatus | null {
  const [status, setStatus] = useState<VoiceSetupStatus | null>(null);
  useEffect(() => {
    let cancelled = false;
    const off = window.crew.onVoiceStatusChanged((next) => {
      if (!cancelled) setStatus(next);
    });
    window.crew
      .getVoiceStatus()
      .then((first) => {
        if (!cancelled) setStatus((current) => current ?? first);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      off();
    };
  }, []);
  return status;
}

export function VoiceInputSettings() {
  const [seconds, setSeconds] = useSetting('voice.previewSeconds');
  const status = useVoiceStatus();
  const [error, setError] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState(false);

  const run = async (action: () => Promise<{ ok: boolean; error?: string }>) => {
    setError(null);
    try {
      const result = await action();
      if (!result.ok) setError(result.error ?? 'That did not work.');
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const busy = status?.state === 'downloading' || status?.state === 'extracting';
  const unsupported = status?.state === 'unsupported';

  return (
    <section className="setting-block" data-testid="voice-input-section">
      <h3 className="setting-title">Voice input</h3>

      <div
        className="setting-row"
        {...tip('You see the text for a moment before it is sent, and can cancel or edit it.', {
          side: 'left',
        })}
      >
        <label className="setting-label" htmlFor="preview-seconds">
          Preview
        </label>
        <Select
          id="preview-seconds"
          value={seconds}
          onChange={(e) => setSeconds(Number(e.target.value))}
          aria-label="Preview seconds"
        >
          {Array.from(
            { length: MAX_PREVIEW_SECONDS - MIN_PREVIEW_SECONDS + 1 },
            (_, i) => i + MIN_PREVIEW_SECONDS,
          ).map((n) => (
            <option key={n} value={n}>
              {n} second{n === 1 ? '' : 's'}
            </option>
          ))}
        </Select>
      </div>

      <div className="setting-row">
        <span
          className="setting-label"
          {...tip('Speech is turned into text on this computer with whisper.cpp.', {
            side: 'left',
          })}
        >
          Speech files
        </span>
        <div className="workspace-line">
          <span
            className="voice-status"
            data-testid="voice-status"
            data-state={status?.state ?? 'loading'}
          >
            {status ? status.message : 'Checking…'}
          </span>
          {status?.state === 'ready' ? (
            !confirmRemove ? (
              <button
                type="button"
                className="secondary compact"
                onClick={() => setConfirmRemove(true)}
              >
                Remove
              </button>
            ) : (
              <>
                <button
                  type="button"
                  className="danger compact"
                  onClick={() => {
                    setConfirmRemove(false);
                    void run(() => window.crew.removeVoiceFiles());
                  }}
                >
                  Delete the files
                </button>
                <button
                  type="button"
                  className="secondary compact"
                  onClick={() => setConfirmRemove(false)}
                >
                  Keep
                </button>
              </>
            )
          ) : busy ? (
            status?.state === 'downloading' && (
              <button
                type="button"
                className="secondary compact"
                onClick={() => void run(() => window.crew.cancelVoiceDownload())}
              >
                Cancel
              </button>
            )
          ) : (
            <button
              type="button"
              className="secondary compact"
              disabled={unsupported || status === null}
              onClick={() => void run(() => window.crew.downloadVoiceFiles())}
            >
              {status?.state === 'error' ? 'Try again' : 'Download'}
            </button>
          )}
        </div>
      </div>

      <details className="voice-files" data-testid="voice-files">
        <summary>What Download fetches</summary>
        <p className="muted small">
          Nothing downloads until you click Download. Each file is checked against a fixed checksum
          and deleted if it does not match. They are saved in Crew’s data folder under{' '}
          <code>whisper</code>.
        </p>
        <ul className="voice-asset-list">
          {VOICE_ASSETS.map((asset) => {
            const part = status?.progress?.find((p) => p.assetId === asset.id);
            return (
              <li key={asset.id}>
                <div>
                  {asset.label} <span className="muted">({formatBytes(asset.bytes)})</span>
                </div>
                <code className="path-wrap" data-testid={`voice-url-${asset.id}`}>
                  {asset.url}
                </code>
                {asset.sha1 && <div className="muted small">SHA-1 {asset.sha1}</div>}
                {asset.sha256 && (
                  <div className="muted small">SHA-256 {asset.sha256.slice(0, 16)}…</div>
                )}
                {part && status?.state === 'downloading' && (
                  <progress
                    value={part.received}
                    max={part.total}
                    aria-label={`${asset.id} progress`}
                  />
                )}
              </li>
            );
          })}
        </ul>
        <p className="muted small">Release {WHISPER_RELEASE_TAG} of ggml-org/whisper.cpp.</p>
      </details>
      {error && <ErrorNote error={error} />}
    </section>
  );
}
