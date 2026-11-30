import {
  memo,
  useState,
  type CSSProperties,
  type DragEvent,
  type KeyboardEvent,
  type ReactElement,
} from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  CircleAlert,
  CircleDashed,
  ClipboardCheck,
  Eye,
  GripVertical,
  History,
  LoaderCircle,
  MessageSquare,
  Pin,
  SkipForward,
  Workflow,
  Wrench,
} from 'lucide-react';
import type { DashRow } from '@shared/dashboard';
import {
  cardLabel,
  engineShortOfLabel,
  moveTargets,
  resolveQueueDrop,
  type BoardCard,
  type BoardHelper,
  type BoardStep,
} from '@shared/roomBoard';
import { LAST_TEST_FAILED, LAST_TEST_FAILED_HINT, testsFact } from '@shared/testOutcome';
import { clockText, durationText } from '@shared/updateBoard';
import { Icon } from '../../../shared/theme/Icon';
import { tip } from '../../../shared/theme/TooltipHost';
import { AgentFace } from '../AgentSticker';
import { Elapsed } from '../dashboard/Elapsed';
import { StopControl } from '../dashboard/StopControl';
import { moveQueued, reorderQueued } from '../queue/queueActions';
import { openRunView } from '../runview';
import { openScreen } from '../screens/screenState';
import { Select } from '../Select';
import { openWorkflowPanel } from '../workflowPanelState';
import { endDrag, startDrag, type DraggedCard } from './boardState';
import { useHelperFace } from '../helpers/helperNav';

function HelperFace({ card }: { card: BoardCard }) {
  const helper = card.helper!;
  const id = helper.key.slice(helper.key.lastIndexOf('::') + 2);
  const face = useHelperFace(helper.key, id);
  return (
    <span
      className="wb-face wb-face-helper"
      style={{ '--rim': card.who?.color, '--lead': card.who?.color } as CSSProperties}
      aria-hidden="true"
    >
      <AgentFace characterId={face} name={card.title} />
    </span>
  );
}

function Face({ card }: { card: BoardCard }) {
  const who = card.who;
  if (card.helper) return <HelperFace card={card} />;
  if (!who) {
    return (
      <span className="wb-face" data-kind="workflow" aria-hidden="true">
        <Icon icon={Workflow} />
      </span>
    );
  }
  return (
    <span
      className="wb-face"
      style={{ '--rim': who.color } as CSSProperties}
      data-terminal={who.terminal ? 'true' : undefined}
      aria-hidden="true"
    >
      <AgentFace characterId={who.characterId} name={who.name} />
    </span>
  );
}

function CardTime({ card }: { card: BoardCard }) {
  // (only the day matters to the clock words: the moment the card was drawn is enough)
  const [now] = useState(() => Date.now());
  if (card.running) {
    return (
      <span
        className="wb-time"
        {...tip(
          card.column === 'needs' ? 'How long it has been waiting' : 'How long it has been running',
        )}
      >
        <Elapsed since={card.startedAt} />
      </span>
    );
  }
  if (card.column === 'queued') {
    return card.startedAt === null ? null : (
      <span className="wb-time" {...tip('When it was queued')}>
        {clockText(card.startedAt, now)}
      </span>
    );
  }
  const took = card.durationMs !== null ? durationText(card.durationMs) : null;
  const at = card.endedAt !== null ? clockText(card.endedAt, now) : null;
  if (!took && !at) return null;
  // how long it took leads
  return (
    <span className="wb-time">
      {took}
      {took && at ? ' · ' : null}
      {at ? <span className="wb-time-at">{at}</span> : null}
    </span>
  );
}

function Facts({ card }: { card: BoardCard }) {
  const bits: ReactElement[] = [];
  if (card.tokensLabel)
    bits.push(
      <span key="tokens" className="wb-fact" {...tip('What the turn read and wrote')}>
        {card.tokensLabel}
      </span>,
    );
  if (card.files > 0)
    bits.push(
      <span
        key="files"
        className="wb-fact"
        {...tip(card.fileNames.length > 0 ? card.fileNames.join('\n') : 'Files changed')}
      >
        {card.files} {card.files === 1 ? 'file' : 'files'}
      </span>,
    );
  if (card.lastTestFailed)
    // the turn ended as done, but its last test command failed: a typed fact, never read from the
    // reply
    bits.push(
      <span
        key="tests"
        className="wb-fact wb-tests"
        data-result="failed"
        data-mark="last-test-failed"
        {...tip(LAST_TEST_FAILED_HINT)}
      >
        <Icon icon={CircleAlert} />
        {LAST_TEST_FAILED}
      </span>,
    );
  else if (card.tests)
    bits.push(
      <span key="tests" className="wb-fact wb-tests" data-result={card.tests}>
        <Icon icon={card.tests === 'passed' ? Check : CircleAlert} />
        {testsFact(card.tests)}
      </span>,
    );
  if (card.progress && card.progress.total > 0)
    bits.push(
      <span key="progress" className="wb-fact" {...tip('Its own task list')}>
        {card.progress.done}/{card.progress.total} steps
      </span>,
    );
  if (bits.length === 0) return null;
  return <div className="wb-facts">{bits}</div>;
}

