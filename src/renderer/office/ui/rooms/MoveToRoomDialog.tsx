import { useMemo, useState, type FormEvent } from 'react';
import { rt } from '../../../shared/uiModeBoot';
import { MAX_AGENTS_PER_ROOM, type AgentState } from '@shared/agent';
import { moveOptions } from '@shared/rooms';
import { transitionToRoom } from './roomSwitch';
import { useRooms } from '../../../shared/roomStores';
import { useAgents } from '../../../shared/useAgents';
import { ErrorNote } from '../ErrorNote';
import { errorMessage } from '../format';
import { Modal } from '../Modal';
import { PathText } from '../PathText';
import { useMaybeOffice } from '../useOffice';

export function MoveToRoomDialog({ agent, onClose }: { agent: AgentState; onClose: () => void }) {
  const office = useMaybeOffice();
  const rooms = useRooms();
  const agents = useAgents();
  const options = useMemo(() => moveOptions(agent, rooms, agents), [agent, rooms, agents]);
  const [picked, setPicked] = useState<string | null>(
    () => options.find((o) => !o.full)?.room.id ?? null,
  );
  const [useFolder, setUseFolder] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ roomId: string; roomName: string; warning?: string } | null>(
    null,
  );

  const chosen = options.find((o) => o.room.id === picked) ?? null;
  const differs = chosen !== null && !chosen.sameFolder;
  const name = agent.config.name;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!chosen || chosen.full || busy) return;
    setBusy(true);
    setError(null);
    try {
      // The agent gets up and walks to the door first; the move itself follows (a refusal sends it
      // back to its desk)
      await office?.walkOutOfDoor(agent.config.id, chosen.room.id);
      const result = await window.crew.moveAgentToRoom(agent.config.id, chosen.room.id, {
        useRoomFolder: differs && useFolder,
      });
      if (!result.ok) {
        office?.returnToDesk(agent.config.id);
        setError(result.error);
        return;
      }
      office?.markArriving(agent.config.id);
      setDone({
        roomId: chosen.room.id,
        roomName: chosen.room.name,
        ...(result.warning ? { warning: result.warning } : {}),
      });
    } catch (err) {
      office?.returnToDesk(agent.config.id);
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  if (done) {
    return (
      <Modal
        title={`${name} moved`}
        subtitle={
          office
            ? `${name} walked out of the door and is now in ${done.roomName}.`
            : rt(`${name} is now in the room ${done.roomName}.`)
        }
        onClose={onClose}
        footer={
          <>
            <button
              type="button"
              className="secondary"
              onClick={() => {
                onClose();
                void transitionToRoom(office, done.roomId);
              }}
            >
              Go to {done.roomName}
            </button>
            <button type="button" onClick={onClose}>
              Done
            </button>
          </>
        }
      >
        {done.warning && (
          <p className="workspace-warning" role="note">
            {done.warning}
          </p>
        )}
      </Modal>
    );
  }

  return (
    <Modal
      title={rt(`Move ${name} to a room`)}
      subtitle={rt('Only the room changes. Nothing is started, and no file moves.')}
      onClose={onClose}
      busy={busy}
      // while the agent walks out the dialog steps aside, so the user sees the walk
      {...(busy ? { className: 'move-walking' } : {})}
      onSubmit={(e) => void submit(e)}
      footer={
        <>
          <button type="button" className="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="submit" disabled={!chosen || chosen.full || busy}>
            {busy ? 'Walking out…' : `Move ${name}`}
          </button>
        </>
      }
    >
      {options.length === 0 ? (
        <p className="muted small">
          {rt('There is no other room yet. Start a new project to make one.')}
        </p>
      ) : (
        <div className="move-rooms" role="radiogroup" aria-label={rt('Rooms')}>
          {options.map((o) => (
            <label
              key={o.room.id}
              className="move-room"
              data-picked={o.room.id === picked}
              data-full={o.full}
            >
              <input
                type="radio"
                name="room"
                checked={o.room.id === picked}
                disabled={o.full || busy}
                onChange={() => setPicked(o.room.id)}
              />
              <span className="move-room-name">{o.room.name}</span>
              <span className="muted small">
                {o.full
                  ? `full (${MAX_AGENTS_PER_ROOM} agents)`
                  : `${o.agents} ${o.agents === 1 ? 'agent' : 'agents'}`}
              </span>
              <PathText path={o.room.folder} mode="short" />
            </label>
          ))}
        </div>
      )}
      {differs && chosen && (
        <div className="move-folder" role="note">
          <p>
            {name} works in <PathText path={agent.config.workspacePath} mode="short" />, not in{' '}
            {chosen.room.name}’s folder. It keeps working there unless you pick the room’s folder.
          </p>
          <label className="switch-row">
            <span>
              <strong>Work in {chosen.room.name}’s folder</strong>
              <span className="muted small">
                Its next message starts a fresh session there. Its isolated copy, if it has one,
                stays on disk.
              </span>
            </span>
            <input
              type="checkbox"
              className="switch"
              role="switch"
              checked={useFolder}
              disabled={busy}
              onChange={(e) => setUseFolder(e.target.checked)}
            />
          </label>
        </div>
      )}
      {error && <ErrorNote error={error} agent={name} />}
    </Modal>
  );
}
