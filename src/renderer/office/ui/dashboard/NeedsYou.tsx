import { useState } from 'react';
import { approveWord } from '../../../shared/uiModeBoot';
import { ClipboardCheck, CircleHelp, MessageSquare, ShieldAlert } from 'lucide-react';
import { relativePath, type NeedsItem } from '@shared/dashboard';
import { middleEllipsis } from '@shared/paths';
import { OFF_TRACK_TAG } from '@shared/offTrackView';
import { friendlyError, dangerSentence } from '../../../shared/copy';
import { Icon } from '../../../shared/theme/Icon';
import { dismissOffTrack } from '../../../shared/offTrackStore';
import { StateBadge } from '../../../shared/theme/StateBadge';
import { tip } from '../../../shared/theme/TooltipHost';
import { AgentSticker } from '../AgentSticker';
import { errorMessage } from '../format';
import { openScreen } from '../screens/screenState';
import { answerApproval } from './dashboardActions';
import { approvalToolText, needsHeadline } from './dashboardText';
import { Elapsed } from './Elapsed';
import { StopControl } from './StopControl';

interface Props {
  items: readonly NeedsItem[];
  allQuiet: boolean;
  onOpenChat: (agentId: string) => void;
  variant?: 'page' | 'column';
}

/** What an approval asks, short: a file as the folder sees it, a command on one line, a URL as it is */
function shortTarget(item: NeedsItem): string {
  const a = item.approval;
  if (!a) return item.summary;
  const raw =
    a.kind === 'edit' || a.kind === 'read' ? relativePath(a.target, a.workspace) : a.target;
  return middleEllipsis(raw.replace(/\s+/g, ' ').trim(), 76);
}

