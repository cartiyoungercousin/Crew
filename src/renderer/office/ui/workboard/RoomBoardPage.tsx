import { memo, useEffect, useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { boardHeadline, isBoardFiltered, moveTargets, type RoomBoard } from '@shared/roomBoard';
import { rt } from '../../../shared/uiModeBoot';
import { Icon } from '../../../shared/theme/Icon';
import { useCurrentRoomId, useRooms } from '../../../shared/roomStores';
import { Select } from '../Select';
import { DashboardEmpty } from '../dashboard/DashboardEmpty';
import { moveQueued } from '../queue/queueActions';
import { useScopeAll } from '../nav/projectScope';
import { ViewHeader } from '../nav/ViewHeader';
import type { ViewPageProps } from '../nav/views';
import { RoomGoalRow } from '../rooms/RoomGoalRow';
import { BoardColumnView } from './BoardColumn';
import {
  clearBoardFilters,
  endDrag,
  setBoardAgent,
  setBoardEngine,
  useBoardFilters,
  useDragged,
} from './boardState';
import { useRoomBoard } from './useRoomBoard';

function BoardFilters({ board }: { board: RoomBoard }) {
  const filtered = isBoardFiltered(board.filter);
  return (
    <>
      <Select
        className="wb-select"
        aria-label="Agent"
        value={board.filter.agentId ?? ''}
        onChange={(e) => setBoardAgent(e.target.value === '' ? null : e.target.value)}
      >
        <option value="">All agents</option>
        {board.agents.map((a) => (
          <option key={a.agentId} value={a.agentId}>
            {a.name}
          </option>
        ))}
      </Select>
      <Select
        className="wb-select"
        aria-label="Engine"
        value={board.filter.engine ?? ''}
        onChange={(e) => setBoardEngine(e.target.value === '' ? null : e.target.value)}
      >
        <option value="">All engines</option>
        {board.engines.map((e) => (
          <option key={e.engine} value={e.engine}>
            {e.engine} ({e.agents})
          </option>
        ))}
      </Select>
      {filtered && (
        <button type="button" className="ghost compact" onClick={clearBoardFilters}>
          <Icon icon={X} />
          Clear
        </button>
      )}
    </>
  );
}

export const RoomBoardPage = memo(function RoomBoardPage({ onOpenChat }: ViewPageProps) {
  const roomId = useCurrentRoomId();
  const rooms = useRooms();
  const all = useScopeAll('board');
  const ui = useBoardFilters();
  const dragged = useDragged();
  const [problem, setProblem] = useState<string | null>(null);
  const filter = useMemo(
    () => ({ roomId: all ? null : roomId, agentId: ui.agentId, engine: ui.engine }),
    [all, roomId, ui.agentId, ui.engine],
  );
  const { board, rows, loaded } = useRoomBoard(filter);

  // a drag that ends outside the board (Escape, dropped on nothing) must not leave the drop bar up
  useEffect(() => {
    const stop = () => endDrag();
    window.addEventListener('dragend', stop);
    window.addEventListener('drop', stop);
    return () => {
      window.removeEventListener('dragend', stop);
      window.removeEventListener('drop', stop);
    };
  }, []);
  useEffect(() => {
    if (problem === null) return;
    const timer = window.setTimeout(() => setProblem(null), 6000);
    return () => window.clearTimeout(timer);
  }, [problem]);

  const roomName = rooms.find((r) => r.id === roomId)?.name ?? null;
  const project = all || roomId === null ? rt('All rooms') : roomName;
  const goalRoom = !all && roomId !== null ? (rooms.find((r) => r.id === roomId) ?? null) : null;
  const targets = dragged ? moveTargets(rows, dragged.agentId) : [];

  return (
    <div className="wb" data-testid="board">
      <main className="wb-page" aria-label="Board">
        <div className="wb-top">
          <ViewHeader
            title="Board"
            project={project}
            summary={board.noAgents ? null : boardHeadline(board)}
            filters={board.noAgents ? null : <BoardFilters board={board} />}
            testId="board-header"
          />
          {/* keyed by room: an editor left open must not carry one room's goal into another room's save */}
          {goalRoom && <RoomGoalRow key={goalRoom.id} room={goalRoom} />}
          {dragged && targets.length > 0 && (
            <div className="wb-dropbar" role="group" aria-label="Move the message to">
              <span className="wb-dropbar-lead">Move to</span>
              {targets.map((t) => (
                <span
                  key={t.agentId}
                  className="wb-dropchip"
                  data-agent={t.agentId}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    const item = dragged.itemId;
                    endDrag();
                    void moveQueued(item, t.agentId).then(setProblem);
                  }}
                >
                  {t.name}
                </span>
              ))}
            </div>
          )}
          {problem && (
            <p className="wb-problem" role="alert">
              {problem}
            </p>
          )}
        </div>
        {board.noAgents ? (
          <div className="wb-scroll" data-nav-scroll tabIndex={-1}>
            <DashboardEmpty board where={all ? null : roomName} />
          </div>
        ) : (
          <div className="wb-columns">
            {board.columns.map((column) => (
              <BoardColumnView
                key={column.id}
                column={column}
                rows={rows}
                dragged={dragged}
                showRoom={board.filter.roomId === null}
                loading={!loaded}
                onOpenChat={onOpenChat}
                onError={setProblem}
              />
            ))}
          </div>
        )}
      </main>
    </div>
  );
});
