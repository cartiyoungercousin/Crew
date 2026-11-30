import { memo, type CSSProperties, type KeyboardEvent } from 'react';
import {
  ChevronDown,
  ChevronRight,
  CircleHelp,
  ClipboardCheck,
  Focus,
  GitBranch,
  MessageSquare,
  Terminal,
  Workflow,
} from 'lucide-react';
import type { DashRow, DashStatus } from '@shared/dashboard';
import type { VisualState } from '@shared/agent';
import { tokensTodayLabel, type TokenWindow } from '@shared/tokenStats';
import { EXTERNAL_ROLE } from '@shared/external';
import { OFF_TRACK_TAG } from '@shared/offTrackView';
import { Icon } from '../../../shared/theme/Icon';
import { StateBadge } from '../../../shared/theme/StateBadge';
import { tip } from '../../../shared/theme/TooltipHost';
import { AgentSticker } from '../AgentSticker';
import { openScreen } from '../screens/screenState';
import { openRunView } from '../runview';
import { AgentDetail } from './AgentDetail';
import { HelpersDropdown } from './HelpersDropdown';
import {
  branchText,
  filesText,
  rowLabel,
  stateTimeLabel,
  turnsText,
  turnTimeText,
} from './dashboardText';
import { Elapsed, useTick } from './Elapsed';
import { StopControl } from './StopControl';

/** the badge's shape and glyph come from a visual state; one per status */
const BADGE_VISUAL: Record<DashStatus, VisualState> = {
  waiting: 'needs_approval',
  error: 'error',
  blocked: 'blocked',
  working: 'editing',
  thinking: 'thinking',
  done: 'done',
  idle: 'idle',
};

/** The turn's length, ticking while it runs */
function TurnTime({ row }: { row: DashRow }) {
  const now = useTick();
  const text = turnTimeText(row, now);
  return text === null ? null : <span className="dash-turn">{text}</span>;
}

interface Props {
  row: DashRow;
  open: boolean;
  selected: boolean;
  reviewCount: number;
  firstReviewId: string | null;
  // Messages the user queued for this agent (the message queue), 0 when none.
  queued: number;
  onToggle: (agentId: string) => void;
  onOpenChat: (agentId: string) => void;
  onFocusInOffice?: ((agentId: string) => void) | undefined;
  tokens: TokenWindow | undefined;
}

const rowJson = new WeakMap<DashRow, string>();
const jsonOf = (row: DashRow): string => {
  let json = rowJson.get(row);
  if (json === undefined) {
    json = JSON.stringify(row);
    rowJson.set(row, json);
  }
  return json;
};
const sameRow = (a: Props, b: Props): boolean =>
  a.open === b.open &&
  a.selected === b.selected &&
  a.reviewCount === b.reviewCount &&
  a.firstReviewId === b.firstReviewId &&
  a.queued === b.queued &&
  a.onToggle === b.onToggle &&
  a.onOpenChat === b.onOpenChat &&
  a.onFocusInOffice === b.onFocusInOffice &&
  JSON.stringify(a.tokens) === JSON.stringify(b.tokens) &&
  (a.row === b.row || jsonOf(a.row) === jsonOf(b.row));

