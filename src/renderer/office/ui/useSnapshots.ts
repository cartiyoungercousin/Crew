import { useEffect, useState } from 'react';
import type { SnapshotInfo } from '@shared/git';

export function useSnapshots(agentId: string, active: boolean): readonly SnapshotInfo[] {
  const [snapshots, setSnapshots] = useState<readonly SnapshotInfo[]>([]);
  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    let gotBroadcast = false;
    const off = window.crew.onSnapshotsChanged((change) => {
      if (cancelled || change.agentId !== agentId) return;
      gotBroadcast = true;
      setSnapshots(change.snapshots);
    });
    window.crew
      .listSnapshots(agentId)
      .then((list) => {
        if (!cancelled && !gotBroadcast) setSnapshots(list);
      })
      .catch(() => {
        if (!cancelled && !gotBroadcast) setSnapshots([]);
      });
    return () => {
      cancelled = true;
      off();
    };
  }, [agentId, active]);
  return snapshots;
}
