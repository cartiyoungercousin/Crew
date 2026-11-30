import { useState } from 'react';
import { roomOfAgent } from '@shared/rooms';
import { useCurrentRoom, useRooms, useCurrentRoomId } from '../../../shared/roomStores';
import { useAgents } from '../../../shared/useAgents';
import { rt } from '../../../shared/uiModeBoot';

export function useRoomScope() {
  const rooms = useRooms();
  const agents = useAgents();
  const currentId = useCurrentRoomId();
  const room = useCurrentRoom();
  const [all, setAll] = useState(false);
  const show = rooms.length > 1 && room !== null;
  const active = show && !all;
  const includes = (agentId: string | null): boolean => {
    if (!active || agentId === null) return true;
    const agent = agents.find((a) => a.config.id === agentId);
    if (!agent) return true;
    const id = roomOfAgent(agent, rooms);
    return id === null || id === currentId;
  };
  return { show, active, all, setAll, roomName: room?.name ?? '', includes };
}

// "Showing Recipe box. Show every room": one quiet line above a list.
export function RoomScopeNote({ scope }: { scope: ReturnType<typeof useRoomScope> }) {
  if (!scope.show) return null;
  return (
    <p className="rm-scope">
      {scope.active ? `Showing ${scope.roomName}.` : rt('Showing every room.')}{' '}
      <button type="button" className="link" onClick={() => scope.setAll(!scope.all)}>
        {scope.active ? rt('Show every room') : `Only ${scope.roomName}`}
      </button>
    </p>
  );
}
