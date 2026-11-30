import { useMemo, useState } from 'react';
import { DoorOpen, X } from 'lucide-react';
import { MAX_RENDERED_PER_ROOM } from '@shared/agent';
import { agentNeedsApproval } from '@shared/overlay';
import { hallwaySessionIds } from '@shared/rooms';
import { Icon } from '../../../shared/theme/Icon';
import { tip } from '../../../shared/theme/TooltipHost';
import { useCurrentRoom, useUnclaimedFolders } from '../../../shared/roomStores';
import { useAgents } from '../../../shared/useAgents';
import { AgentSticker } from '../AgentSticker';
import { useOffice, useOfficeUi } from '../useOffice';
import { UnclaimedFolderRow } from './UnclaimedFolderRow';

interface Props {
  onSelect: (agentId: string) => void;
}

// How many faces stack on the chip.
const FACES = 3;

export function HallwayChip({ onSelect }: Props) {
  const office = useOffice();
  const agents = useAgents();
  const hallwayIds = useOfficeUi().hallway;
  const folders = useUnclaimedFolders();
  const current = useCurrentRoom();
  const [wantOpen, setWantOpen] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  const waiting = useMemo(
    () =>
      hallwayIds
        .map((id) => agents.find((a) => a.config.id === id))
        .filter((a): a is NonNullable<typeof a> => a !== undefined),
    [hallwayIds, agents],
  );
  const shownFolders = useMemo(() => folders.filter((f) => !f.dismissed), [folders]);
  const unclaimed = hallwaySessionIds(shownFolders);
  const total = waiting.length + unclaimed.length;
  const faces = [...waiting.map((a) => a.config.id), ...unclaimed].slice(0, FACES);
  const needing = [...waiting, ...agents.filter((a) => unclaimed.includes(a.config.id))].some((a) =>
    agentNeedsApproval(a),
  );

  // The list is open only while somebody waits; closing it forgets the last note
  const open = wantOpen && total > 0;
  const setOpen = (next: boolean | ((v: boolean) => boolean)) => {
    setNote(null);
    setWantOpen(next);
  };

  if (total === 0) {
    // the hallway emptied with the list open
    if (wantOpen) setWantOpen(false);
    return null;
  }

  const bringIn = (id: string) => {
    setNote(
      office.bringIn(id)
        ? null
        : 'Everybody in the room is working or waiting for you, so nobody can give up a seat yet.',
    );
  };

  return (
    <div className="hw" data-open={open}>
      <button
        type="button"
        className="hw-chip"
        data-needs={needing}
        aria-expanded={open}
        aria-label={`${total} in the hallway`}
        onClick={() => setOpen((v) => !v)}
        {...tip(
          `The room draws ${MAX_RENDERED_PER_ROOM} characters at most. Click to see who is waiting.`,
          { side: 'bottom' },
        )}
      >
        <Icon icon={DoorOpen} />
        <span className="hw-faces" aria-hidden="true">
          {faces.map((id) => (
            <AgentSticker key={id} agentId={id} size={22} />
          ))}
        </span>
        <span className="hw-label">+{total} in the hallway</span>
        {needing && <span className="hw-dot" aria-hidden="true" />}
      </button>

      {open && (
        <section className="hw-panel" aria-label="The hallway">
          <header className="hw-head">
            <strong>The hallway</strong>
            <button
              type="button"
              className="ghost icon-button compact"
              aria-label="Close the hallway"
              onClick={() => setOpen(false)}
              {...tip('Close')}
            >
              <Icon icon={X} />
            </button>
          </header>

          {waiting.length > 0 && (
            <div className="hw-section">
              <p className="hw-note">
                {current ? `${current.name} is full` : 'The room is full'}: every desk and lounge
                place is taken. Bring one in and the most idle agent steps out.
              </p>
              <ul className="hw-list">
                {waiting.map((agent) => (
                  <li key={agent.config.id} className="hw-row" data-state={agent.visual}>
                    <AgentSticker agentId={agent.config.id} size={28} />
                    <span className="hw-who">
                      <span className="hw-name">{agent.config.name}</span>
                      <span className="hw-status">{agent.label}</span>
                    </span>
                    <button
                      type="button"
                      className="secondary compact"
                      onClick={() => bringIn(agent.config.id)}
                    >
                      Bring in
                    </button>
                    <button
                      type="button"
                      className="ghost compact"
                      onClick={() => onSelect(agent.config.id)}
                    >
                      Open chat
                    </button>
                  </li>
                ))}
              </ul>
              {note && (
                <p className="hw-warn" role="status">
                  {note}
                </p>
              )}
            </div>
          )}

          {shownFolders.length > 0 && (
            <div className="hw-section">
              {shownFolders.map((folder) => (
                <div key={folder.key} className="hw-folder">
                  <UnclaimedFolderRow folder={folder} current={current} />
                  <ul className="hw-list">
                    {folder.agentIds.map((id) => {
                      const agent = agents.find((a) => a.config.id === id);
                      if (!agent) return null;
                      return (
                        <li key={id} className="hw-row" data-state={agent.visual}>
                          <AgentSticker agentId={id} size={28} />
                          <span className="hw-who">
                            <span className="hw-name">{agent.config.name}</span>
                            <span className="hw-status">{agent.label}</span>
                          </span>
                          {agentNeedsApproval(agent) && <span className="hw-bang">!</span>}
                          <button
                            type="button"
                            className="ghost compact"
                            onClick={() => onSelect(id)}
                          >
                            Open chat
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
