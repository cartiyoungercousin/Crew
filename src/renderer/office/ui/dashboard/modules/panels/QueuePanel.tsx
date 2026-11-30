// Queue: the messages that wait for a busy agent, across every agent, with where each stands and
// why.

import { memo } from 'react';
import type { QueueStatus } from '@shared/queue/types';
import { useQueueSlice, type QueueRow } from '../data/live';
import { useNav, rovingItem, rovingList } from '../nav';
import { Panel, type PanelLayout } from '../Panel';

const STATUS_TEXT: Readonly<Record<QueueStatus, string>> = {
  queued: 'In line',
  waiting: 'Held',
  scheduled: 'Scheduled',
  running: 'Running',
  paused: 'Paused',
  done: 'Done',
  skipped: 'Skipped',
  expired: 'Expired',
  cancelled: 'Cancelled',
  failed: 'Failed',
};

const TONE: Partial<Record<QueueStatus, 'working' | 'warn'>> = {
  running: 'working',
  paused: 'warn',
  waiting: 'warn',
};

const Line = memo(function Line({ row, index }: { row: QueueRow; index: number }) {
  const nav = useNav();
  return (
    <li>
      <button
        type="button"
        className="mod-qrow"
        {...rovingItem(index)}
        onClick={() => nav.openChat(row.agentId)}
        aria-label={`${row.agentName}: ${STATUS_TEXT[row.status]}. ${row.text}. ${row.reason}. Opens the chat.`}
      >
        <span className="mod-qwho">
          <i
            className="mod-dot"
            style={{ background: row.color || undefined }}
            aria-hidden="true"
          />
          <strong>{row.agentName}</strong>
        </span>
        <span className="mod-chip" data-tone={TONE[row.status]}>
          {STATUS_TEXT[row.status]}
        </span>
        <span className="mod-qtext">{row.text}</span>
        <span className="mod-qreason">{row.reason}</span>
      </button>
    </li>
  );
});

export const QueuePanel = memo(function QueuePanel(layout: PanelLayout) {
  const queue = useQueueSlice();
  return (
    <Panel
      id="queue"
      title="Queue"
      count={queue.waiting}
      note={queue.cap > 0 ? `${queue.startedToday} of ${queue.cap} started today` : undefined}
      {...layout}
    >
      {queue.rows.length === 0 ? (
        <p className="mod-empty">
          Nothing is queued.{' '}
          {queue.startedToday > 0
            ? `The queue started ${queue.startedToday} ${queue.startedToday === 1 ? 'turn' : 'turns'} today.`
            : ''}
        </p>
      ) : (
        <ul className="mod-qlist" {...rovingList} aria-label="Queued messages">
          {queue.rows.map((r, i) => (
            <Line key={r.id} row={r} index={i} />
          ))}
        </ul>
      )}
    </Panel>
  );
});
