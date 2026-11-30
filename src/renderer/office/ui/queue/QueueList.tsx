import { useRef, useState, type DragEvent, type KeyboardEvent } from 'react';
import {
  ArrowRightLeft,
  Copy,
  GripVertical,
  Pause,
  Pencil,
  Pin,
  Play,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import type { AgentState } from '@shared/agent';
import { previewText } from '@shared/queue/model';
import { RESTART_LINE, STATUS_LABEL, countdownText } from '@shared/queue/text';
import {
  isFinished,
  isLive,
  type AgentQueueView,
  type FailMode,
  type QueueItemOptions,
  type QueueItemView,
} from '@shared/queue/types';
import { Icon } from '../../../shared/theme/Icon';
import { tip } from '../../../shared/theme/TooltipHost';
import { useClock } from '../../../shared/useClock';
import { waitingItems } from '../../../shared/queueStore';
import { Select } from '../Select';
import { QueueOptions } from './QueueOptions';
import {
  clearFinished,
  duplicateQueued,
  moveQueued,
  pauseAfterCurrent,
  pauseQueue,
  pinQueued,
  removeQueued,
  reorderQueued,
  resumeQueue,
  runQueuedNow,
  setQueueConfig,
  updateQueued,
} from './queueActions';
import {
  GAP_CHOICES,
  countdownTarget,
  keyboardMoveTarget,
  optionsOf,
  summaryOf,
} from './queueText';

interface Props {
  agent: AgentState;
  view: AgentQueueView;
  others: readonly AgentState[];
  onEditText: (item: QueueItemView) => void;
  onError: (message: string | null) => void;
}

const FAIL_WORDS: Record<FailMode, string> = {
  skip: 'skip it',
  pause: 'pause the queue',
  wait: 'keep waiting',
};

function Countdown({ item }: { item: QueueItemView }) {
  const target = countdownTarget(item);
  const now = useClock(target !== null);
  if (!target) return null;
  const left = target.at - now;
  return (
    <span className="q-countdown" data-kind={target.label}>
      {target.label === 'starts' ? 'starts in' : 'expires in'} {countdownText(left)}
    </span>
  );
}

function Row({
  item,
  index,
  total,
  waitingIndex,
  waitingCount,
  firstWaitingRow,
  agent,
  others,
  busy,
  now,
  expanded,
  dragOver,
  onToggle,
  onEditText,
  onError,
  onFocusRow,
  dragHandlers,
}: {
  item: QueueItemView;
  index: number;
  total: number;
  waitingIndex: number;
  waitingCount: number;
  firstWaitingRow: number;
  agent: AgentState;
  others: readonly AgentState[];
  busy: boolean;
  now: number;
  expanded: boolean;
  dragOver: boolean;
  onToggle: () => void;
  onEditText: (item: QueueItemView) => void;
  onError: (message: string | null) => void;
  onFocusRow: (index: number) => void;
  dragHandlers: {
    onDragStart: (e: DragEvent) => void;
    onDragOver: (e: DragEvent) => void;
    onDrop: (e: DragEvent) => void;
    onDragEnd: () => void;
  };
}) {
  const id = agent.config.id;
  const waiting = isLive(item.status);
  const finished = isFinished(item.status);
  const report = (message: string | null) => onError(message);
  const nameOf = (agentId: string) =>
    others.find((o) => o.config.id === agentId)?.config.name ?? item.afterName;
  const summary = summaryOf(optionsOf(item), nameOf, now);

  const onKeyDown = (e: KeyboardEvent<HTMLLIElement>) => {
    if (e.target !== e.currentTarget) return;
    if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown') && waiting) {
      e.preventDefault();
      // reorder counts places among the waiting messages only (a running one sits above them in
      // this list)
      const to = keyboardMoveTarget(waitingIndex, waitingCount, e.key === 'ArrowUp');
      if (to !== null) {
        void reorderQueued(id, item.id, to).then(report);
        // keep the keyboard on the moved row
        window.setTimeout(() => onFocusRow(firstWaitingRow + to), 0);
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      onFocusRow(index - 1);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      onFocusRow(index + 1);
    } else if (e.ctrlKey || e.metaKey || e.altKey) {
      // the shortcuts below are bare keys: Ctrl+D, Ctrl+R and the like are not theirs
      return;
    } else if ((e.key === 'Delete' || e.key === 'Backspace') && waiting) {
      e.preventDefault();
      void removeQueued(id, item.id).then(report);
      window.setTimeout(() => onFocusRow(Math.min(index, total - 2)), 0);
    } else if (e.key === 'Enter' && waiting) {
      e.preventDefault();
      onEditText(item);
    } else if (e.key === 'o' && waiting) {
      e.preventDefault();
      onToggle();
    } else if (e.key === 'p' && waiting) {
      e.preventDefault();
      void pinQueued(id, item.id, !item.pinned).then(report);
    } else if (e.key === 'd') {
      e.preventDefault();
      void duplicateQueued(item.id).then(report);
    } else if (e.key === 'r' && waiting && !busy) {
      e.preventDefault();
      void runQueuedNow(item.id).then(report);
    }
  };

  return (
    <li
      className="q-row"
      data-status={item.status}
      data-pinned={item.pinned ? 'true' : undefined}
      data-over={dragOver ? 'true' : undefined}
      data-armed={item.armed ? 'true' : 'false'}
      tabIndex={0}
      role="listitem"
      aria-label={`${STATUS_LABEL[item.status]}: ${previewText(item.text, 60)}. ${item.reason}`}
      data-queue-index={index}
      onKeyDown={onKeyDown}
      onDragOver={waiting ? dragHandlers.onDragOver : undefined}
      onDrop={waiting ? dragHandlers.onDrop : undefined}
    >
      <div className="q-line">
        {waiting ? (
          <span
            className="q-grip"
            draggable
            role="img"
            aria-label="Drag to reorder"
            {...tip('Drag to reorder (or Alt + arrow keys)')}
            onDragStart={dragHandlers.onDragStart}
            onDragEnd={dragHandlers.onDragEnd}
          >
            <Icon icon={GripVertical} />
          </span>
        ) : (
          <span className="q-grip q-grip-off" aria-hidden="true" />
        )}
        <span className="q-chip" data-status={item.status}>
          {item.pinned && <Icon icon={Pin} size={12} />}
          {STATUS_LABEL[item.status]}
        </span>
        <span className="q-text" {...tip(previewText(item.text, 400))}>
          {previewText(item.text, 90)}
        </span>
        <span className="q-actions">
          {waiting && (
            <>
              <button
                type="button"
                className="ghost icon-button compact"
                aria-label="Edit message"
                onClick={() => onEditText(item)}
                {...tip('Edit the message', { kbd: 'Enter' })}
              >
                <Icon icon={Pencil} />
              </button>
              <button
                type="button"
                className="ghost icon-button compact"
                aria-label="Options"
                aria-expanded={expanded}
                onClick={onToggle}
                {...tip('Conditions, limits, schedule', { kbd: 'O' })}
              >
                <Icon icon={SlidersHorizontal} />
              </button>
              <button
                type="button"
                className="ghost icon-button compact"
                aria-label="Run now"
                disabled={busy}
                onClick={() => void runQueuedNow(item.id).then(report)}
                {...tip(
                  busy ? 'Run now works when the agent is idle' : 'Run now, ahead of the line',
                  { kbd: 'R' },
                )}
              >
                <Icon icon={Play} />
              </button>
              <button
                type="button"
                className="ghost icon-button compact"
                aria-label={item.pinned ? 'Unpin' : 'Pin to the front'}
                aria-pressed={item.pinned}
                onClick={() => void pinQueued(id, item.id, !item.pinned).then(report)}
                {...tip(item.pinned ? 'Unpin' : 'Pin to the front', { kbd: 'P' })}
              >
                <Icon icon={Pin} />
              </button>
            </>
          )}
          <button
            type="button"
            className="ghost icon-button compact"
            aria-label="Duplicate"
            onClick={() => void duplicateQueued(item.id).then(report)}
            {...tip('Duplicate it at the end of the line', { kbd: 'D' })}
          >
            <Icon icon={Copy} />
          </button>
          {(waiting || finished) && (
            <button
              type="button"
              className="ghost icon-button compact"
              aria-label="Delete"
              onClick={() => void removeQueued(id, item.id).then(report)}
              {...tip('Delete', { kbd: 'Del' })}
            >
              <Icon icon={Trash2} />
            </button>
          )}
        </span>
      </div>
      <div className="q-sub">
        <span className="q-reason">{item.reason}</span>
        <Countdown item={item} />
        {waiting && summary.length > 0 && <span className="q-summary">{summary.join(' · ')}</span>}
        {waiting && !item.armed && (
          <span className="q-summary" data-tone="quiet">
            needs your click to resume
          </span>
        )}
      </div>
      {expanded && waiting && (
        <ItemOptions
          item={item}
          agent={agent}
          others={others}
          onClose={onToggle}
          onError={onError}
        />
      )}
    </li>
  );
}

function ItemOptions({
  item,
  agent,
  others,
  onClose,
  onError,
}: {
  item: QueueItemView;
  agent: AgentState;
  others: readonly AgentState[];
  onClose: () => void;
  onError: (message: string | null) => void;
}) {
  const [draft, setDraft] = useState<QueueItemOptions>(() => optionsOf(item));
  const [saving, setSaving] = useState(false);
  const save = async () => {
    setSaving(true);
    const failure = await updateQueued(item.id, { options: draft });
    setSaving(false);
    onError(failure);
    if (failure === null) onClose();
  };
  return (
    <div
      className="q-pop"
      role="group"
      aria-label="Message options"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          onClose();
        }
      }}
    >
      <QueueOptions
        value={draft}
        onChange={setDraft}
        others={others}
        queueDefault="skip"
        agent={agent}
      />
      {others.length > 0 && (
        <div className="q-inline q-move">
          <span>Move to</span>
          <Select
            aria-label="Move to another agent"
            value=""
            onChange={(e) => {
              if (e.target.value) void moveQueued(item.id, e.target.value).then(onError);
            }}
          >
            <option value="">{agent.config.name} (stay)</option>
            {others.map((o) => (
              <option key={o.config.id} value={o.config.id}>
                {o.config.name}
              </option>
            ))}
          </Select>
          <Icon icon={ArrowRightLeft} />
        </div>
      )}
      <div className="q-pop-actions">
        <button type="button" className="secondary compact" onClick={onClose}>
          Cancel
        </button>
        <button type="button" className="compact" disabled={saving} onClick={() => void save()}>
          Save options
        </button>
      </div>
    </div>
  );
}

