import { PhoneCall } from 'lucide-react';
import { SNOOZE_MS, type Call } from '@shared/calls';
import { Icon } from '../../../shared/theme/Icon';
import { tip } from '../../../shared/theme/TooltipHost';

interface Props {
  call: Call;
  /** How many more calls wait behind this one */
  waiting: number;
  compact?: boolean;
}

const SNOOZE_MINUTES = SNOOZE_MS / 60_000;

export function IncomingCallCard({ call, waiting, compact = false }: Props) {
  return (
    <section
      className="call-card"
      data-testid="incoming-call"
      data-severity={call.severity}
      data-category={call.category}
      data-compact={compact ? 'true' : undefined}
      data-hit
      role="alertdialog"
      aria-label={`Incoming call from ${call.agentName}`}
    >
      <header className="call-card-head">
        <span className="call-card-glyph" aria-hidden="true">
          <Icon icon={PhoneCall} />
        </span>
        <span className="call-card-title">Incoming call</span>
        {waiting > 0 && (
          <span className="call-card-more" {...tip(`${waiting} more waiting`, { side: 'bottom' })}>
            +{waiting}
          </span>
        )}
      </header>
      <p className="call-card-text" data-testid="incoming-call-text">
        {call.text}
      </p>
      {call.quote && <p className="call-card-quote">{`“${call.quote}”`}</p>}
      <div className="call-card-actions">
        <button
          type="button"
          className="compact"
          data-testid="call-answer"
          onClick={() => void window.crew.answerCall(call.id)}
        >
          Answer
        </button>
        <button
          type="button"
          className="secondary compact"
          data-testid="call-snooze"
          onClick={() => void window.crew.snoozeCall(call.id)}
          {...tip(`Don't ring for this again for ${SNOOZE_MINUTES} minutes`, { side: 'bottom' })}
        >
          Snooze {SNOOZE_MINUTES} min
        </button>
        <button
          type="button"
          className="ghost compact"
          data-testid="call-dismiss"
          onClick={() => void window.crew.dismissCall(call.id)}
        >
          Dismiss
        </button>
      </div>
    </section>
  );
}
