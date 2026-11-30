import {
  useMemo,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import { Download, Search, X } from 'lucide-react';
import { formatSpan, outcomeText } from '@shared/runGraph';
import type { TurnSummary } from '@shared/runRecord';
import {
  DATE_PRESETS,
  OUTCOME_FILTERS,
  groupRunsByDay,
  presetFrom,
  type DatePreset,
  type RunOutcomeFilter,
  type RunQuery,
} from '@shared/runSearch';
import { Icon } from '../../../shared/theme/Icon';
import { useAgents } from '../../../shared/useAgents';
import { useRooms } from '../../../shared/roomStores';
import { Select } from '../Select';
import { useNow } from '../screens/useNow';
import { OUTCOME_ICON } from './runIcons';
import { openRunFromHistory } from './runViewState';
import { openHistoryExport } from '../historyExport/exportState';
import { useRunList } from './useRunData';
import { rt } from '../../../shared/uiModeBoot';

const clock = (ts: number): string =>
  new Date(ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

interface Props {
  // Open already narrowed to one agent.
  initialAgentId: string | null;
  onClear: () => Promise<void>;
}

export function RunHistory({ initialAgentId, onClear }: Props) {
  const agents = useAgents();
  const rooms = useRooms();
  const now = useNow(60_000);
  const [text, setText] = useState('');
  const [agentId, setAgentId] = useState(initialAgentId ?? '');
  const [roomId, setRoomId] = useState('');
  const [outcome, setOutcome] = useState<RunOutcomeFilter>('any');
  const [preset, setPreset] = useState<DatePreset>('any');
  const [withFailures, setWithFailures] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);

  const from = presetFrom(preset, now);
  const query = useMemo<RunQuery>(
    () => ({
      ...(text.trim() !== '' ? { text: text.trim() } : {}),
      ...(agentId !== '' ? { agentId } : {}),
      ...(roomId !== '' ? { roomId } : {}),
      ...(outcome !== 'any' ? { outcome } : {}),
      ...(withFailures ? { withFailures: true } : {}),
      // a day boundary, not the minute: the list is not asked again every time the clock ticks
      ...(from !== undefined ? { from } : {}),
    }),
    [text, agentId, roomId, outcome, withFailures, from],
  );
  const { rows, loading, refresh } = useRunList(query);
  const days = useMemo(() => groupRunsByDay(rows, now), [rows, now]);
  const filtered = Object.keys(query).length > 0;

  const colorOf = (row: TurnSummary): string | undefined =>
    agents.find((a) => a.config.id === row.agentId)?.config.color;
  const nameOf = (row: TurnSummary): string =>
    agents.find((a) => a.config.id === row.agentId)?.config.name ?? row.agentName;
  const roomName = (id: string | null): string | null =>
    id === null ? null : (rooms.find((r) => r.id === id)?.name ?? null);

  const onListKey = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    const items = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('.run-hrow')];
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    const next =
      items[Math.max(0, Math.min(items.length - 1, at + (event.key === 'ArrowDown' ? 1 : -1)))];
    if (next) {
      event.preventDefault();
      next.focus();
    }
  };

  const agentChoices = useMemo(() => {
    const seen = new Map<string, string>();
    for (const a of agents) seen.set(a.config.id, a.config.name);
    for (const r of rows) if (!seen.has(r.agentId)) seen.set(r.agentId, r.agentName);
    return [...seen.entries()];
  }, [agents, rows]);

  return (
    <div className="run-hist">
      <div className="run-filters">
        <label className="run-search">
          <Icon icon={Search} />
          <input
            type="search"
            value={text}
            placeholder="Search what you asked, files, tools"
            aria-label="Search the history"
            onChange={(e) => setText(e.target.value)}
          />
          {text !== '' && (
            <button
              type="button"
              className="ghost icon-button compact"
              aria-label="Clear the search"
              onClick={() => setText('')}
            >
              <Icon icon={X} />
            </button>
          )}
        </label>
        <div className="run-filter-row">
          <Select value={agentId} aria-label="Agent" onChange={(e) => setAgentId(e.target.value)}>
            <option value="">Every agent</option>
            {agentChoices.map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </Select>
          <Select value={roomId} aria-label="Room" onChange={(e) => setRoomId(e.target.value)}>
            <option value="">{rt('Every room')}</option>
            {rooms.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </Select>
          <Select
            value={preset}
            aria-label="When"
            onChange={(e) => setPreset(e.target.value as DatePreset)}
          >
            {DATE_PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </Select>
        </div>
        <div className="run-filter-row">
          <div className="run-chips" role="radiogroup" aria-label="Outcome">
            {OUTCOME_FILTERS.map((o) => (
              <button
                key={o.id}
                type="button"
                role="radio"
                aria-checked={outcome === o.id}
                className="run-chip"
                data-on={outcome === o.id ? 'true' : undefined}
                onClick={() => setOutcome(o.id)}
              >
                {o.label}
              </button>
            ))}
          </div>
          <label className="run-check">
            <input
              type="checkbox"
              checked={withFailures}
              onChange={(e) => setWithFailures(e.target.checked)}
            />
            <span>Had failed steps</span>
          </label>
        </div>
      </div>

      <div className="run-hist-list" onKeyDown={onListKey}>
        {rows.length === 0 && (
          <p className="run-empty">
            {loading
              ? 'Loading the history…'
              : filtered
                ? 'No turns match. Try fewer words or another filter.'
                : 'Nothing recorded yet. Turns show up here as agents work.'}
          </p>
        )}
        {days.map((day) => (
          <section key={day.label} className="run-day" aria-label={day.label}>
            <h3 className="run-day-label">{day.label}</h3>
            <ul>
              {day.rows.map((row) => {
                const Glyph = OUTCOME_ICON[row.outcome];
                const room = roomName(row.roomId);
                return (
                  <li key={`${row.agentId}:${row.turnId}`}>
                    <button
                      type="button"
                      className="run-hrow"
                      data-outcome={row.outcome}
                      onClick={() =>
                        openRunFromHistory({ agentId: row.agentId, turnId: row.turnId })
                      }
                    >
                      <span className="run-hmark" data-outcome={row.outcome} aria-hidden="true">
                        <Icon icon={Glyph} />
                      </span>
                      <span className="run-hmain">
                        <span className="run-htitle">{row.title}</span>
                        <span className="run-hmeta">
                          <span
                            className="run-hagent"
                            style={{ '--accent': colorOf(row) } as CSSProperties}
                          >
                            <span className="run-hdot" aria-hidden="true" />
                            {nameOf(row)}
                          </span>
                          {room && <span>{room}</span>}
                          <span>{clock(row.startedAt)}</span>
                          <span>{formatSpan(row.durationMs)}</span>
                          <span>
                            {row.toolCount} {row.toolCount === 1 ? 'step' : 'steps'}
                          </span>
                          {row.helperCount > 0 && (
                            <span>
                              {row.helperCount} {row.helperCount === 1 ? 'helper' : 'helpers'}
                            </span>
                          )}
                          {row.fileCount > 0 && (
                            <span>
                              {row.fileCount} {row.fileCount === 1 ? 'file' : 'files'} changed
                            </span>
                          )}
                          {row.failedCount > 0 && (
                            <span className="run-hbad">{row.failedCount} failed</span>
                          )}
                        </span>
                      </span>
                      <span className="run-hout" data-outcome={row.outcome}>
                        {outcomeText(row.outcome)}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>

      <footer className="run-hist-foot">
        <span className="run-quiet">
          {rows.length === 0
            ? ''
            : `${rows.length}${rows.length >= 200 ? '+' : ''} ${rows.length === 1 ? 'turn' : 'turns'}. `}
          Kept for 30 days on this computer, summaries only. Wrapped keeps the totals for All time.
        </span>
        {confirmClear ? (
          <span className="run-confirm">
            <span>Forget all of it?</span>
            <button
              type="button"
              className="danger compact"
              onClick={() => {
                setConfirmClear(false);
                void onClear().then(refresh);
              }}
            >
              Forget history
            </button>
            <button
              type="button"
              className="secondary compact"
              onClick={() => setConfirmClear(false)}
            >
              Keep it
            </button>
          </span>
        ) : (
          <span className="run-foot-actions">
            <button
              type="button"
              className="ghost compact hx-open"
              onClick={() =>
                openHistoryExport(
                  agentId !== ''
                    ? { scope: 'agent', agentId }
                    : { scope: 'project', roomId: roomId !== '' ? roomId : null },
                )
              }
              data-testid="history-export"
              disabled={rows.length === 0}
            >
              <Icon icon={Download} />
              Export…
            </button>
            <button type="button" className="ghost compact" onClick={() => setConfirmClear(true)}>
              Clear history…
            </button>
          </span>
        )}
      </footer>
    </div>
  );
}
