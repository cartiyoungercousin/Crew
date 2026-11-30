import { useEffect, useState, type CSSProperties } from 'react';
import { ArrowLeft, ChevronDown, ChevronRight, X } from 'lucide-react';
import type { AgentState } from '@shared/agent';
import type { ReviewItem } from '@shared/review';
import { Icon } from '../../../shared/theme/Icon';
import { tip } from '../../../shared/theme/TooltipHost';
import { useAgents } from '../../../shared/useAgents';
import { useReviews } from '../../../shared/utilityStores';
import { Presence } from '../Presence';
import { isTopModal, pushModal } from '../modalStack';
import { RoomScopeNote, useRoomScope } from '../rooms/useRoomScope';
import { ReviewActions } from './ReviewActions';
import { ReviewDiffView } from './ReviewDiffView';
import { REMOVED_AGENT_NAME, groupReviews, outcomeLine, reviewMeta } from './reviewText';
import { closeScreen, useScreen } from './screenState';
import { useNow } from './useNow';
import { BackLink } from '../nav/BackLink';

// The Review desk: finished turns that changed files, their diffs, and what the user does with
// them.
export function ReviewDeskPanel() {
  const screen = useScreen();
  const open = screen.open === 'reviews';
  return (
    <Presence show={open} exit="--dur-base" panel>
      {open && <PanelBody key={screen.openCount} initialReviewId={screen.reviewId} />}
    </Presence>
  );
}

const accentStyle = (agent: AgentState | null): CSSProperties =>
  ({ '--accent': agent?.config.color ?? 'var(--accent-fallback)' }) as CSSProperties;

function PanelBody({ initialReviewId }: { initialReviewId: string | null }) {
  const allReviews = useReviews();
  const agents = useAgents();
  const now = useNow();
  const scope = useRoomScope();
  // A review belongs to the room of its agent; the open one always shows
  const reviews = allReviews.filter((r) => r.id === initialReviewId || scope.includes(r.agentId));
  const [openId, setOpenId] = useState<string | null>(initialReviewId);
  const detail = openId ? (allReviews.find((r) => r.id === openId) ?? null) : null;

  // Escape closes the panel
  useEffect(() => {
    const layer = Symbol('review-desk');
    const leave = pushModal(layer);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented && isTopModal(layer)) closeScreen();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      leave();
    };
  }, []);

  const agentOf = (id: string): AgentState | null => agents.find((a) => a.config.id === id) ?? null;

  return (
    <aside className="rv-panel" aria-label="Review desk" data-view={detail ? 'detail' : 'list'}>
      <header className="rv-head">
        <BackLink panel />
        {detail && (
          <button
            type="button"
            className="ghost icon-button compact"
            onClick={() => setOpenId(null)}
            aria-label="Back to reviews"
            {...tip('Back')}
          >
            <Icon icon={ArrowLeft} />
          </button>
        )}
        <strong className="rv-title">{detail ? detail.title || 'Changes' : 'Review desk'}</strong>
        <button
          type="button"
          className="ghost icon-button compact"
          onClick={closeScreen}
          aria-label="Close review desk"
          {...tip('Close')}
        >
          <Icon icon={X} />
        </button>
      </header>

      {detail ? (
        <ReviewDetail key={detail.id} review={detail} agent={agentOf(detail.agentId)} now={now} />
      ) : (
        <>
          <RoomScopeNote scope={scope} />
          <ReviewList reviews={reviews} agentOf={agentOf} now={now} onOpen={setOpenId} />
        </>
      )}
    </aside>
  );
}

function ReviewList({
  reviews,
  agentOf,
  now,
  onOpen,
}: {
  reviews: readonly ReviewItem[];
  agentOf: (id: string) => AgentState | null;
  now: number;
  onOpen: (id: string) => void;
}) {
  const { pending, earlier } = groupReviews(reviews);
  const [showEarlier, setShowEarlier] = useState(false);

  return (
    <div className="rv-body">
      {pending.length === 0 && <p className="rv-empty">Nothing to review.</p>}
      {pending.length > 0 && (
        <ul className="rv-list" aria-label="Waiting for you">
          {pending.map((review) => (
            <ReviewRow
              key={review.id}
              review={review}
              agent={agentOf(review.agentId)}
              meta={reviewMeta(review, now)}
              onOpen={onOpen}
            />
          ))}
        </ul>
      )}

      {earlier.length > 0 && (
        <section className="rv-earlier">
          <button
            type="button"
            className="rv-earlier-head"
            aria-expanded={showEarlier}
            onClick={() => setShowEarlier((v) => !v)}
          >
            <Icon icon={showEarlier ? ChevronDown : ChevronRight} />
            <span>Earlier</span>
            <span className="rv-count">{earlier.length}</span>
          </button>
          {showEarlier && (
            <ul className="rv-list" aria-label="Earlier reviews">
              {earlier.map((review) => (
                <ReviewRow
                  key={review.id}
                  review={review}
                  agent={agentOf(review.agentId)}
                  meta={outcomeLine(review, now)}
                  quiet
                  onOpen={onOpen}
                />
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}

function ReviewRow({
  review,
  agent,
  meta,
  quiet = false,
  onOpen,
}: {
  review: ReviewItem;
  agent: AgentState | null;
  meta: string;
  quiet?: boolean;
  onOpen: (id: string) => void;
}) {
  return (
    <li>
      <button
        type="button"
        className="rv-item"
        data-quiet={quiet ? 'true' : undefined}
        onClick={() => onOpen(review.id)}
      >
        <span className="rv-item-top">
          <span className="rv-agent" style={accentStyle(agent)}>
            <span className="rv-dot" aria-hidden="true" />
            <span className="rv-agent-name">{agent?.config.name ?? REMOVED_AGENT_NAME}</span>
          </span>
          <span className="rv-meta">{meta}</span>
        </span>
        <span className="rv-item-title">{review.title || 'Changes'}</span>
      </button>
    </li>
  );
}

function ReviewDetail({
  review,
  agent,
  now,
}: {
  review: ReviewItem;
  agent: AgentState | null;
  now: number;
}) {
  const name = agent?.config.name ?? REMOVED_AGENT_NAME;
  const resolved = review.status !== 'pending';
  return (
    <>
      <div className="rv-body">
        <div className="rv-sub">
          <span className="rv-agent" style={accentStyle(agent)}>
            <span className="rv-dot" aria-hidden="true" />
            <span className="rv-agent-name">{name}</span>
          </span>
          <span className="rv-meta">
            {resolved ? outcomeLine(review, now) : reviewMeta(review, now)}
          </span>
        </div>
        {review.status === 'sent_back' && review.note && (
          <blockquote className="rv-quote">{review.note}</blockquote>
        )}
        <ReviewDiffView reviewId={review.id} files={review.files} />
      </div>
      <ReviewActions review={review} agent={agent} agentName={name} />
    </>
  );
}
