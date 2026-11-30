import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { FolderOpen, MessageSquarePlus } from 'lucide-react';
import { recentRooms, recentStatusText, type RecentRoom } from '@shared/oneBox';
import type { CreateProjectResult } from '@shared/rooms';
import { Icon } from '../../../shared/theme/Icon';
import { useAgents } from '../../../shared/useAgents';
import { useAppState } from '../../../shared/useAppState';
import { getCurrentRoomId, useRooms } from '../../../shared/roomStores';
import { errorMessage } from '../format';
import { Presence } from '../Presence';
import { transitionToRoom } from '../rooms/roomSwitch';
import { useMaybeOffice } from '../useOffice';
import { OneBoxInput } from './OneBoxInput';
import { ProjectSheet } from './ProjectSheet';
import { closeStart, openStart, useStartOpen, type StartOpen } from './oneBoxState';

interface HostProps {
  // Create worked: the window plays the new room's welcome, then sends the sentence to the lead
  // (once).
  onCreated: (result: Extract<CreateProjectResult, { ok: true }>, sentence: string) => void;
  onSelectAgent: (agentId: string) => void;
}

function useStartHotkey(): void {
  const inHouse = useAppState()?.viewMode === 'house';
  useEffect(() => {
    if (inHouse) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        openStart();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [inHouse]);
}

export function StartHost({ onCreated, onSelectAgent }: HostProps) {
  const open = useStartOpen();
  useStartHotkey();
  return (
    <Presence show={open !== null} panel exit="--dur-base">
      {open !== null && (
        <StartPanel
          initial={open}
          onCreated={onCreated}
          onSelectAgent={onSelectAgent}
          onClose={closeStart}
        />
      )}
    </Presence>
  );
}

function StartPanel({
  initial,
  onCreated,
  onSelectAgent,
  onClose,
}: HostProps & { initial: StartOpen; onClose: () => void }) {
  const [phase, setPhase] = useState<StartOpen['phase']>(initial.phase);
  const [sentence, setSentence] = useState(initial.sentence);
  // Ask for the folder a project is offered in as the panel opens
  const [parent, setParent] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    window.crew.quickStart
      .defaultProjectParent()
      .then((folder) => !cancelled && setParent(folder))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  // Escape closes, from anywhere in the panel (the sheet's own Back is the other way out).
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      className="ob-backdrop"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="ob-panel"
        role="dialog"
        aria-modal="true"
        aria-label="Start a project"
        data-phase={phase}
      >
        {phase === 'type' ? (
          <TypePhase
            sentence={sentence}
            onSentence={setSentence}
            onSubmit={(s) => {
              setSentence(s);
              setPhase('sheet');
            }}
            onClose={onClose}
            onSelectAgent={onSelectAgent}
          />
        ) : (
          <ProjectSheet
            sentence={sentence}
            defaultParent={parent}
            onBack={() => setPhase('type')}
            onClose={onClose}
            onCreated={onCreated}
          />
        )}
      </div>
    </div>
  );
}

function TypePhase({
  sentence,
  onSentence,
  onSubmit,
  onClose,
  onSelectAgent,
}: {
  sentence: string;
  onSentence: (value: string) => void;
  onSubmit: (sentence: string) => void;
  onClose: () => void;
  onSelectAgent: (agentId: string) => void;
}) {
  const office = useMaybeOffice();
  const rooms = useRooms();
  const agents = useAgents();
  const recents = useMemo(() => recentRooms(rooms, agents), [rooms, agents]);
  // -1 is the box; 0.. the rooms below it (Arrow Down walks in, Enter opens)
  const [index, setIndex] = useState(-1);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const listRef = useRef<HTMLUListElement>(null);

  useEffect(() => {
    listRef.current
      ?.querySelector<HTMLElement>('[data-active="true"]')
      ?.scrollIntoView({ block: 'nearest' });
  }, [index]);

  const goTo = (recent: RecentRoom) => {
    onClose();
    if (recent.room.id !== getCurrentRoomId()) void transitionToRoom(office, recent.room.id);
    if (recent.agentId) onSelectAgent(recent.agentId);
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
      onClose();
      void transitionToRoom(office, result.room.id);
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const justAsk = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await window.crew.quickStart.ensureScratch(true);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      onClose();
      if (result.roomId !== getCurrentRoomId()) await transitionToRoom(office, result.roomId);
      onSelectAgent(result.agentId);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setIndex((i) => Math.min(recents.length - 1, i + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setIndex((i) => Math.max(-1, i - 1));
    } else if (e.key === 'Enter' && index >= 0 && recents[index]) {
      e.preventDefault();
      goTo(recents[index]!);
    }
  };

  return (
    <div className="ob-type">
      <OneBoxInput
        variant="hero"
        autoFocus
        value={sentence}
        onChange={(v) => {
          onSentence(v);
          setIndex(-1);
        }}
        onSubmit={onSubmit}
        onKeyDown={onKeyDown}
      />
      <p className="ob-sub">
        Press Enter to set it up. You check the details before anything is made.
      </p>

      <div className="ob-actions-row">
        <button type="button" className="secondary compact" onClick={() => void openFolder()}>
          <Icon icon={FolderOpen} />
          Open existing folder…
        </button>
        <button
          type="button"
          className="secondary compact"
          onClick={() => void justAsk()}
          disabled={busy}
        >
          <Icon icon={MessageSquarePlus} />
          Just ask
        </button>
        <span className="ob-just-note">No project folder.</span>
      </div>
      {error && (
        <p className="ob-error" role="alert">
          {error}
        </p>
      )}

      {recents.length > 0 && (
        <section className="ob-recents" aria-label="Continue where you left off">
          <h3 className="ob-recents-title">Continue where you left off</h3>
          <ul className="ob-recents-list" ref={listRef}>
            {recents.map((r, i) => (
              <li key={r.room.id}>
                <button
                  type="button"
                  className="ob-recent"
                  data-active={i === index}
                  data-status={r.status}
                  onClick={() => goTo(r)}
                >
                  <span className="ob-recent-main">
                    <span className="ob-recent-name">{r.room.name}</span>
                    <span className="ob-recent-task">{r.task !== '' ? r.task : 'No task yet'}</span>
                  </span>
                  <span className="ob-recent-status">
                    <span className="ob-recent-dot" aria-hidden="true" />
                    {recentStatusText(r.status)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
