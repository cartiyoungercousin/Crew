import { useEffect, useMemo } from 'react';
import { bucketTotal } from '@shared/tokenStats';
import { budgetState, type BudgetState } from '@shared/roomGoal';
import type { Room } from '@shared/rooms';
import { useTokenStats } from '../dashboard/updates/useBoardData';
import { retainUpdateTurns } from '../dashboard/updates/updatesData';

export function useRoomBudgets(rooms: readonly Room[]): ReadonlyMap<string, BudgetState> {
  const any = rooms.some((r) => r.dailyBudget);
  useEffect(() => (any ? retainUpdateTurns() : undefined), [any]);
  const { stats } = useTokenStats();
  return useMemo(() => {
    const out = new Map<string, BudgetState>();
    for (const r of rooms) {
      if (!r.dailyBudget) continue;
      const w = stats.byRoom.get(r.id);
      out.set(r.id, budgetState(w ? bucketTotal(w.today) : 0, r.dailyBudget));
    }
    return out;
  }, [rooms, stats]);
}

export function useRoomBudget(room: Room): BudgetState {
  const rooms = useMemo(() => [room], [room]);
  return useRoomBudgets(rooms).get(room.id) ?? budgetState(0, null);
}
