import { useEffect, useMemo, useRef, useState } from 'react';
import { Plus } from 'lucide-react';
import { arrivedKeys, chipLabel, newChatChips } from '@shared/connectChats';
import { Icon } from '../../../shared/theme/Icon';
import { tip } from '../../../shared/theme/TooltipHost';
import { rt } from '../../../shared/uiModeBoot';
import { useUnclaimedFolders } from '../../../shared/roomStores';
import { errorMessage } from '../format';
import { toggleScreen } from '../screens/screenState';

const SETTLE_MS = 4000;
const GLOW_MS = 4500;

interface Props {
  /** A room was made for the folder: go there (the same walk as clicking its tab) */
  onOpened: (roomId: string) => void;
}

export function NewChatChips({ onOpened }: Props) {
  const unclaimed = useUnclaimedFolders();
  const { chips, more } = useMemo(() => newChatChips(unclaimed), [unclaimed]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [glowing, setGlowing] = useState<readonly string[]>([]);
  const seen = useRef<Set<string>>(new Set());
  // set in the first effect (render must stay pure); that effect runs before the arrival effect
  // below
  const mountedAt = useRef(0);
  const alive = useRef(true);
  useEffect(() => {
    if (mountedAt.current === 0) mountedAt.current = Date.now();
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  // keyed on a string, so it only runs when the set of folders changes (not on every render)
  const keyList = unclaimed
    .filter((f) => !f.dismissed)
    .map((f) => f.key)
    .join('\n');
  useEffect(() => {
    const current = keyList === '' ? [] : keyList.split('\n');
    const fresh = arrivedKeys(seen.current, current.map((key) => ({ key })));
    for (const k of current) seen.current.add(k);
    if (fresh.length === 0 || Date.now() - mountedAt.current < SETTLE_MS) return;
    setGlowing((g) => [...g, ...fresh]);
    window.setTimeout(() => {
      if (alive.current) setGlowing((g) => g.filter((k) => !fresh.includes(k)));
    }, GLOW_MS);
  }, [keyList]);

  if (chips.length === 0) return null;

  const make = async (key: string, folder: string) => {
    setBusy(key);
    setError(null);
    try {
      const result = await window.crew.openFolderAsRoom(folder);
      if (result.ok) onOpened(result.room.id);
      else setError(result.error);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      {chips.map((folder) => {
        const label = chipLabel(folder);
        return (
          <button
            key={folder.key}
            type="button"
            className="rt-tab rt-chat"
            data-testid="new-chat-chip"
            data-folder={folder.name}
            data-arrived={glowing.includes(folder.key)}
            disabled={busy !== null}
            aria-label={rt(`New chat in ${folder.name}: add a room for it`)}
            onClick={() => void make(folder.key, folder.folder)}
            {...tip(
              rt(`${label}. Not in a room yet. Click to add a room for ${folder.folder}.`),
              { side: 'bottom' },
            )}
          >
            <span className="rt-name">{folder.name}</span>
            <span className="rt-meta">
              <span className="rt-count" aria-hidden="true">
                {folder.agentIds.length}
              </span>
              <Icon icon={Plus} />
            </span>
          </button>
        );
      })}
      {more > 0 && (
        <button
          type="button"
          className="rt-tab rt-chat rt-more"
          data-testid="new-chat-more"
          onClick={() => toggleScreen('rooms')}
          {...tip('More new chats are waiting in the list', { side: 'bottom' })}
        >
          +{more}
        </button>
      )}
      {error && (
        <span className="rt-chat-error" role="alert">
          {error}
        </span>
      )}
    </>
  );
}
