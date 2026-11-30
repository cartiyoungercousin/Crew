import { useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { FINISHED_FADE_MS, helperCountText, type HelperRow } from '@shared/helpers';
import { Icon } from '../../../shared/theme/Icon';
import { helperKey } from '@shared/helperAgents';
import { shortStatus } from '../../../shared/copy';
import { StateBadge } from '../../../shared/theme/StateBadge';
import { AgentFace } from '../AgentSticker';
import { helperMeta } from '../HelpersList';
import { useHelperFace } from '../helpers/helperNav';
import { useTick } from './Elapsed';

// One helper as a row nested under its session
function HelperSubRow({
  agentId,
  agentName,
  row: h,
  now,
  openChat,
}: {
  agentId: string;
  agentName: string;
  row: HelperRow;
  now: number;
  openChat: (id: string) => void;
}) {
  const key = helperKey(agentId, h.id);
  const face = useHelperFace(key, h.id);
  const running = h.state === 'running';
  const doing = running && h.label && h.label !== 'Thinking…' ? shortStatus(h.label) : null;
  return (
    <li data-state={h.state} style={{ paddingLeft: `${h.depth * 16}px` }}>
      <button
        type="button"
        className="ghost compact dash-helper-row"
        data-testid="helper-subrow"
        data-helper-id={h.id}
        aria-label={`${h.title}: ${h.detail}. ${h.state}. Opens this helper of ${agentName}, read only.`}
        onClick={() => openChat(key)}
      >
        <span className="dash-helper-face" aria-hidden="true">
          <AgentFace characterId={face} name={h.detail || h.title} />
        </span>
        <StateBadge
          visual={running ? h.visual : h.state === 'failed' ? 'error' : 'done'}
          size="sm"
        />
        <strong>{h.title}</strong>
        {h.detail && <span className="dash-helper-detail"> {h.detail}</span>}
        {doing && <span className="dash-helper-doing"> · {doing}</span>}
        <span className="dash-helper-meta">{helperMeta(h, now)}</span>
      </button>
    </li>
  );
}

export function HelpersDropdown({
  agentId,
  agentName,
  helpers,
  openChat,
  className,
}: {
  agentId: string;
  agentName: string;
  helpers: readonly HelperRow[];
  openChat: (agentId: string) => void;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const now = useTick();
  const shown = helpers.filter(
    (h) => h.state === 'running' || h.endedAt === undefined || now - h.endedAt < FINISHED_FADE_MS,
  );
  if (shown.length === 0) return null;
  const running = shown.filter((h) => h.state === 'running').length;
  const label = running > 0 ? helperCountText(running) : `${shown.length} finished`;
  const listId = `dash-helpers-${agentId}`;
  return (
    <div
      className={`dash-helpers${className ? ` ${className}` : ''}`}
      data-open={open ? 'true' : 'false'}
      data-testid="helpers-dropdown"
    >
      <button
        type="button"
        className="ghost compact dash-helpers-toggle"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-label={`${agentName}: ${label}. ${open ? 'Hide' : 'Show'} the helpers`}
        data-testid="helpers-toggle"
        onClick={() => setOpen((v) => !v)}
      >
        <Icon icon={open ? ChevronDown : ChevronRight} />
        <span>{label}</span>
      </button>
      {open && (
        <ul id={listId} className="dash-helper-rows" data-testid="helpers-rows">
          {shown.map((h) => (
            <HelperSubRow
              key={h.id}
              agentId={agentId}
              agentName={agentName}
              row={h}
              now={now}
              openChat={openChat}
            />
          ))}
        </ul>
      )}
    </div>
  );
}
