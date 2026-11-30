import { useCallback, useState } from 'react';
import { folderName } from '@shared/rooms';
import { errorMessage } from '../format';
import type { Connected } from './ConnectWork';

export function useOpenFolder(onOpened: (connected: Connected) => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const openPath = useCallback(
    async (path: string) => {
      setBusy(true);
      setError(null);
      try {
        const result = await window.crew.openFolderAsRoom(path);
        if (result.ok) onOpened({ roomIds: [result.room.id], names: [folderName(path)] });
        else setError(result.error);
      } catch (e) {
        setError(errorMessage(e));
      } finally {
        setBusy(false);
      }
    },
    [onOpened],
  );

  const pick = useCallback(async () => {
    setError(null);
    try {
      const picked = await window.crew.pickFolder('project');
      if (picked) await openPath(picked);
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [openPath]);

  return { busy, error, pick, openPath };
}
