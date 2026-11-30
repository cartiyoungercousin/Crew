import { useCallback } from 'react';
import { useOffice } from '../useOffice';
import { CommandPaletteHost } from './CommandPalette';
import { useCrewPaletteExtras } from './crewCommands';
import { goToRoom } from './goToRoom';

// The command palette as the illustrated interface mounts it
export function CrewPalette({ onOpenChat }: { onOpenChat: (agentId: string) => void }) {
  const office = useOffice();
  const extra = useCrewPaletteExtras();
  const onSelectRoom = useCallback((roomId: string) => goToRoom(office, roomId), [office]);
  return <CommandPaletteHost extra={extra} onOpenChat={onOpenChat} onSelectRoom={onSelectRoom} />;
}
