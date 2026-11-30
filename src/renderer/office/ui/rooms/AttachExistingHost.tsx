// "Attach Crew to a project that already has Claude Code sessions"

import { useCallback, useEffect, useMemo, useState } from 'react';
import { DEFAULT_DISCOVERY_MODE, type ExternalDiscoverySummary } from '@shared/external';
import { toggleDismissedFolder } from '@shared/rooms';
import { useAgents } from '../../../shared/useAgents';
import { useCurrentRoom, useCurrentRoomId, useRooms } from '../../../shared/roomStores';
import { settingsStore } from '../../../shared/settingsStore';
import { useSettings } from '../../../shared/useSettings';
import { errorMessage } from '../format';
import { Presence } from '../Presence';
import { HooksPreviewDialog } from './HooksPreviewDialog';
import { attachCard, attachHint, transcriptOnlyIn } from './attachExisting';
import './attachExisting.css';

const POLL_MS = 15_000;
const NONE: ExternalDiscoverySummary = {
  mode: DEFAULT_DISCOVERY_MODE,
  hooksInstalled: false,
  folders: [],
};

export function AttachExistingHost({ hintHidden = false }: { hintHidden?: boolean } = {}) {
  const settings = useSettings();
  const room = useCurrentRoom();
  const roomId = useCurrentRoomId();
  const rooms = useRooms();
  const agents = useAgents();
  const [summary, setSummary] = useState<ExternalDiscoverySummary>(NONE);
  const [dialog, setDialog] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mode = settings['external.discoverTranscripts'];
  const dismissed = settings['external.attachDismissedFolders'];

  const load = useCallback(async () => {
    try {
      setSummary(await window.crew.externalDiscovery());
    } catch {
      // the main process is busy or starting: the next poll tries again
    }
  }, []);
  useEffect(() => {
    let cancelled = false;
    const poll = () =>
      window.crew
        .externalDiscovery()
        .then((next) => {
          if (!cancelled) setSummary(next);
        })
        .catch(() => undefined);
    void poll();
    const timer = window.setInterval(() => void poll(), POLL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [roomId, mode]);

  const card = useMemo(() => attachCard(summary, room, dismissed), [summary, room, dismissed]);
  const seenOnly = useMemo(() => transcriptOnlyIn(agents, rooms, roomId), [agents, rooms, roomId]);
  const hint = useMemo(() => attachHint({ ...summary, mode }, seenOnly), [summary, mode, seenOnly]);

  const show = async () => {
    setError(null);
    try {
      await settingsStore.set('external.discoverTranscripts', 'on');
      if (card?.needsHooks) setDialog(true);
      await load();
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const notNow = async () => {
    if (!card) return;
    try {
      await settingsStore.set(
        'external.attachDismissedFolders',
        toggleDismissedFolder(dismissed, card.folder, true),
      );
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  return (
    <>
      <Presence show={card !== null}>
        {card && (
          <aside
            className="attach-existing"
            role="region"
            aria-label="Claude Code sessions found"
            data-testid="attach-card"
          >
            <h2>{card.title}</h2>
            {card.names && <p className="attach-names">{card.names}</p>}
            <p>{card.body}</p>
            {error && (
              <p className="error-text" role="alert">
                {error}
              </p>
            )}
            <div className="attach-actions">
              <button
                type="button"
                className="secondary compact"
                onClick={() => void notNow()}
                data-testid="attach-not-now"
              >
                Not now
              </button>
              <button
                type="button"
                className="compact"
                onClick={() => void show()}
                data-testid="attach-show"
              >
                Show them in Crew
              </button>
            </div>
          </aside>
        )}
      </Presence>
      <Presence show={!card && hint !== null && !hintHidden}>
        {!card && hint && !hintHidden && (
          <aside className="attach-hint" role="note" data-testid="attach-hint">
            <span>{hint.text}</span>
            <button
              type="button"
              className="link"
              onClick={() => setDialog(true)}
              data-testid="attach-hint-setup"
            >
              Set up hooks…
            </button>
          </aside>
        )}
      </Presence>
      <Presence show={dialog}>
        {dialog && (
          <HooksPreviewDialog
            onClose={() => {
              setDialog(false);
              void load();
            }}
          />
        )}
      </Presence>
    </>
  );
}
