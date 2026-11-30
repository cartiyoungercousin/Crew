import { useState } from 'react';
import {
  FEEDBACK_EMAIL,
  FEEDBACK_REPO,
  type FeedbackPrepared,
  type FeedbackSaveResult,
} from '@shared/feedback';
import { errorMessage } from './format';
import { closeFeedback, useFeedbackView } from './feedbackState';
import { ErrorNote } from './ErrorNote';
import { Modal } from './Modal';
import { PathText } from './PathText';
import { Presence } from './Presence';
import './feedback.css';

const MAX_MESSAGE = 4000;

// Renders the form while the shared "open" flag is set (HUD More menu, Settings > About, an error
// note).
export function FeedbackHost() {
  const { open, prepared } = useFeedbackView();
  return (
    <Presence show={open} panel>
      {open && prepared && <FeedbackModal prepared={prepared} onClose={closeFeedback} />}
    </Presence>
  );
}

type Saved = Extract<FeedbackSaveResult, { ok: true }>;

export function FeedbackModal({
  prepared,
  onClose,
}: {
  prepared: FeedbackPrepared;
  onClose: () => void;
}) {
  const [message, setMessage] = useState('');
  const [withDetails, setWithDetails] = useState(true);
  const [withShot, setWithShot] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<Saved | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const result = await window.crew.feedback.save({
        message,
        includeDiagnostics: withDetails,
        diagnostics: prepared.diagnostics,
        includeScreenshot: withShot && prepared.screenshotPreview !== null,
      });
      if (result.ok) setSaved(result);
      else if (!result.canceled) setError(result.error);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const open = async (kind: 'email' | 'issue') => {
    setError(null);
    try {
      const result = await window.crew.feedback.open(kind);
      if (!result.ok) setError(result.error);
      else
        setNote(
          kind === 'email'
            ? 'Opened a draft. Attach the file before you send it.'
            : 'Opened in your browser. Drag the file onto the page.',
        );
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const reveal = async () => {
    try {
      const result = await window.crew.feedback.reveal();
      if (!result.ok) setError(result.error);
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  if (saved) {
    return (
      <Modal
        title="Saved. Thank you."
        subtitle="Nothing has been sent. Share the file the way you like."
        onClose={onClose}
        className="feedback-modal"
        footer={
          <button type="button" onClick={onClose} data-testid="feedback-done">
            Done
          </button>
        }
      >
        <div className="feedback-saved" data-testid="feedback-saved">
          <PathText path={saved.file} mode="full" copy copyLabel="Copy the file path" />
          <ul className="feedback-includes">
            {saved.includes.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          <div className="feedback-actions">
            <button
              type="button"
              className="secondary"
              onClick={() => void reveal()}
              data-testid="feedback-reveal"
            >
              Show the file
            </button>
            {FEEDBACK_EMAIL !== '' && (
              <button
                type="button"
                className="secondary"
                onClick={() => void open('email')}
                data-testid="feedback-email"
              >
                Write an email
              </button>
            )}
            {/^[\w.-]+\/[\w.-]+$/.test(FEEDBACK_REPO) && (
              <button
                type="button"
                className="secondary"
                onClick={() => void open('issue')}
                data-testid="feedback-issue"
              >
                Open a GitHub issue
              </button>
            )}
          </div>
          {note && <p className="faint small">{note}</p>}
          {error && <ErrorNote error={error} />}
        </div>
      </Modal>
    );
  }

  return (
    <Modal
      title="Send feedback"
      subtitle={`${prepared.versionLine}. You choose what is saved and where.`}
      onClose={onClose}
      busy={busy}
      className="feedback-modal"
      onSubmit={(e) => {
        e.preventDefault();
        if (!busy) void save();
      }}
      footer={
        <>
          <button type="button" className="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="submit" disabled={busy} data-testid="feedback-save">
            {busy ? 'Saving…' : 'Save feedback…'}
          </button>
        </>
      }
    >
      <label className="field">
        <span className="field-label">What happened?</span>
        <textarea
          rows={5}
          value={message}
          maxLength={MAX_MESSAGE}
          autoFocus
          placeholder="What were you doing, and what did you expect?"
          onChange={(e) => setMessage(e.target.value)}
          data-testid="feedback-message"
        />
      </label>

      <label className="switch-row">
        <span>
          <strong>Screenshot of the office window</strong>
          <span className="faint small">
            {prepared.screenshotPreview
              ? 'Taken just before this window opened.'
              : 'Could not take one this time.'}
          </span>
        </span>
        <input
          type="checkbox"
          className="switch"
          role="switch"
          checked={withShot}
          disabled={prepared.screenshotPreview === null}
          onChange={(e) => setWithShot(e.target.checked)}
          data-testid="feedback-shot-toggle"
        />
      </label>
      {withShot && prepared.screenshotPreview && (
        <img
          className="feedback-shot"
          src={prepared.screenshotPreview}
          alt="Preview of the screenshot that will be saved"
        />
      )}

      <label className="switch-row">
        <span>
          <strong>Include details</strong>
          <span className="faint small">
            Version, system and the newest {prepared.logLines} log lines.
          </span>
        </span>
        <input
          type="checkbox"
          className="switch"
          role="switch"
          checked={withDetails}
          onChange={(e) => setWithDetails(e.target.checked)}
          data-testid="feedback-details-toggle"
        />
      </label>
      {withDetails && (
        <div className="feedback-details">
          <p className="faint small">
            Exactly what is saved. Folder names and secrets are already removed; your own words are
            kept as you typed them.
          </p>
          <pre
            className="feedback-pre selectable"
            tabIndex={0}
            aria-label="Details that will be saved"
            data-testid="feedback-diagnostics"
          >
            {prepared.diagnostics}
          </pre>
        </div>
      )}

      {error && <ErrorNote error={error} />}
    </Modal>
  );
}