function HelperChips({ card }: { card: BoardCard }) {
  if (card.helperCount === 0) return null;
  const more = card.helperCount - card.helpers.length;
  return (
    <div className="wb-helpers" aria-label={`${card.helperCount} helpers`}>
      {card.helpers.length === 0 ? (
        <span className="wb-helper">
          {card.helperCount} {card.helperCount === 1 ? 'helper' : 'helpers'}
        </span>
      ) : (
        card.helpers.map((h: BoardHelper) => (
          <span
            key={h.id}
            className="wb-helper"
            data-state={h.state}
            {...tip(`${h.title}: ${h.state}`)}
          >
            <span className="wb-helper-dot" aria-hidden="true" />
            {h.title}
          </span>
        ))
      )}
      {more > 0 && <span className="wb-helper">+{more}</span>}
    </div>
  );
}

const STEP_ICON: Record<string, typeof Check> = {
  done: Check,
  running: LoaderCircle,
  failed: CircleAlert,
  skipped: SkipForward,
  waiting_owner: CircleAlert,
};

function Steps({ steps, current }: { steps: BoardStep[]; current: number | null }) {
  return (
    <ol className="wb-steps" aria-label="Steps">
      {steps.map((s, i) => (
        <li
          key={i}
          className="wb-step"
          data-status={s.status}
          data-current={i === current ? 'true' : undefined}
        >
          <Icon icon={STEP_ICON[s.status] ?? CircleDashed} />
          <span className="wb-step-name">{s.name}</span>
          {s.agentName && <span className="wb-step-who">{s.agentName}</span>}
        </li>
      ))}
    </ol>
  );
}

interface Props {
  card: BoardCard;
  rows: readonly DashRow[];
  dragged: DraggedCard | null;
  showRoom: boolean;
  onOpenChat: (agentId: string) => void;
  onError: (message: string | null) => void;
}

