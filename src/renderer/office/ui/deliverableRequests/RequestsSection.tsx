import { memo, useMemo, useState, type CSSProperties } from 'react';
import {
  ArrowUpRight,
  CalendarClock,
  CircleCheck,
  FileSearch,
  Plus,
  RotateCcw,
  Trash2,
  UserRoundCog,
  X,
} from 'lucide-react';
import type { AgentState } from '@shared/agent';
import { agentsInRoom } from '@shared/rooms';
import {
  STATUS_LABEL,
  REQUEST_INFO,
  type DeliverableRequest,
  type RequestStatus,
} from '@shared/deliverableRequests/types';
import {
  dayWords,
  dueLine,
  duePresets,
  fromInputValue,
  linkChoices,
  sortRequests,
  statusOf,
  toInputValue,
} from '@shared/deliverableRequests/model';
import { agoText } from '@shared/deliverables/format';
import type { DeliverableItem } from '@shared/deliverables/types';
import { Icon } from '../../../shared/theme/Icon';
import { useOwnAgents } from '../../../shared/useAgents';
import { useRooms } from '../../../shared/roomStores';
import { Select } from '../Select';
import { showItem } from '../deliverables/deliverablesState';
import {
  cancelRequest,
  changeDue,
  markRequestDelivered,
  reassignRequest,
  removeRequest,
  reopenRequest,
} from './requestActions';
import { openRequestDialog } from './requestDialogState';
import { TYPE_ICON } from './typeIcons';

interface SectionProps {
  requests: readonly DeliverableRequest[];
  items: readonly DeliverableItem[];
  agents: readonly AgentState[];
  now: number;
  colorOf: (agentId: string) => string | undefined;
}

