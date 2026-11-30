// Which project a turn belongs to, for the per-project figures

import { useMemo } from 'react';
import type { ModTurn } from '@shared/dashModules/turns';
import { SESSIONS_KEY } from '@shared/tokenStats';
import { useRooms } from '../../../../../shared/roomStores';
import { useProjectsLive } from './live';

export interface ProjectOf {
  id: (t: ModTurn) => string;
  name: (id: string) => string;
}

export function useProjectOf(): ProjectOf {
  const projects = useProjectsLive();
  const rooms = useRooms();
  return useMemo(() => {
    const byAgent = new Map<string, string>();
    for (const p of projects) for (const a of p.agentIds) byAgent.set(a, p.id);
    const known = new Map<string, string>(rooms.map((r) => [r.id, r.name]));
    for (const p of projects) known.set(p.id, p.name);
    return {
      id: (t) => {
        const live = byAgent.get(t.agentId);
        if (live !== undefined) return live;
        if (t.roomId !== null && known.has(t.roomId)) return t.roomId;
        return t.terminal ? SESSIONS_KEY : 'other';
      },
      name: (id) => known.get(id) ?? (id === SESSIONS_KEY ? 'Terminal sessions' : 'Other'),
    };
  }, [projects, rooms]);
}
