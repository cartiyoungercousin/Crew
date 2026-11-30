import { useState } from 'react';
import { Icon } from '../../../shared/theme/Icon';
import { OctagonX } from 'lucide-react';
import { tip } from '../../../shared/theme/TooltipHost';
import { friendlyError } from '../../../shared/copy';
import { errorMessage } from '../format';
import { stopAgent } from './dashboardActions';

interface Props {
  agentId: string;
  name: string;
}

export function StopControl({ agentId, name }: Props) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const confirmStop = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await stopAgent(agentId);
      setProblem(null);
      setAsking(false);
    } catch (error) {
      setProblem(friendlyError(errorMessage(error), { agent: name }).message);
    } finally {
      setBusy(false);
    }
  };

  if (!asking) {
    return (
      <button
        type="button"
        className="danger compact dash-stop"
        onClick={() => setAsking(true)}
        aria-label={`Stop ${name}`}
        {...tip(`Stop ${name}'s turn`)}
      >
        <Icon icon={OctagonX} />
        Stop
      </button>
    );
  }
  return (
    <span
      className="dash-stop-confirm"
      role="group"
      aria-label={`Stop ${name}?`}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          setAsking(false);
        }
      }}
    >
      <span className="dash-stop-ask">Stop this turn?</span>
      <button
        type="button"
        className="danger compact"
        onClick={() => void confirmStop()}
        disabled={busy}
      >
        Stop
      </button>
      <button type="button" className="ghost compact" onClick={() => setAsking(false)} autoFocus>
        Keep going
      </button>
      {problem && (
        <span className="dash-fail" role="alert">
          {problem}
        </span>
      )}
    </span>
  );
}
