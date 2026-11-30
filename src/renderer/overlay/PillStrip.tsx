import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { Sprout } from 'lucide-react';
import { isExternalAgent, type AgentState } from '@shared/agent';
import { agentNeedsApproval } from '@shared/overlay';
import { stateText } from '../shared/copy';
import { helperCountText, labelStatus, tidyName, withoutHelperClause } from '../shared/labelText';
import { Icon } from '../shared/theme/Icon';
import { StateBadge } from '../shared/theme/StateBadge';
import { isDeliberateClick, type PointerSample } from './gesture';
import { useOffTrack } from '../shared/offTrackStore';
import { useSteadyAgents } from '../shared/stateHold';
import { anyAlertOf } from '@shared/offTrackView';

interface Props {
  agents: readonly AgentState[];
  onSelect: (agentId: string) => void;
}

function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** How long the user has been needed, ticking once a second while it is shown */
function WaitTimer({ since }: { since: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const seconds = (now - since) / 1000;
  return (
    <span className="pill-timer" data-late={seconds >= 120 || undefined}>
      {clock(seconds)}
    </span>
  );
}

export function PillStrip({ agents: live, onSelect }: Props) {
  // the same steady states as the 3D buddies: a pill does not blink while its agent toggles busy
  // and idle
  const agents = useSteadyAgents(live);
  // same rule as the 3D minis: only a quick, still press and release opens the chat.
  const down = useRef<PointerSample | null>(null);
  const offTrack = useOffTrack();
  return (
    <div className="strip">
      {agents.length === 0 && (
        <button
          type="button"
          className="pill pill-empty"
          data-hit
          onClick={() => void window.crew.focusOffice()}
        >
          <Icon icon={Sprout} />
          <span className="name">Crew</span>
          <span className="status">No one’s in yet</span>
        </button>
      )}
      {agents.map((agent) => {
        const waiting = agentNeedsApproval(agent);
        const off = waiting ? null : anyAlertOf(offTrack, agent.config.id);
        const since = agent.pendingApprovals[0]?.ts;
        // The same words as the 3D strip: a name, "7 helpers", and a status only when it says more
        // than the state badge
        const helpers = agent.subagents.length;
        const status = labelStatus(
          helpers > 0 ? withoutHelperClause(agent.label) : agent.label,
          waiting || agent.visual === 'error',
        );
        return (
          <button
            key={agent.config.id}
            type="button"
            className="pill"
            data-hit
            data-pill={agent.config.id}
            data-state={agent.visual}
            data-offtrack={off ? 'true' : undefined}
            data-tip={`${agent.config.name}: ${agent.label || stateText(agent.visual)}${off ? `\nLooks off track: ${off.reason}` : ''}`}
            data-tip-side="top"
            style={{ '--accent': agent.config.color } as CSSProperties}
            onPointerDown={(e) => {
              down.current = { x: e.clientX, y: e.clientY, t: performance.now() };
            }}
            onClick={(e) => {
              const start = down.current;
              down.current = null;
              if (
                start &&
                isDeliberateClick(start, { x: e.clientX, y: e.clientY, t: performance.now() })
              ) {
                onSelect(agent.config.id);
              }
            }}
          >
            <StateBadge visual={waiting ? 'needs_approval' : agent.visual} size="md" />
            {isExternalAgent(agent) && (
              <span className="terminal-badge" data-tip="Runs in your terminal">
                &gt;_
              </span>
            )}
            <span className="name">{tidyName(agent.config.name)}</span>
            {helpers > 0 && <span className="chip">{helperCountText(helpers)}</span>}
            {off && <span className="pill-off" aria-label="Looks off track" />}
            {status !== '' && <span className="status">{status}</span>}
            {waiting && since !== undefined && <WaitTimer since={since} />}
          </button>
        );
      })}
    </div>
  );
}
