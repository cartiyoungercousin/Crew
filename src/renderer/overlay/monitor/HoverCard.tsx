import type { CSSProperties } from 'react';
import { Maximize2, Phone } from 'lucide-react';
import type { AgentState } from '@shared/agent';
import { formatClock, hoverCardModel, waitedMs } from '@shared/monitor';
import { roomOfAgent } from '@shared/rooms';
import { stateText } from '../../shared/copy';
import { Icon } from '../../shared/theme/Icon';
import { StateBadge } from '../../shared/theme/StateBadge';
import { tip } from '../../shared/theme/TooltipHost';
import { semanticState } from '../../shared/theme/tokens';
import { useClock } from '../../shared/useClock';
import { useRooms } from '../../shared/roomStores';
import { ApprovalCard } from '../../office/ui/ApprovalCard';
import type { CardPlacement } from './cardPlacement';
import { RecentUpdates } from './RecentUpdates';
import {
  AgentDot,
  ContextMeter,
  OutputLines,
  TestMark,
  TodoChecklist,
  TodoProgress,
} from './parts';

interface Props {
  agent: AgentState;
  placement: CardPlacement;
  /** The pointer entered (true) or left (false) the card */
  onPointer: (inside: boolean) => void;
  onFocusChange: (focused: boolean) => void;
  onExpand: (agentId: string) => void;
}

// at most this many to-do rows show on the card (the drawer has them all).
const CARD_TODOS = 6;

export function HoverCard({ agent, placement, onPointer, onFocusChange, onExpand }: Props) {
  const m = hoverCardModel(agent);
  // Desk mode shows every room's agents, so the card says which room this one is in (once there is
  // more than one).
  const rooms = useRooms();
  const roomId = roomOfAgent(agent, rooms);
  const roomName = rooms.length > 1 ? (rooms.find((r) => r.id === roomId)?.name ?? null) : null;
  const now = useClock(m.waitingSince !== null);
  const terminal = m.terminal;
  const style: CSSProperties = {
    left: placement.left,
    width: placement.width,
    maxHeight: placement.maxHeight,
    ...(placement.side === 'above' ? { bottom: placement.edge } : { top: placement.edge }),
    ['--accent' as string]: m.color,
    ['--tail-x' as string]: `${placement.tailX}px`,
  };

  return (
    <section
      className="mn-card"
      data-hit
      data-side={placement.side}
      aria-label={`${m.name}: what it is doing`}
      style={style}
      onPointerEnter={() => onPointer(true)}
      onPointerLeave={() => onPointer(false)}
      onFocus={() => onFocusChange(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) onFocusChange(false);
      }}
    >
      <div className="mn-card-body">
        <header className="mn-head">
          <AgentDot color={m.color} />
          <div className="mn-id">
            <strong className="mn-name">{m.name}</strong>
            {terminal && (
              <span className="terminal-badge" {...tip('Runs in your terminal')}>
                &gt;_
              </span>
            )}
            {m.role && <span className="mn-role">{m.role}</span>}
            {roomName && (
              <span className="mn-room" {...tip(`Room: ${roomName}`)}>
                {roomName}
              </span>
            )}
          </div>
          <span className="mn-state" data-semantic={semanticState(m.visual)}>
            <StateBadge visual={m.visual} size="sm" />
            {stateText(m.visual)}
            {m.waitingSince !== null && (
              <span className="mn-wait">{formatClock(waitedMs(m.waitingSince, now))}</span>
            )}
          </span>
          {!terminal && (
            <button
              type="button"
              className="ghost compact icon-button"
              data-testid="card-call"
              onClick={() => void window.crew.openCall(m.agentId)}
              aria-label={`Call ${m.name}`}
              {...tip('Call', { side: 'bottom' })}
            >
              <Icon icon={Phone} />
            </button>
          )}
          <button
            type="button"
            className="ghost compact icon-button"
            onClick={() => onExpand(m.agentId)}
            aria-label={`Expand ${m.name} in the drawer`}
            {...tip('Expand', { side: 'bottom' })}
          >
            <Icon icon={Maximize2} />
          </button>
        </header>

        <p className="mn-action" {...tip(m.action, { side: 'bottom' })}>
          {m.action}
        </p>
        {m.task && (
          <p className="mn-task">
            <span className="mn-section">Task</span> {m.task}
          </p>
        )}

        {m.approvals.map((approval) => (
          <ApprovalCard
            key={approval.requestId}
            agentId={m.agentId}
            agentName={m.name}
            approval={approval}
            terminal={terminal}
          />
        ))}

        {agent.todos.length > 0 && (
          <div className="mn-block">
            <span className="mn-section">To-do</span>
            <TodoProgress todos={agent.todos} />
            <TodoChecklist todos={agent.todos} max={CARD_TODOS} />
          </div>
        )}

        {m.output && (
          <OutputLines lines={m.output.lines} tool={m.output.tool} isError={m.output.isError} />
        )}

        {m.files.total > 0 && (
          <p className="mn-files" {...tip(agent.filesWritten.join('\n'), { side: 'bottom' })}>
            <span className="mn-section">Changed</span> {m.files.names.join(', ')}
            {m.files.extra > 0 ? ` and ${m.files.extra} more` : ''}
          </p>
        )}

        <RecentUpdates agentId={m.agentId} name={m.name} color={m.color} />

        {(m.test !== 'none' || m.context || m.tokens) && (
          <footer className="mn-stats">
            <TestMark test={m.test} command={m.testCommand} />
            {m.context && <ContextMeter context={m.context} />}
            {m.tokens && (
              <span className="mn-tokens" title="Tokens the latest finished turn used">
                {m.tokens}
              </span>
            )}
          </footer>
        )}
      </div>
    </section>
  );
}