export const AgentRow = memo(function AgentRow({
  row,
  open,
  selected,
  reviewCount,
  firstReviewId,
  queued,
  onToggle,
  onOpenChat,
  onFocusInOffice,
  tokens,
}: Props) {
  const tokensToday = tokensTodayLabel(tokens);
  const detailId = `dash-detail-${row.agentId}`;
  const hasMeta =
    row.filesChanged.length > 0 ||
    row.turnsToday.count > 0 ||
    row.usage !== null ||
    tokensToday !== null ||
    (row.context !== null && row.context.level !== 'ok') ||
    row.isolated !== null ||
    queued > 0;

  // Right opens and Left closes (a tree's keys); Up and Down move between rows (handled once, by
  // the list).
  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === 'ArrowRight' && !open) {
      e.preventDefault();
      onToggle(row.agentId);
    } else if ((e.key === 'ArrowLeft' || e.key === 'Escape') && open) {
      e.preventDefault();
      onToggle(row.agentId);
    }
  };

  return (
    <li
      className="dash-row"
      data-status={row.status}
      data-open={open ? 'true' : 'false'}
      data-selected={selected ? 'true' : undefined}
      data-terminal={row.terminal ? 'true' : undefined}
      style={{ ['--accent' as string]: row.color } as CSSProperties}
    >
      <div className="dash-who">
        <button
          type="button"
          className="ghost dash-toggle"
          data-dash-toggle=""
          aria-expanded={open}
          aria-controls={open ? detailId : undefined}
          aria-label={`${rowLabel(row)} ${open ? 'Hide details' : 'Show details'}`}
          onClick={() => onToggle(row.agentId)}
          onKeyDown={onKeyDown}
        >
          <Icon icon={open ? ChevronDown : ChevronRight} className="dash-chevron" />
          <AgentSticker agentId={row.agentId} size={32} />
          <span className="dash-name">
            <strong>{row.name}</strong>
            <span className="dash-role">
              {row.terminal && (
                <span
                  className="dash-terminal"
                  {...tip(
                    row.engine === 'Claude Code'
                      ? 'A Claude Code session in your terminal: you can watch and answer it, not message it'
                      : `A ${row.engine} session in your terminal: Crew only watches it`,
                  )}
                >
                  <Icon icon={Terminal} />
                  Terminal
                </span>
              )}
              {row.engine && (
                <span className="engine-chip" data-testid="engine-chip">
                  {row.engine}
                </span>
              )}
              {/* the chip already says it is a terminal session */}
              {!(row.terminal && row.role === EXTERNAL_ROLE) && row.role}
            </span>
          </span>
        </button>
      </div>

      <div className="dash-status-cell">
        <span className="dash-status" data-status={row.status}>
          <StateBadge visual={BADGE_VISUAL[row.status]} />
          <span>{row.statusText}</span>
        </span>
      </div>

      <div className="dash-activity">
        {/* "Thinking" under a "Thinking" pill says nothing twice: the words show only when they add something */}
        {row.activity.toLowerCase() !== row.statusText.toLowerCase() && (
          <span key={row.activity} className="dash-activity-text">
            {row.activity}
          </span>
        )}
        {row.offTrack && (
          <span className="dash-offtrack" {...tip(row.offTrack.reason)}>
            <Icon icon={CircleHelp} />
            {OFF_TRACK_TAG}
          </span>
        )}
      </div>

      <div className="dash-time">
        {row.timing.stateSince !== null && (
          <span className="dash-state-time" {...tip(stateTimeLabel(row.status))}>
            <span className="dash-sr">{stateTimeLabel(row.status)}: </span>
            <Elapsed since={row.timing.stateSince} />
          </span>
        )}
        <TurnTime row={row} />
      </div>

      <div className="dash-actions">
        <button
          type="button"
          className="ghost icon-button compact"
          onClick={() => onOpenChat(row.agentId)}
          aria-label={`Open ${row.name}'s chat`}
          {...tip('Chat')}
        >
          <Icon icon={MessageSquare} />
        </button>
        {onFocusInOffice && (
          <button
            type="button"
            className="ghost icon-button compact"
            onClick={() => onFocusInOffice(row.agentId)}
            aria-label={`Focus ${row.name} in the office`}
            {...tip('Focus in the office')}
          >
            <Icon icon={Focus} />
          </button>
        )}
        <button
          type="button"
          className="ghost icon-button compact"
          onClick={() => openRunView({ agentId: row.agentId })}
          aria-label={`Show ${row.name}'s latest run`}
          {...tip('Show run: what it did, step by step')}
        >
          <Icon icon={Workflow} />
        </button>
        <button
          type="button"
          className="ghost compact dash-reviews"
          onClick={() => openScreen('reviews', { reviewId: firstReviewId })}
          aria-label={
            reviewCount > 0
              ? `${row.name}: ${reviewCount} ${reviewCount === 1 ? 'review' : 'reviews'} waiting`
              : 'Open the review desk'
          }
          {...tip(
            reviewCount > 0
              ? 'Review its finished work'
              : 'The review desk: nothing from this agent yet',
          )}
        >
          <Icon icon={ClipboardCheck} />
          {reviewCount > 0 && <span className="dash-badge">{reviewCount}</span>}
        </button>
        {row.canStop && <StopControl agentId={row.agentId} name={row.name} />}
      </div>

      {(row.task !== '' || row.preview !== '') && (
        <div className="dash-sub">
          {row.task !== '' && (
            <p className="dash-task">
              <span className="dash-task-text" {...tip(row.task)}>
                {row.task}
              </span>
              {row.steps && (
                <span
                  className="dash-steps"
                  {...tip(`${row.steps.done} of ${row.steps.total} steps of its own plan are done`)}
                >
                  <span className="dash-steps-bar" aria-hidden="true">
                    <span style={{ width: `${row.steps.percent}%` }} />
                  </span>
                  {row.steps.done} of {row.steps.total} steps
                </span>
              )}
            </p>
          )}
          {row.preview !== '' && <p className="dash-preview">{row.preview}</p>}
        </div>
      )}

      <HelpersDropdown
        agentId={row.agentId}
        agentName={row.name}
        helpers={row.helpers}
        openChat={onOpenChat}
      />

      {/* only what there is to say: an idle agent with nothing behind it has no line at all */}
      {hasMeta && (
        <p className="dash-meta">
          {row.filesChanged.length > 0 && <span>{filesText(row)}</span>}
          {queued > 0 && (
            <span
              className="dash-queued"
              {...tip('Messages you queued for it: they start one at a time when it is free')}
            >
              {queued} queued
            </span>
          )}
          {row.turnsToday.count > 0 && <span>{turnsText(row.turnsToday)}</span>}
          {tokensToday && (
            <span {...tip('Added up from what each of its turns reported today')}>
              {tokensToday}
            </span>
          )}
          {row.usage && (
            <span {...tip('What its latest finished turn used')}>Last turn: {row.usage}</span>
          )}
          {row.context && row.context.level !== 'ok' && (
            <span data-level={row.context.level}>Context {row.context.label}</span>
          )}
          {row.isolated && (
            <span
              className="dash-branch"
              {...tip(`Works in its own copy of the project: ${row.isolated.folder}`)}
            >
              <Icon icon={GitBranch} />
              {branchText(row.isolated)}
            </span>
          )}
        </p>
      )}

      {open && <AgentDetail row={row} id={detailId} tokens={tokens} />}
    </li>
  );
}, sameRow);