export function QueueList({ agent, view, others, onEditText, onError }: Props) {
  const id = agent.config.id;
  const [open, setOpen] = useState<string | null>(null);
  const [menu, setMenu] = useState(false);
  const [dragId, setDragId] = useState<string | null>(null);
  const [overIndex, setOverIndex] = useState<number | null>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const now = useClock(false);

  const waiting = waitingItems(view);
  const running = view.items.filter((i) => i.status === 'running');
  // what runs and what waits come first; what just finished (newest first, two at most) sits under
  // them as history
  const finishedAll = view.items.filter((i) => isFinished(i.status));
  const finished = finishedAll.slice(-2).reverse();
  const rows = [...running, ...waiting, ...finished];
  const config = view.config;

  const focusRow = (index: number) => {
    const el = listRef.current?.querySelector<HTMLElement>(`[data-queue-index="${index}"]`);
    el?.focus();
  };

  const dropOn = (targetWaitingIndex: number) => {
    if (dragId === null) return;
    void reorderQueued(id, dragId, targetWaitingIndex).then(onError);
    setDragId(null);
    setOverIndex(null);
  };

  const count = waiting.length;
  const headline =
    count === 0 && running.length === 0
      ? 'Queue'
      : `${count} queued${running.length > 0 ? ', 1 running' : ''}`;

  return (
    <section
      className="q-list"
      aria-label={`${agent.config.name}'s queue`}
      data-paused={config.paused ? 'true' : undefined}
    >
      <header className="q-head">
        <span className="q-title">{headline}</span>
        <span className="q-head-spacer" />
        {count + running.length > 0 && !config.paused && (
          <button
            type="button"
            className="ghost compact"
            onClick={() => void pauseQueue(id).then(onError)}
            {...tip('Hold everything that is waiting')}
          >
            <Icon icon={Pause} />
            Pause
          </button>
        )}
        {config.paused && (
          <button
            type="button"
            className="compact"
            onClick={() => void resumeQueue(id).then(onError)}
            {...tip(
              count > 0
                ? `Lets the ${count === 1 ? 'waiting message' : `${count} waiting messages`} start, one turn each, in order`
                : 'Carry on with the line',
            )}
          >
            <Icon icon={Play} />
            {count > 0 ? `Resume ${count}` : 'Resume'}
          </button>
        )}
        <button
          type="button"
          className="ghost icon-button compact"
          aria-label="Queue settings"
          aria-expanded={menu}
          onClick={() => setMenu(!menu)}
          {...tip('Queue settings')}
        >
          <Icon icon={SlidersHorizontal} />
        </button>
      </header>

      {config.paused && (
        <p className="q-note" role="status" data-reason={config.pauseReason ?? undefined}>
          {config.pauseReason === 'restart'
            ? RESTART_LINE
            : pauseLine(config.pauseReason, config.pauseNote, agent.config.name)}
        </p>
      )}

      {menu && (
        <div className="q-pop q-settings" role="group" aria-label="Queue settings">
          <label className="q-check">
            <input
              type="checkbox"
              checked={config.stopOnFailure}
              onChange={(e) =>
                void setQueueConfig(id, { stopOnFailure: e.target.checked }).then(onError)
              }
            />
            Stop on the first failure
          </label>
          <label className="q-check">
            <input
              type="checkbox"
              checked={config.pauseAfterCurrent}
              disabled={running.length === 0}
              onChange={(e) => void pauseAfterCurrent(id, e.target.checked).then(onError)}
            />
            Pause after the current message
          </label>
          <label className="q-inline">
            <span>If a condition fails, by default</span>
            <Select
              aria-label="Default when a condition fails"
              value={config.onFail}
              onChange={(e) =>
                void setQueueConfig(id, { onFail: e.target.value as FailMode }).then(onError)
              }
            >
              {(Object.keys(FAIL_WORDS) as FailMode[]).map((m) => (
                <option key={m} value={m}>
                  {FAIL_WORDS[m][0]!.toUpperCase() + FAIL_WORDS[m].slice(1)}
                </option>
              ))}
            </Select>
          </label>
          <label className="q-inline">
            <span>Wait between messages</span>
            <Select
              aria-label="Gap between messages"
              value={String(config.gapMs)}
              onChange={(e) =>
                void setQueueConfig(id, { gapMs: Number(e.target.value) }).then(onError)
              }
            >
              {GAP_CHOICES.map((g) => (
                <option key={g.ms} value={g.ms}>
                  {g.label}
                </option>
              ))}
            </Select>
          </label>
          {finished.length > 0 && (
            <button
              type="button"
              className="ghost compact"
              onClick={() => void clearFinished(id).then(onError)}
            >
              Clear finished ({finishedAll.length})
            </button>
          )}
        </div>
      )}

      {rows.length > 0 && (
        <ul className="q-items" ref={listRef} role="list" aria-label="Queued messages">
          {rows.map((item, index) => {
            const waitingIndex = waiting.findIndex((w) => w.id === item.id);
            return (
              <Row
                key={item.id}
                item={item}
                index={index}
                total={rows.length}
                waitingIndex={waitingIndex}
                waitingCount={waiting.length}
                firstWaitingRow={running.length}
                agent={agent}
                others={others}
                busy={agent.busy}
                now={now}
                expanded={open === item.id}
                dragOver={
                  dragId !== null &&
                  overIndex === waitingIndex &&
                  waitingIndex >= 0 &&
                  dragId !== item.id
                }
                onToggle={() => setOpen(open === item.id ? null : item.id)}
                onEditText={onEditText}
                onError={onError}
                onFocusRow={focusRow}
                dragHandlers={{
                  onDragStart: (e) => {
                    setDragId(item.id);
                    e.dataTransfer.effectAllowed = 'move';
                    e.dataTransfer.setData('text/plain', item.id);
                  },
                  onDragOver: (e) => {
                    if (dragId === null) return;
                    e.preventDefault();
                    if (overIndex !== waitingIndex) setOverIndex(waitingIndex);
                  },
                  onDrop: (e) => {
                    e.preventDefault();
                    dropOn(waitingIndex);
                  },
                  onDragEnd: () => {
                    setDragId(null);
                    setOverIndex(null);
                  },
                }}
              />
            );
          })}
        </ul>
      )}
    </section>
  );
}

function pauseLine(
  reason: AgentQueueView['config']['pauseReason'],
  note: string | null,
  name: string,
): string {
  const tail = note ? ` ${note}` : '';
  switch (reason) {
    case 'owner':
      return 'Paused. Nothing starts until you resume.';
    case 'stopped':
      return `Paused because you stopped ${name}. Resume to carry on with the line.`;
    case 'failure':
      return `Paused: a queued turn failed.${tail} Resume to carry on, or edit the line first.`;
    case 'daily-cap':
      return 'Paused: the daily limit of queued turns is reached. Send directly, or resume tomorrow.';
    case 'after-current':
      return 'Paused after the message that was running. Resume to carry on.';
    case 'condition':
      return `Paused.${tail} Resume to check again.`;
    default:
      return 'Paused.';
  }
}
