import { useState } from 'react';
import { rt } from '../../../shared/uiModeBoot';
import type { Room, UnclaimedFolder } from '@shared/rooms';
import { agentStore } from '../../../shared/agentStore';
import { useSetting } from '../../../shared/useSettings';
import { toggleDismissedFolder } from '@shared/rooms';
import { errorMessage } from '../format';
import { PathText } from '../PathText';

interface Props {
  folder: UnclaimedFolder;
  /** The room the office shows, or null when there is none: "Put in" needs one */
  current: Room | null;
}

export function UnclaimedFolderRow({ folder, current }: Props) {
  const [dismissed, setDismissed] = useSetting('rooms.dismissedFolders');
  const [busy, setBusy] = useState<'make' | 'put' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const names = folder.agentIds
    .map((id) => agentStore.getAgent(id)?.config.name)
    .filter((n): n is string => n !== undefined);
  const count = folder.agentIds.length;

  const make = async () => {
    setBusy('make');
    setError(null);
    try {
      const result = await window.crew.openFolderAsRoom(folder.folder);
      if (!result.ok) setError(result.error);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const put = async () => {
    if (!current) return;
    setBusy('put');
    setError(null);
    try {
      for (const id of folder.agentIds) {
        const result = await window.crew.moveAgentToRoom(id, current.id, {});
        if (!result.ok) {
          setError(result.error);
          break;
        }
      }
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div
      className="unc-row"
      data-dismissed={folder.dismissed}
      role="group"
      aria-label={rt(`Not in a room yet: ${folder.name}`)}
    >
      <div className="unc-text">
        <span className="unc-title">
          {rt('Not in a room yet:')} <PathText path={folder.folder} mode="short" />
        </span>
        <span className="unc-sub">
          {count === 1 ? '1 terminal session' : `${count} terminal sessions`}
          {names.length > 0 ? `: ${names.join(', ')}` : ''}
        </span>
      </div>
      <div className="unc-actions">
        <button
          type="button"
          className="compact"
          disabled={busy !== null}
          onClick={() => void make()}
        >
          {rt('Make a room for')} {folder.name}
        </button>
        {current && (
          <button
            type="button"
            className="secondary compact"
            disabled={busy !== null}
            onClick={() => void put()}
          >
            Put in {current.name}
          </button>
        )}
        <button
          type="button"
          className="ghost compact"
          disabled={busy !== null}
          onClick={() =>
            setDismissed(toggleDismissedFolder(dismissed, folder.folder, !folder.dismissed))
          }
        >
          {folder.dismissed ? 'Show in the hallway' : 'Dismiss'}
        </button>
      </div>
      {error && (
        <p className="unc-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
