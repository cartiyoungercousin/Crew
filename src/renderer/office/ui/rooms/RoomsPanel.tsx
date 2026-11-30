import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { rt } from '../../../shared/uiModeBoot';
import { Armchair, FolderOpen, Pencil, Plus, Trash2, X } from 'lucide-react';
import { filterRooms, type RoomSummary } from '@shared/rooms';
import { countSplitText } from '@shared/helperAgents';
import { shortWorkspace } from '@shared/paths';
import { Icon } from '../../../shared/theme/Icon';
import { tip } from '../../../shared/theme/TooltipHost';
import {
  useCurrentRoom,
  useCurrentRoomId,
  useRoomSummaries,
  useUnclaimedFolders,
} from '../../../shared/roomStores';
import { errorMessage } from '../format';
import { Presence } from '../Presence';
import { closeScreen, openScreen, useScreen } from '../screens/screenState';
import { useMaybeOffice } from '../useOffice';
import { OneBoxInput } from '../onebox/OneBoxInput';
import { openStart } from '../onebox/oneBoxState';
import { transitionToRoom } from './roomSwitch';
import { UnclaimedFolderRow } from './UnclaimedFolderRow';
import { RefreshChatsButton } from './RefreshChatsButton';
import { CLOUD_HINT, withRemovedFolder } from '@shared/connectChats';
import { settingsStore } from '../../../shared/settingsStore';
import { BackLink } from '../nav/BackLink';
import './roomGoal.css';

export function RoomsPanel() {
  const screen = useScreen();
  const open = screen.open === 'rooms';
  return (
    <Presence show={open} exit="--dur-base" panel>
      {open && <PanelBody key={screen.openCount} />}
    </Presence>
  );
}

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

