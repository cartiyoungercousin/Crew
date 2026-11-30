// The Dashboard's data hook

import { useEffect, useMemo, useState } from 'react';
import {
  approvalsAnsweredToday,
  buildDashboard,
  startOfDay,
  type Dashboard,
} from '@shared/dashboard';
import { useBeans, localToday } from '../../../shared/beans/beansStore';
import { earnedOn } from '../../../shared/beans/receipts';
import { useRooms } from '../../../shared/roomStores';
import { useTimeline } from '../../../shared/timelineStore';
import { useAgents } from '../../../shared/useAgents';
import { useOffTrack } from '../../../shared/offTrackStore';
import { useReviews } from '../../../shared/utilityStores';
import { observedClocks } from './agentClocks';
import { useTokenStats, type TokenData } from './updates/useBoardData';

function useDayStart(): number {
  const [start, setStart] = useState(() => startOfDay(Date.now()));
  useEffect(() => {
    const next = start + 24 * 3_600_000 + 1000;
    const timer = window.setTimeout(
      () => setStart(startOfDay(Date.now())),
      Math.max(1000, next - Date.now()),
    );
    return () => window.clearTimeout(timer);
  }, [start]);
  return start;
}

export interface DashboardData extends Dashboard {
  reviewsOf: ReadonlyMap<string, { count: number; firstId: string | null }>;
  // Approvals the user answered today (from the timeline; "at least" when the log is full).
  answered: { count: number; atLeast: boolean };
  beansToday: number | null;
  tokens: TokenData;
}

export function useDashboard(): DashboardData {
  const agents = useAgents();
  const rooms = useRooms();
  const timeline = useTimeline();
  const reviews = useReviews();
  const offTrack = useOffTrack();
  const beans = useBeans();
  const dayStart = useDayStart();
  const tokens = useTokenStats();

  const built = useMemo(
    () =>
      buildDashboard({
        agents,
        rooms,
        timeline,
        reviews,
        // the live map: an agent change always lands in `agents` after the clocks saw it
        observed: observedClocks(),
        offTrack,
        dayStart,
      }),
    [agents, rooms, timeline, reviews, offTrack, dayStart],
  );
  const answered = useMemo(() => approvalsAnsweredToday(timeline, dayStart), [timeline, dayStart]);
  const beansToday = beans.ready ? earnedOn(beans.ledger, localToday()) : null;
  const reviewsOf = useMemo(() => {
    const byAgent = new Map<string, { count: number; firstId: string | null }>();
    for (const item of built.needs) {
      if (item.kind !== 'review') continue;
      const had = byAgent.get(item.agentId);
      byAgent.set(item.agentId, {
        count: (had?.count ?? 0) + 1,
        firstId: had?.firstId ?? item.reviewId ?? null,
      });
    }
    return byAgent;
  }, [built.needs]);

  return useMemo(
    () => ({ ...built, reviewsOf, answered, beansToday, tokens }),
    [built, reviewsOf, answered, beansToday, tokens],
  );
}