export function NeedsYou({ items, allQuiet, onOpenChat, variant = 'page' }: Props) {
  // a request whose answer is on its way (the row goes when main confirms)
  const [answering, setAnswering] = useState<ReadonlySet<string>>(new Set());
  const [failed, setFailed] = useState<Readonly<Record<string, string>>>({});

  const release = (id: string) =>
    setAnswering((s) => {
      const next = new Set(s);
      next.delete(id);
      return next;
    });

  const answer = async (item: NeedsItem, decision: 'allow_once' | 'deny') => {
    const approval = item.approval;
    if (!approval || answering.has(item.id)) return;
    setAnswering((s) => new Set(s).add(item.id));
    setFailed((f) => {
      const next = { ...f };
      delete next[item.id];
      return next;
    });
    try {
      await answerApproval(item.agentId, approval.requestId, decision);
      // main ignores an answer it cannot use without saying so
      window.setTimeout(() => release(item.id), 4000);
    } catch (error) {
      setFailed((f) => ({ ...f, [item.id]: friendlyError(errorMessage(error)).message }));
      release(item.id);
    }
  };

  const body =
    items.length === 0 ? (
      <p className="dash-quiet">
        {allQuiet
          ? 'Nothing is waiting for you, and nobody is working.'
          : 'Nothing is waiting for you.'}
      </p>
    ) : (
      <ul className="dash-list">
        {items.map((item) => {
          const waiting = answering.has(item.id);
          return (
            <li
              key={item.id}
              className="dash-need"
              data-kind={item.kind}
              data-danger={item.danger ? 'true' : undefined}
              data-answering={waiting ? 'true' : undefined}
            >
              <div className="dash-need-who">
                <AgentSticker agentId={item.agentId} size={28} />
                <span className="dash-need-name">
                  <strong>{item.name}</strong>
                  <span className="dash-room">
                    {item.terminal ? `Terminal · ${item.roomName}` : item.roomName}
                  </span>
                </span>
              </div>

              <div className="dash-need-what">
                <span className="dash-kind" data-kind={item.kind}>
                  {(item.kind === 'approval' || item.kind === 'terminal') && (
                    <StateBadge visual="needs_approval" />
                  )}
                  {item.kind === 'error' && <StateBadge visual="error" />}
                  {item.kind === 'review' && <Icon icon={ClipboardCheck} />}
                  {item.kind === 'offtrack' && <Icon icon={CircleHelp} />}
                  {item.kind === 'approval'
                    ? 'Approval'
                    : item.kind === 'terminal'
                      ? 'Answer in its terminal'
                      : item.kind === 'error'
                        ? 'Error'
                        : item.kind === 'offtrack'
                          ? OFF_TRACK_TAG
                          : 'Review'}
                </span>
                {item.kind === 'approval' ? (
                  <span className="dash-ask" {...tip(item.target ?? item.summary)}>
                    <span className="dash-tool">{approvalToolText(item)}</span>
                    <code className="dash-target">{shortTarget(item)}</code>
                  </span>
                ) : (
                  <span className="dash-ask">
                    {/* the tag beside it already says "Error": not "Error Error: Cannot find module" */}
                    {item.kind === 'error' ? item.summary.replace(/^error:\s*/i, '') : item.summary}
                  </span>
                )}
                {item.danger && (
                  <span className="dash-danger">
                    <Icon icon={ShieldAlert} />
                    {dangerSentence(item.danger)}
                  </span>
                )}
                {failed[item.id] && (
                  <span className="dash-fail" role="alert">
                    {failed[item.id]}
                  </span>
                )}
              </div>

              <div className="dash-need-wait">
                {item.since !== null && (
                  <span {...tip('How long it has been waiting')}>
                    <Elapsed since={item.since} />
                  </span>
                )}
              </div>

              <div className="dash-need-actions">
                {item.kind === 'approval' && (
                  <>
                    <button
                      type="button"
                      className="allow compact"
                      disabled={waiting}
                      onClick={() => void answer(item, 'allow_once')}
                      aria-label={`${approveWord()} ${item.name}: ${item.summary}`}
                    >
                      {approveWord()}
                    </button>
                    <button
                      type="button"
                      className="danger compact"
                      disabled={waiting}
                      onClick={() => void answer(item, 'deny')}
                      aria-label={`Deny ${item.name}: ${item.summary}`}
                    >
                      Deny
                    </button>
                  </>
                )}
                {item.kind === 'offtrack' && item.canStop && (
                  <StopControl agentId={item.agentId} name={item.name} />
                )}
                {item.kind === 'offtrack' && item.offTrack && (
                  <button
                    type="button"
                    className="ghost compact"
                    onClick={() => void dismissOffTrack(item.offTrack!.id)}
                    aria-label={`Dismiss the off-track note for ${item.name}`}
                    {...tip(
                      'Dismiss it: it stays dismissed until the pattern resets (a passing run, new progress)',
                    )}
                  >
                    Dismiss
                  </button>
                )}
                {item.kind === 'review' && (
                  <button
                    type="button"
                    className="ghost compact"
                    onClick={() => openScreen('reviews', { reviewId: item.reviewId ?? null })}
                    aria-label={`Open the review of ${item.name}'s changes`}
                  >
                    <Icon icon={ClipboardCheck} />
                    Review
                  </button>
                )}
                <button
                  type="button"
                  className="ghost compact"
                  onClick={() => onOpenChat(item.agentId)}
                  aria-label={`Open ${item.name}'s chat`}
                >
                  <Icon icon={MessageSquare} />
                  Chat
                </button>
              </div>
            </li>
          );
        })}
      </ul>
    );

  if (variant === 'column') {
    return (
      <div className="dash-needs-col" data-testid="board-needs">
        {items.length === 0 ? null : body}
      </div>
    );
  }
  return (
    <section className="dash-section dash-needs" aria-labelledby="dash-needs-title">
      <header className="dash-head">
        <h2 id="dash-needs-title">Needs you</h2>
        {items.length > 0 && <span className="dash-count">{items.length}</span>}
        <span className="dash-head-note" role="status" aria-live="polite">
          {items.length > 0 ? needsHeadline(items) : ''}
        </span>
      </header>
      {body}
    </section>
  );
}
