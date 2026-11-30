import type { VoiceUi } from '../voice/useVoiceInput';

interface Props {
  ui: VoiceUi;
  onSendNow: () => void;
  onCancel: () => void;
  onEdit: () => void;
  onDismissError: () => void;
}

// What push-to-talk is doing: recording, transcribing, the transcript preview with its countdown,
// or an error.
export function VoiceBar({ ui, onSendNow, onCancel, onEdit, onDismissError }: Props) {
  if (ui.phase === 'idle') return null;

  if (ui.phase === 'recording') {
    return (
      <div className="voice-bar" data-phase="recording" role="status">
        <span className="rec-dot" /> Listening… {ui.seconds}s{' '}
        <span className="muted">(release to finish)</span>
      </div>
    );
  }
  if (ui.phase === 'transcribing') {
    return (
      <div className="voice-bar" data-phase="transcribing" role="status">
        Transcribing on this computer…
      </div>
    );
  }
  if (ui.phase === 'error') {
    return (
      <div className="voice-bar voice-error" data-phase="error" role="alert">
        <span>{ui.message}</span>
        <button type="button" className="secondary compact" onClick={onDismissError}>
          OK
        </button>
      </div>
    );
  }

  const { preview, remaining } = ui;
  return (
    <div
      className="voice-bar voice-preview"
      data-phase="preview"
      role="group"
      aria-label="Voice message preview"
    >
      <div className="voice-preview-text" data-testid="voice-preview-text">
        {preview.text}
      </div>
      <div className="voice-preview-row">
        <span className="voice-countdown" data-testid="voice-countdown">
          {remaining === null ? 'Countdown stopped' : `Sending in ${remaining}s`}
        </span>
        <button type="button" className="secondary compact" onClick={onCancel}>
          Cancel
        </button>
        <button type="button" className="secondary compact" onClick={onEdit}>
          Edit
        </button>
        <button type="button" className="compact" onClick={onSendNow}>
          Send now
        </button>
      </div>
    </div>
  );
}