function PanelBody() {
  const office = useMaybeOffice();
  const summaries = useRoomSummaries();
  const currentId = useCurrentRoomId();
  const current = useCurrentRoom();
  const unclaimed = useUnclaimedFolders();
  const [query, setQuery] = useState('');
  const [idea, setIdea] = useState('');
  const [index, setIndex] = useState(0);
  const [editing, setEditing] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => searchRef.current?.focus(), []);

  const shown = useMemo(() => {
    const byId = new Map(summaries.map((s) => [s.room.id, s]));
    return filterRooms(
      summaries.map((s) => s.room),
      query,
    ).map((r) => byId.get(r.id)!);
  }, [summaries, query]);

  const go = (summary: RoomSummary) => {
    closeScreen();
    if (summary.room.id !== currentId) void transitionToRoom(office, summary.room.id);
  };

  const onKey = (e: KeyboardEvent) => {
    if (editing !== null) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setIndex((i) => Math.min(shown.length - 1, i + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setIndex((i) => Math.max(0, i - 1));
    } else if (e.key === 'Enter' && e.target === searchRef.current && shown[index]) {
      // only from the search box: Enter on a button in the panel (trash, Keep, New project...) is
      // that button's own
      e.preventDefault();
      go(shown[index]!);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      closeScreen();
    }
  };

  const openFolder = async () => {
    setError(null);
    try {
      const picked = await window.crew.pickFolder('project');
      if (!picked) return;
      const result = await window.crew.openFolderAsRoom(picked);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      closeScreen();
      void transitionToRoom(office, result.room.id);
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const rename = async (id: string, value: string) => {
    setEditing(null);
    const name = value.trim();
    if (name === '') return;
    const result = await window.crew.renameRoom(id, name);
    if (!result.ok) setError(result.error);
  };

  const remove = async (id: string) => {
    setRemoving(null);
    const folder = summaries.find((s) => s.room.id === id)?.room.folder;
    const result = await window.crew.removeRoom(id);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    // remembered, so "add a room automatically" never brings this one back
    if (folder) {
      void settingsStore.set(
        'rooms.removedFolders',
        withRemovedFolder(settingsStore.get('rooms.removedFolders'), folder),
      );
    }
  };

  return (
    <aside className="rm-panel" aria-label={rt('Rooms')} onKeyDown={onKey}>
      <header className="rm-head">
        <BackLink panel />
        <strong className="rm-title">{rt('Rooms')}</strong>
        <button
          type="button"
          className="ghost icon-button compact"
          onClick={closeScreen}
          aria-label={rt('Close rooms')}
          {...tip('Close')}
        >
          <Icon icon={X} />
        </button>
      </header>

      <div className="rm-onebox">
        <OneBoxInput
          value={idea}
          onChange={setIdea}
          onSubmit={(sentence) => {
            closeScreen();
            openStart({ sentence, phase: 'sheet' });
          }}
        />
      </div>

      <div className="rm-search-row">
        <input
          ref={searchRef}
          type="search"
          className="rm-search"
          value={query}
          placeholder={rt('Find a room')}
          aria-label={rt('Find a room')}
          onChange={(e) => {
            setQuery(e.target.value);
            setIndex(0);
          }}
        />
      </div>

      <ul className="rm-list">
        {summaries.length === 0 && (
          <li className="rm-empty">{rt('No rooms yet. Start a project to make the first one.')}</li>
        )}
        {summaries.length > 0 && shown.length === 0 && (
          <li className="rm-empty">{rt('No room matches.')}</li>
        )}
        {shown.map((summary, i) => {
          const { room } = summary;
          const here = room.id === currentId;
          return (
            <li
              key={room.id}
              className="rm-card"
              data-current={here}
              data-active={i === index}
              onMouseEnter={() => setIndex(i)}
            >
              {editing === room.id ? (
                <RenameField
                  initial={room.name}
                  onDone={(value) => void rename(room.id, value)}
                  onCancel={() => setEditing(null)}
                />
              ) : (
                <button type="button" className="rm-card-main" onClick={() => go(summary)}>
                  <span className="rm-name">{room.name}</span>
                  <span className="rm-folder" {...tip(room.folder, { side: 'right' })}>
                    {shortWorkspace(room.folder)}
                  </span>
                  {room.goal && (
                    <span className="rg-lobby-goal" {...tip(room.goal, { side: 'right' })}>
                      Goal: {room.goal}
                    </span>
                  )}
                </button>
              )}
              <span className="rm-meta">
                {summary.needsYou > 0 && (
                  <span
                    className="rm-needs"
                    data-here={here}
                    {...tip(`${plural(summary.needsYou, 'agent needs', 'agents need')} you`, {
                      side: 'left',
                    })}
                  >
                    {summary.needsYou} {summary.needsYou === 1 ? 'needs you' : 'need you'}
                  </span>
                )}
                {summary.working > 0 && (
                  <span
                    className="rm-working"
                    {...tip(`${plural(summary.working, 'agent is', 'agents are')} working`, {
                      side: 'left',
                    })}
                  >
                    <span className="rm-working-dot" aria-hidden="true" />
                    {summary.working} working
                  </span>
                )}
                <span className="rm-count">
                  {here ? 'Here · ' : ''}
                  {countSplitText(summary.leads, summary.helpers)}
                </span>
              </span>
              <span className="rm-tools">
                <button
                  type="button"
                  className="ghost icon-button compact"
                  aria-label={`Customize ${room.name}`}
                  data-testid="room-customize"
                  onClick={() => {
                    closeScreen();
                    if (here) openScreen('roomStyle');
                    else void transitionToRoom(office, room.id).then(() => openScreen('roomStyle'));
                  }}
                  {...tip('Customize room: level it up and dress it')}
                >
                  <Icon icon={Armchair} />
                </button>
                <button
                  type="button"
                  className="ghost icon-button compact"
                  aria-label={`Rename ${room.name}`}
                  onClick={() => setEditing(room.id)}
                  {...tip('Rename')}
                >
                  <Icon icon={Pencil} />
                </button>
                <button
                  type="button"
                  className="ghost icon-button compact"
                  aria-label={`Remove ${room.name}`}
                  disabled={summary.agents > 0}
                  onClick={() => setRemoving(room.id)}
                  {...tip(
                    summary.agents > 0
                      ? 'Remove its agents first'
                      : rt('Remove this room (the folder stays)'),
                  )}
                >
                  <Icon icon={Trash2} />
                </button>
              </span>
              {removing === room.id && (
                <div className="rm-confirm" role="alertdialog" aria-label={`Remove ${room.name}`}>
                  <span>{rt('Remove the room? Its folder and files stay where they are.')}</span>
                  <span className="rm-confirm-actions">
                    <button
                      type="button"
                      className="danger compact"
                      onClick={() => void remove(room.id)}
                    >
                      {rt('Remove room')}
                    </button>
                    <button
                      type="button"
                      className="secondary compact"
                      onClick={() => setRemoving(null)}
                    >
                      Keep
                    </button>
                  </span>
                </div>
              )}
            </li>
          );
        })}
      </ul>

      {unclaimed.length > 0 && (
        <div className="rm-unclaimed" aria-label={rt('Terminal sessions not in a room yet')}>
          {unclaimed.map((folder) => (
            <UnclaimedFolderRow key={folder.key} folder={folder} current={current} />
          ))}
        </div>
      )}

      <p className="rm-cloud-hint" data-testid="cloud-hint">
        {unclaimed.length === 0 ? 'Started a chat and do not see it? ' : ''}
        {CLOUD_HINT}
      </p>

      {error && (
        <p className="rm-error" role="alert">
          {error}
        </p>
      )}

      <footer className="rm-actions">
        <button
          type="button"
          className="rm-new"
          onClick={() => {
            closeScreen();
            openStart();
          }}
        >
          <Icon icon={Plus} />
          New project
        </button>
        <button type="button" className="secondary" onClick={() => void openFolder()}>
          <Icon icon={FolderOpen} />
          Open existing folder
        </button>
        <RefreshChatsButton variant="text" />
      </footer>
    </aside>
  );
}

function RenameField({
  initial,
  onDone,
  onCancel,
}: {
  initial: string;
  onDone: (value: string) => void;
  onCancel: () => void;
}) {
  const [value, setValue] = useState(initial);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);
  return (
    <input
      ref={ref}
      className="rm-rename"
      value={value}
      maxLength={60}
      aria-label={rt('Room name')}
      onChange={(e) => setValue(e.target.value)}
      onBlur={() => onDone(value)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') onDone(value);
        else if (e.key === 'Escape') onCancel();
      }}
    />
  );
}
