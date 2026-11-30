import { useEffect, useMemo } from 'react';
import { buildDashboard, startOfDay, type DashRow } from '@shared/dashboard';
import { buildBoard, type BoardFilter, type RoomBoard } from '@shared/roomBoard';
import { useOffTrack } from '../../../shared/offTrackStore';
import { useQueue } from '../../../shared/queueStore';
import { useRooms } from '../../../shared/roomStores';
import { useTimeline } from '../../../shared/timelineStore';
import { useAgents } from '../../../shared/useAgents';
import { useWorkflowRuns } from '../../../shared/useWorkflows';
import { useReviews } from '../../../shared/utilityStores';
import { observedClocks } from '../dashboard/agentClocks';
import { useDayKey } from '../dashboard/updates/useBoardData';
import { retainUpdateTurns, useUpdateTurns } from '../dashboard/updates/updatesData';
import { useThrottledValue } from './useThrottled';

export const BOARD_THROTTLE_MS = 250;

export interface RoomBoardData {
  board: RoomBoard;
  rows: readonly DashRow[];
  loaded: boolean;
}

export function useRoomBoard(filter: BoardFilter): RoomBoardData {
  useEffect(() => retainUpdateTurns(), []);
  const agents = useAgents();
  const rooms = useRooms();
  const timeline = useTimeline();
  const reviews = useReviews();
  const offTrack = useOffTrack();
  const queue = useQueue();
  const { turns, loaded } = useUpdateTurns();
  const workflowRuns = useWorkflowRuns();
  const day = useDayKey();

  const live = useMemo(
    () => ({ agents, rooms, timeline, reviews, offTrack, queue, turns, workflowRuns, day }),
    [agents, rooms, timeline, reviews, offTrack, queue, turns, workflowRuns, day],
  );
  const input = useThrottledValue(live, BOARD_THROTTLE_MS);

  const dash = useMemo(
    () =>
      buildDashboard({
        agents: input.agents,
        rooms: input.rooms,
        timeline: input.timeline,
        reviews: input.reviews,
        observed: observedClocks(),
        offTrack: input.offTrack,
        dayStart: startOfDay(input.day),
      }),
    [input.agents, input.rooms, input.timeline, input.reviews, input.offTrack, input.day],
  );
  const rows = useMemo(() => dash.groups.flatMap((g) => g.rows), [dash]);
  const board = useMemo(
    () =>
      buildBoard(
        {
          rows,
          needs: dash.needs,
          queue: input.queue,
          turns: input.turns,
          reviews: input.reviews,
          workflowRuns: input.workflowRuns,
          dayStart: startOfDay(input.day),
        },
        filter,
      ),
    [
      rows,
      dash.needs,
      input.queue,
      input.turns,
      input.reviews,
      input.workflowRuns,
      input.day,
      filter.roomId,
      filter.agentId,
      filter.engine,
    ],
  );
  return { board, rows, loaded };
}
