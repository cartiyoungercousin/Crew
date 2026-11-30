import { useEffect, useMemo, useState } from 'react';
import type { TurnSummary } from '@shared/runRecord';
import { recentForAgent, type UpdateLine, type WhoInfo } from '@shared/updateBoard';
import { agentStore } from '../../../../shared/agentStore';
import { fetchTurns } from './updatesActions';

const REFRESH_MS = 400;

export function useAgentRecent(agentId: string, who: WhoInfo, count = 3): readonly UpdateLine[] {
  const [turns, setTurns] = useState<readonly TurnSummary[]>([]);

  useEffect(() => {
    let cancelled = false;
    let timer = 0;
    const load = (): void => {
      fetchTurns({ agentId, limit: count, extras: true })
        .then((rows) => {
          if (!cancelled) setTurns(rows);
        })
        .catch(() => undefined);
    };
    load();
    const off = agentStore.subscribeEvents((agent, event) => {
      if (agent.config.id !== agentId) return;
      if (event?.type !== 'turn_start' && event?.type !== 'turn_end') return;
      if (timer !== 0) return;
      timer = window.setTimeout(() => {
        timer = 0;
        load();
      }, REFRESH_MS);
    });
    return () => {
      cancelled = true;
      off();
      window.clearTimeout(timer);
    };
  }, [agentId, count]);

  const { name, color, groupId } = who;
  return useMemo(
    () => recentForAgent(turns, { name, color, groupId }, agentId, count),
    [turns, name, color, groupId, agentId, count],
  );
}
