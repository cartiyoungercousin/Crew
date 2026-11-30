import { CircleAlert } from 'lucide-react';
import { friendlyError, type FixKind } from '../../shared/copy';
import { Icon } from '../../shared/theme/Icon';
import { tip } from '../../shared/theme/TooltipHost';
import { openFeedback } from './feedbackState';
import { useErrorNudge } from './feedback/useErrorNudge';
import './feedback.css';

interface Props {
  error: string;
  agent?: string;
  // Called when the fix button is pressed; re-checking Claude Code is handled here.
  onFix?: (kind: FixKind) => void;
  className?: string;
}

export function ErrorNote({ error, agent, onFix, className }: Props) {
  useErrorNudge(error); // a soft low note when it answers the user's click or key
  const friendly = friendlyError(error, agent ? { agent } : {});
  const fix = friendly.fix;
  // only the generic "Something went wrong" offers it: a specific message already says what to do
  const feedback = friendly.unexpected === true;
  const press = () => {
    if (!fix) return;
    if (fix.kind === 'recheck-cli') void window.crew.recheckCli().catch(() => undefined);
    onFix?.(fix.kind);
  };
  return (
    <div className={`error-note${className ? ` ${className}` : ''}`} role="alert">
      <Icon icon={CircleAlert} size="md" />
      <span className="error-note-text">{friendly.message}</span>
      {fix && (
        <button type="button" className="secondary compact" onClick={press}>
          {fix.label}
        </button>
      )}
      {feedback && (
        <button
          type="button"
          className="ghost compact feedback-link"
          data-testid="error-send-feedback"
          onClick={() => void openFeedback()}
          {...tip('Tell us what happened. You save a file; nothing is sent.', { side: 'top' })}
        >
          Send feedback
        </button>
      )}
    </div>
  );
}
