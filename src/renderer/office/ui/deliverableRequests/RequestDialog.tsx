import { useMemo, useState, type CSSProperties } from 'react';
import { UserPlus } from 'lucide-react';
import { agentsInRoom } from '@shared/rooms';
import {
  REQUEST_INFO,
  REQUEST_TYPES,
  MAX_FILE_NAME,
  MAX_WHAT,
  type RequestType,
} from '@shared/deliverableRequests/types';
import {
  cleanFileName,
  dueProblem,
  dayWords,
  duePresets,
  fromInputValue,
  suggestFileName,
  toInputValue,
} from '@shared/deliverableRequests/model';
import { Icon } from '../../../shared/theme/Icon';
import { useCurrentRoomId, useRooms } from '../../../shared/roomStores';
import { useOwnAgents } from '../../../shared/useAgents';
import { queueStore, useQueue, waitingCount } from '../../../shared/queueStore';
import { ErrorNote } from '../ErrorNote';
import { Modal } from '../Modal';
import { openNewAgent } from '../newAgentState';
import { Presence } from '../Presence';
import { Select } from '../Select';
import { useNow } from '../screens/useNow';
import { composerMode } from '../queue/queueText';
import { showRequested } from '../deliverables/deliverablesState';
import { TYPE_ICON } from './typeIcons';
import { closeRequestDialog, useRequestDialogOpen } from './requestDialogState';
import { submitRequest } from './requestActions';

const ANY_AGENT = '__any__';
type DueChoice = 'none' | 'today' | 'tomorrow' | 'two-days' | 'custom';

export function RequestDialogHost() {
  const open = useRequestDialogOpen();
  return (
    <Presence show={open} panel>
      {open && <RequestDialog />}
    </Presence>
  );
}