export const BoardCardView = memo(function BoardCardView({
  card,
  rows,
  dragged,
  showRoom,
  onOpenChat,
  onError,
}: Props) {
  const who = card.who;
  const queue = card.queue;
  const targets = queue ? moveTargets(rows, queue.agentId) : [];

  const dropKind =
    dragged !== null && who
      ? resolveQueueDrop(rows, dragged, {
          agentId: who.agentId,
          queueIndex: queue && queue.itemId !== dragged.itemId ? queue.index : null,
        }).kind
      : 'none';
  const droppable = dropKind !== 'none' && (card.column === 'queued' || card.column === 'working');
  const onDrop = (e: DragEvent) => {
    if (!dragged || !who || !droppable) return;
    e.preventDefault();
    const drop = resolveQueueDrop(rows, dragged, {
      agentId: who.agentId,
      queueIndex: queue ? queue.index : null,
    });
    endDrag();
    if (drop.kind === 'reorder')
      void reorderQueued(drop.agentId, drop.itemId, drop.toIndex).then(onError);
    else if (drop.kind === 'move') void moveQueued(drop.itemId, drop.toAgentId).then(onError);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLLIElement>) => {
    if (!queue || e.target !== e.currentTarget || !e.altKey) return;
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    e.preventDefault();
    const to = queue.index + (e.key === 'ArrowUp' ? -1 : 1);
    if (to >= 0 && to < queue.count)
      void reorderQueued(queue.agentId, queue.itemId, to).then(onError);
  };

  return (
    <li
      className="wb-card"
      data-kind={card.kind}
      data-column={card.column}
      data-card={card.key}
      data-agent={who?.agentId}
      data-dragging={dragged && queue && dragged.itemId === queue.itemId ? 'true' : undefined}
      data-droppable={droppable ? 'true' : undefined}
      tabIndex={queue ? 0 : undefined}
      aria-label={cardLabel(card)}
      onKeyDown={queue ? onKeyDown : undefined}
      onDragOver={droppable ? (e) => e.preventDefault() : undefined}
      onDrop={droppable ? onDrop : undefined}
    >
      <div className="wb-card-top">
        {queue && (
          <span
            className="wb-grip"
            draggable
            role="img"
            aria-label="Drag to reorder, or onto another agent to move it"
            {...tip(
              'Drag to reorder, or onto another agent’s card to move it (or Alt + arrow keys)',
            )}
            onDragStart={(e) => {
              e.dataTransfer.effectAllowed = 'move';
              e.dataTransfer.setData('text/plain', queue.itemId);
              startDrag({ itemId: queue.itemId, agentId: queue.agentId, index: queue.index });
            }}
            onDragEnd={endDrag}
          >
            <Icon icon={GripVertical} />
          </span>
        )}
        <Face card={card} />
        {card.helper ? (
          <span className="wb-who" {...tip(`Helper of ${card.helper.leadName}`)}>
            <strong className="wb-name wb-helper-of">
              <span
                className="helper-ribbon"
                style={{ '--lead': who?.color } as CSSProperties}
                aria-hidden="true"
              />
              <span className="wb-helper-lead">{card.helper.leadName}</span>
            </strong>
            <span className="wb-sub">
              {[
                'helper',
                card.helper.type,
                card.helper.model ?? null,
                card.helper.background ? 'background' : null,
                showRoom && who ? who.roomName : null,
              ]
                .filter(Boolean)
                .join(' · ')}
            </span>
          </span>
        ) : (
          <span className="wb-who">
            <strong className="wb-name">{who ? who.name : 'Workflow'}</strong>
            <span className="wb-sub" {...tip(who?.engine ?? '')}>
              {[
                who && who.engine !== '' ? engineShortOfLabel(who.engine) : null,
                who?.terminal ? 'Terminal' : null,
                showRoom && who ? who.roomName : null,
                card.workflow ? 'Workflow run' : null,
              ]
                .filter(Boolean)
                .join(' · ')}
            </span>
          </span>
        )}
        <CardTime card={card} />
      </div>

      <p className="wb-title" {...tip(card.title)}>
        {card.title}
      </p>
      {card.detail !== '' && (
        <p
          className="wb-detail"
          data-tone={
            card.column === 'failed' ? 'bad' : card.column === 'needs' ? 'wait' : undefined
          }
        >
          {card.detail}
        </p>
      )}
      {queue?.pinned && (
        <p className="wb-queue-note">
          <Icon icon={Pin} />
          Pinned to the front
        </p>
      )}

      {card.workflow && <Steps steps={card.workflow.steps} current={card.workflow.currentStep} />}
      <Facts card={card} />
      <HelperChips card={card} />

      <div className="wb-actions">
        {queue && (
          <>
            <button
              type="button"
              className="ghost icon-button compact"
              disabled={queue.index === 0}
              aria-label="Move earlier in the line"
              {...tip('Move earlier in the line')}
              onClick={() =>
                void reorderQueued(queue.agentId, queue.itemId, queue.index - 1).then(onError)
              }
            >
              <Icon icon={ArrowUp} />
            </button>
            <button
              type="button"
              className="ghost icon-button compact"
              disabled={queue.index >= queue.count - 1}
              aria-label="Move later in the line"
              {...tip('Move later in the line')}
              onClick={() =>
                void reorderQueued(queue.agentId, queue.itemId, queue.index + 1).then(onError)
              }
            >
              <Icon icon={ArrowDown} />
            </button>
            {targets.length > 0 && (
              <Select
                className="wb-move"
                aria-label="Move to another agent"
                value=""
                onChange={(e) => {
                  if (e.target.value) void moveQueued(queue.itemId, e.target.value).then(onError);
                }}
              >
                <option value="">Move to…</option>
                {targets.map((t) => (
                  <option key={t.agentId} value={t.agentId}>
                    {t.name}
                  </option>
                ))}
              </Select>
            )}
          </>
        )}
        {card.helper && (
          <button
            type="button"
            className="ghost compact"
            onClick={() => onOpenChat(card.helper!.key)}
            aria-label={`Open this helper of ${card.helper.leadName}`}
            data-testid="board-helper-open"
            {...tip('What it did, read only')}
          >
            <Icon icon={Eye} />
            Open
          </button>
        )}
        {who && (
          <button
            type="button"
            className="ghost compact"
            onClick={() => onOpenChat(who.agentId)}
            aria-label={`Open ${who.name}’s chat`}
          >
            <Icon icon={MessageSquare} />
            Chat
          </button>
        )}
        {who &&
          card.kind !== 'helper' &&
          card.kind !== 'queued' &&
          card.kind !== 'error' &&
          (card.turnId !== null || card.column === 'working') && (
            <button
              type="button"
              className="ghost compact"
              onClick={() =>
                openRunView(
                  card.turnId !== null
                    ? { agentId: who.agentId, turnId: card.turnId }
                    : { agentId: who.agentId },
                )
              }
              aria-label={`Open the run of ${who.name}’s turn`}
              {...tip('The turn step by step')}
            >
              <Icon icon={History} />
              Run
            </button>
          )}
        {card.reviewId && (
          <button
            type="button"
            className="ghost compact"
            onClick={() => openScreen('reviews', { reviewId: card.reviewId ?? null })}
            aria-label="Open the review of these changes"
          >
            <Icon icon={ClipboardCheck} />
            Review
          </button>
        )}
        {card.workflow && (
          <button
            type="button"
            className="ghost compact"
            onClick={() => openWorkflowPanel(card.workflow!.runId)}
            aria-label={`Open the run of ${card.workflow.name}`}
          >
            <Icon icon={Wrench} />
            Open run
          </button>
        )}
        {who && card.canStop && <StopControl agentId={who.agentId} name={who.name} />}
      </div>
    </li>
  );
});