export const RequestsSection = memo(function RequestsSection(props: SectionProps) {
  const { requests, now } = props;
  const sorted = useMemo(() => sortRequests(requests, now), [requests, now]);
  const groups = [
    { label: 'Open', list: sorted.filter((r) => r.status === 'open') },
    { label: 'Delivered', list: sorted.filter((r) => r.status === 'delivered') },
    { label: 'Cancelled', list: sorted.filter((r) => r.status === 'cancelled') },
  ].filter((g) => g.list.length > 0);
  const taken = useMemo(
    () => new Set(requests.flatMap((r) => (r.deliveredItemId ? [r.deliveredItemId] : []))),
    [requests],
  );

  if (sorted.length === 0) {
    return (
      <div className="dv-empty" role="status" data-testid="dr-empty">
        <p className="dv-empty-title">No requests yet</p>
        <p className="dv-empty-body">
          Ask an agent for a report, a table, a picture or a video, with a day it is due. It shows
          up here, and moves to Delivered when the file arrives.
        </p>
        <button type="button" className="secondary compact" onClick={openRequestDialog}>
          <Icon icon={Plus} />
          Request a deliverable
        </button>
      </div>
    );
  }
  return (
    <div data-testid="dr-section">
      {groups.map((g) => (
        <section key={g.label} className="dv-group" aria-label={g.label}>
          <h3 className="dv-group-label">
            {g.label} <span className="dv-kind-n">{g.list.length}</span>
          </h3>
          <ul className="dr-list">
            {g.list.map((r) => (
              <RequestRow key={r.id} request={r} taken={taken} {...props} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
});

type Mode = null | 'due' | 'reassign' | 'link';

function RequestRow({
  request,
  items,
  agents,
  now,
  colorOf,
  taken,
}: SectionProps & { request: DeliverableRequest; taken: ReadonlySet<string> }) {
  const [mode, setMode] = useState<Mode>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const assignee = agents.find((a) => a.config.id === request.agentId) ?? null;
  const status = statusOf(request, { now, working: assignee?.busy === true });
  const linked = request.deliveredItemId
    ? (items.find((i) => i.id === request.deliveredItemId) ?? null)
    : null;
  const open = request.status === 'open';
  const due = request.dueAt !== null && open ? dueLine(request.dueAt, now) : null;
  const info = REQUEST_INFO[request.type];

  const act = async (call: () => Promise<string | null>, after?: () => void) => {
    setBusy(true);
    setProblem(null);
    const failure = await call();
    setBusy(false);
    if (failure !== null) {
      setProblem(failure);
      return;
    }
    setMode(null);
    after?.();
  };

  return (
    <li
      className="dr-row"
      data-status={status}
      data-testid="dr-row"
      style={{ '--accent': colorOf(request.agentId) ?? 'var(--c-text-3)' } as CSSProperties}
    >
      <div className="dr-line">
        <span className="dv-row-mark dr-mark" aria-hidden="true">
          <Icon icon={TYPE_ICON[request.type]} />
        </span>
        <div className="dr-main">
          <p className="dr-what">{request.what}</p>
          <p className="dr-meta">
            <span>{info.label}</span>
            <span className="dv-card-who">
              <span className="dv-agent-dot" style={{ background: colorOf(request.agentId) }} />
              {request.agentName}
            </span>
            {due && (
              <>
                <span className="dr-due-text" data-overdue={due.overdue ? 'true' : undefined}>
                  <Icon icon={CalendarClock} />
                  {due.text}
                </span>
              </>
            )}
            {request.fileName !== '' && (
              <>
                <span className="dr-file">{request.fileName}</span>
              </>
            )}
            {request.status === 'delivered' && request.deliveredAt !== null && (
              <>
                <span>{agoText(request.deliveredAt, now)}</span>
              </>
            )}
          </p>
          {request.status === 'delivered' && (
            <p className="dr-link">
              {linked ? (
                <button type="button" className="ghost compact" onClick={() => showItem(linked.id)}>
                  <Icon icon={ArrowUpRight} />
                  {linked.title}
                </button>
              ) : (
                <span className="muted">
                  {request.deliveredItemId
                    ? 'The file is no longer listed.'
                    : 'Marked delivered by you.'}
                </span>
              )}
            </p>
          )}
        </div>
        <span className="dv-chip dr-status" data-status={status} data-tone={statusTone(status)}>
          {STATUS_LABEL[status]}
        </span>
      </div>

      <div className="dr-actions">
        {open && (
          <>
            <button
              type="button"
              className="ghost compact"
              data-on={mode === 'due' || undefined}
              onClick={() => setMode(mode === 'due' ? null : 'due')}
            >
              <Icon icon={CalendarClock} />
              Due date
            </button>
            <button
              type="button"
              className="ghost compact"
              data-on={mode === 'reassign' || undefined}
              onClick={() => setMode(mode === 'reassign' ? null : 'reassign')}
            >
              <Icon icon={UserRoundCog} />
              Reassign
            </button>
            <button
              type="button"
              className="ghost compact"
              data-on={mode === 'link' || undefined}
              onClick={() => setMode(mode === 'link' ? null : 'link')}
            >
              <Icon icon={CircleCheck} />
              Mark delivered
            </button>
            <button
              type="button"
              className="ghost compact"
              disabled={busy}
              onClick={() => void act(() => cancelRequest(request.id))}
            >
              <Icon icon={X} />
              Cancel request
            </button>
          </>
        )}
        {!open && (
          <>
            <button
              type="button"
              className="ghost compact"
              disabled={busy}
              onClick={() => void act(() => reopenRequest(request.id))}
            >
              <Icon icon={RotateCcw} />
              Reopen
            </button>
            <button
              type="button"
              className="ghost compact"
              disabled={busy}
              onClick={() => void act(() => removeRequest(request.id))}
            >
              <Icon icon={Trash2} />
              Remove
            </button>
          </>
        )}
      </div>

      {mode === 'due' && (
        <DuePanel
          request={request}
          now={now}
          busy={busy}
          onSave={(at) => void act(() => changeDue(request.id, at))}
        />
      )}
      {mode === 'reassign' && (
        <ReassignPanel
          request={request}
          agents={agents}
          busy={busy}
          onConfirm={(agent) => void act(() => reassignRequest(request, agent, now))}
        />
      )}
      {mode === 'link' && (
        <LinkPanel
          request={request}
          items={items}
          taken={taken}
          now={now}
          busy={busy}
          onLink={(itemId) => void act(() => markRequestDelivered(request.id, itemId))}
        />
      )}
      {problem && (
        <p className="dv-pop-problem" role="alert">
          {problem}
        </p>
      )}
    </li>
  );
}

function statusTone(status: RequestStatus): string | undefined {
  if (status === 'overdue') return 'warn';
  if (status === 'delivered') return 'ok';
  return undefined;
}

function DuePanel({
  request,
  now,
  busy,
  onSave,
}: {
  request: DeliverableRequest;
  now: number;
  busy: boolean;
  onSave: (at: number | null) => void;
}) {
  const presets = duePresets(now);
  const [custom, setCustom] = useState(toInputValue(request.dueAt ?? presets.at(-1)?.at ?? now));
  const at = fromInputValue(custom);
  return (
    <div className="dr-panel" role="group" aria-label="Change the due date">
      <div className="dr-due">
        {presets.map((p) => (
          <button
            key={p.id}
            type="button"
            className="dv-kind-chip"
            disabled={busy}
            onClick={() => onSave(p.at)}
          >
            {p.label}
          </button>
        ))}
        {request.dueAt !== null && (
          <button
            type="button"
            className="dv-kind-chip"
            disabled={busy}
            onClick={() => onSave(null)}
          >
            No date
          </button>
        )}
      </div>
      <div className="dr-panel-row">
        <input
          type="datetime-local"
          className="dr-when"
          value={custom}
          aria-label="Due date and time"
          onChange={(e) => setCustom(e.target.value)}
        />
        <button
          type="button"
          className="secondary compact"
          disabled={busy || at === null}
          onClick={() => at !== null && onSave(at)}
        >
          Save
        </button>
      </div>
      {at !== null && <p className="dr-note">Due {dayWords(at, now)}.</p>}
    </div>
  );
}

function ReassignPanel({
  request,
  agents,
  busy,
  onConfirm,
}: {
  request: DeliverableRequest;
  agents: readonly AgentState[];
  busy: boolean;
  onConfirm: (agent: AgentState) => void;
}) {
  const rooms = useRooms();
  const own = useOwnAgents();
  const options = useMemo(
    () => agentsInRoom(own, rooms, request.roomId).filter((a) => a.config.id !== request.agentId),
    [own, rooms, request.roomId, request.agentId],
  );
  const [pick, setPick] = useState(options[0]?.config.id ?? '');
  const chosen = agents.find((a) => a.config.id === pick) ?? null;
  if (options.length === 0) {
    return (
      <div className="dr-panel">
        <p className="dr-note">There is no other agent in this project to give it to.</p>
      </div>
    );
  }
  return (
    <div className="dr-panel" role="group" aria-label="Reassign">
      <div className="dr-panel-row">
        <Select value={pick} aria-label="New assignee" onChange={(e) => setPick(e.target.value)}>
          {options.map((a) => (
            <option key={a.config.id} value={a.config.id}>
              {a.config.name} ({a.config.role})
            </option>
          ))}
        </Select>
        <button
          type="button"
          className="secondary compact"
          disabled={busy || chosen === null}
          onClick={() => chosen && onConfirm(chosen)}
        >
          Reassign and send a note
        </button>
      </div>
      <p className="dr-note">
        {chosen ? `${chosen.config.name} gets one message with the details.` : ''} Nothing is sent
        until you confirm.
      </p>
    </div>
  );
}

function LinkPanel({
  request,
  items,
  taken,
  now,
  busy,
  onLink,
}: {
  request: DeliverableRequest;
  items: readonly DeliverableItem[];
  taken: ReadonlySet<string>;
  now: number;
  busy: boolean;
  onLink: (itemId: string | undefined) => void;
}) {
  const choices = useMemo(() => linkChoices(request, items, taken), [request, items, taken]);
  const [pick, setPick] = useState(choices[0]?.id ?? '');
  return (
    <div className="dr-panel" role="group" aria-label="Mark delivered">
      {choices.length > 0 && (
        <div className="dr-panel-row">
          <Select value={pick} aria-label="Which file" onChange={(e) => setPick(e.target.value)}>
            {choices.map((i) => (
              <option key={i.id} value={i.id}>
                {i.title}, {i.agentName}, {agoText(i.updatedAt, now)}
              </option>
            ))}
          </Select>
          <button
            type="button"
            className="secondary compact"
            disabled={busy || pick === ''}
            onClick={() => onLink(pick)}
          >
            <Icon icon={FileSearch} />
            Link this file
          </button>
        </div>
      )}
      <div className="dr-panel-row">
        <button
          type="button"
          className="ghost compact"
          disabled={busy}
          onClick={() => onLink(undefined)}
        >
          Mark delivered without a file
        </button>
      </div>
    </div>
  );
}