function RequestDialog() {
  const now = useNow(30_000);
  useQueue();
  const rooms = useRooms();
  const roomId = useCurrentRoomId();
  const own = useOwnAgents();
  const agents = useMemo(() => agentsInRoom(own, rooms, roomId), [own, rooms, roomId]);

  const [type, setType] = useState<RequestType>('report');
  const [what, setWhat] = useState('');
  const [name, setName] = useState('');
  const [who, setWho] = useState<string>(
    agents.length > 1 ? ANY_AGENT : (agents[0]?.config.id ?? ''),
  );
  const [dueChoice, setDueChoice] = useState<DueChoice>('none');
  const [custom, setCustom] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const presets = duePresets(now);
  const dueAt: number | null = (() => {
    if (dueChoice === 'none') return null;
    if (dueChoice === 'custom') return fromInputValue(custom);
    return presets.find((p) => p.id === dueChoice)?.at ?? null;
  })();

  const agentIsFree = (id: string): boolean => {
    const agent = agents.find((a) => a.config.id === id);
    if (!agent) return false;
    const view = queueStore.get().agents.find((a) => a.agentId === id) ?? null;
    return composerMode(agent.busy, waitingCount(view)) === 'send';
  };
  // "Any free agent": the first that is not busy, else the first (the request then takes its place
  // in line)
  const chosenId =
    who === ANY_AGENT
      ? ((agents.find((a) => agentIsFree(a.config.id)) ?? agents[0])?.config.id ?? '')
      : who;
  const chosen = agents.find((a) => a.config.id === chosenId) ?? null;

  const fileProblem = name.trim() !== '' && cleanFileName(name, type) === null;
  const dueNote =
    dueChoice === 'custom' && dueAt === null
      ? 'Pick a date and time.'
      : dueAt !== null
        ? dueProblem(dueAt, now)
        : null;
  const ready = what.trim() !== '' && chosen !== null && !fileProblem && dueNote === null && !busy;

  const send = async () => {
    if (!ready || !chosen) return;
    setBusy(true);
    setError(null);
    const failure = await submitRequest(
      { agentId: chosen.config.id, type, what: what.trim(), fileName: name, dueAt },
      chosen,
    );
    setBusy(false);
    if (failure !== null) {
      setError(failure);
      return;
    }
    closeRequestDialog();
    showRequested();
  };

  const suggestion = suggestFileName(what, type);
  const queued = chosen !== null && !agentIsFree(chosen.config.id);

  return (
    <Modal
      title="Request a deliverable"
      subtitle="Ask an agent for a specific file. It shows up here when it is done."
      onClose={closeRequestDialog}
      busy={busy}
      className="dr-dialog"
      onSubmit={(e) => {
        e.preventDefault();
        void send();
      }}
      footer={
        <>
          <button type="button" className="secondary" onClick={closeRequestDialog} disabled={busy}>
            Never mind
          </button>
          <button type="submit" disabled={!ready} data-testid="dr-send">
            {busy ? 'Sending…' : 'Send request'}
          </button>
        </>
      }
    >
      <div className="field">
        <span className="field-label" id="dr-type-label">
          What kind of file
        </span>
        <div className="dr-types" role="radiogroup" aria-labelledby="dr-type-label">
          {REQUEST_TYPES.map((t) => (
            <button
              key={t}
              type="button"
              role="radio"
              aria-checked={type === t}
              className="dv-kind-chip dr-type"
              data-on={type === t ? 'true' : undefined}
              data-testid={`dr-type-${t}`}
              onClick={() => setType(t)}
            >
              <Icon icon={TYPE_ICON[t]} />
              {REQUEST_INFO[t].label}
            </button>
          ))}
        </div>
      </div>

      <label className="field">
        <span className="field-label">What should it cover?</span>
        <textarea
          value={what}
          maxLength={MAX_WHAT}
          rows={3}
          autoFocus
          placeholder="For example: how last week's signups compare with the week before, in plain words"
          onChange={(e) => setWhat(e.target.value)}
          data-testid="dr-what"
        />
      </label>

      <label className="field">
        <span className="field-label">File name (optional)</span>
        <input
          type="text"
          value={name}
          maxLength={MAX_FILE_NAME * 2}
          placeholder={suggestion}
          aria-invalid={fileProblem || undefined}
          onChange={(e) => setName(e.target.value)}
          data-testid="dr-name"
        />
        <span className="field-hint" data-tone={fileProblem ? 'error' : undefined}>
          {fileProblem
            ? 'Use a plain name, like q3-summary.md.'
            : `Saved in a deliverables folder next to the agent's work. ${REQUEST_INFO[type].defaultExt ? `Usually .${REQUEST_INFO[type].defaultExt}.` : ''}`}
        </span>
      </label>

      <div className="field">
        <span className="field-label">Assign to</span>
        {agents.length === 0 ? (
          <p className="dr-none">
            No agent here yet.{' '}
            <button
              type="button"
              className="ghost compact"
              onClick={() => {
                closeRequestDialog();
                openNewAgent();
              }}
            >
              <Icon icon={UserPlus} />
              Hire an agent
            </button>
          </p>
        ) : (
          <div className="dr-who">
            <Select
              value={who}
              aria-label="Assign to"
              onChange={(e) => setWho(e.target.value)}
              data-testid="dr-who"
            >
              {agents.length > 1 && <option value={ANY_AGENT}>Any free agent</option>}
              {agents.map((a) => (
                <option key={a.config.id} value={a.config.id}>
                  {a.config.name} ({a.config.role}){agentIsFree(a.config.id) ? '' : ', busy'}
                </option>
              ))}
            </Select>
            <button
              type="button"
              className="ghost compact"
              onClick={() => {
                closeRequestDialog();
                openNewAgent();
              }}
            >
              <Icon icon={UserPlus} />
              Hire a new agent
            </button>
          </div>
        )}
      </div>

      <div className="field">
        <span className="field-label" id="dr-due-label">
          Due
        </span>
        <div className="dr-due" role="radiogroup" aria-labelledby="dr-due-label">
          {(
            [
              ['none', 'No date'],
              ...presets.map((p) => [p.id, p.label] as const),
              ['custom', 'Pick a time'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={dueChoice === id}
              className="dv-kind-chip"
              data-on={dueChoice === id ? 'true' : undefined}
              onClick={() => {
                setDueChoice(id);
                if (id === 'custom' && custom === '') {
                  setCustom(toInputValue(presets.at(-1)?.at ?? now));
                }
              }}
            >
              {label}
            </button>
          ))}
        </div>
        {dueChoice === 'custom' && (
          <input
            type="datetime-local"
            className="dr-when"
            value={custom}
            aria-label="Due date and time"
            onChange={(e) => setCustom(e.target.value)}
          />
        )}
        {(dueNote !== null || dueAt !== null) && (
          <span className="field-hint" data-tone={dueNote ? 'error' : undefined}>
            {dueNote ?? `Due ${dayWords(dueAt!, now)}.`}
          </span>
        )}
      </div>

      {chosen && (
        <p
          className="dr-cost"
          data-testid="dr-cost"
          style={{ '--accent': chosen.config.color } as CSSProperties}
        >
          This sends <strong>{chosen.config.name}</strong> one message. Nothing starts until you
          press Send request.
          {queued && (
            <span className="muted"> {chosen.config.name} is busy, so it waits in line.</span>
          )}
        </p>
      )}
      {error && <ErrorNote error={error} {...(chosen ? { agent: chosen.config.name } : {})} />}
    </Modal>
  );
}
