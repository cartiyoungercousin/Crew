import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { allTemplates, type AgentTemplate } from '@shared/agentTemplates';
import { attentionOf } from '@shared/monitor';
import {
  agentsInRoom,
  otherRoomsNeedingYou,
  summarizeRooms,
  unclaimedSessions,
  type Room,
  type RoomSummary,
  type UnclaimedFolder,
} from '@shared/rooms';
import { isWorkingVisual } from '@shared/seatPlan';
import { ListStore } from './listStore';
import { settingsStore } from './settingsStore';
import { useAgents } from './useAgents';
import { useSetting } from './useSettings';

export const roomStore = new ListStore<readonly Room[]>(
  () => ({
    list: () => window.crew.listRooms(),
    onChanged: (l) => window.crew.onRoomsChanged(l),
  }),
  [],
  'listRooms',
);

export const templateStore = new ListStore<readonly AgentTemplate[]>(
  () => ({
    list: () => window.crew.listAgentTemplates(),
    onChanged: (l) => window.crew.onAgentTemplatesChanged(l),
  }),
  [],
  'listAgentTemplates',
);

function useStore<T>(store: ListStore<T>): T {
  useEffect(() => {
    store.start();
  }, [store]);
  return useSyncExternalStore(store.subscribe, store.getSnapshot);
}

export const useRooms = (): readonly Room[] => useStore(roomStore);
/** Only the user's own templates (the built-ins are data) */
export const useUserTemplates = (): readonly AgentTemplate[] => useStore(templateStore);
export function useAllTemplates(): AgentTemplate[] {
  const user = useUserTemplates();
  return useMemo(() => allTemplates(user), [user]);
}

let current: string | null = null;
const listeners = new Set<() => void>();

function set(next: string | null): void {
  if (next === current) return;
  current = next;
  for (const l of listeners) l();
}

// The room the office shows right now (null until the rooms have loaded, or when there are none).
export const getCurrentRoomId = (): string | null => current;

export function setCurrentRoomId(id: string | null): void {
  set(id);
  if (id !== null && settingsStore.get('rooms.current') !== id) {
    void settingsStore.set('rooms.current', id);
  }
}

// For code outside React (the navigation history): a way to hear about the room that is shown
// changing.
export function subscribeCurrentRoom(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useCurrentRoomId(): string | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => current,
  );
}

export function useCurrentRoom(): Room | null {
  const rooms = useRooms();
  const id = useCurrentRoomId();
  return useMemo(() => rooms.find((r) => r.id === id) ?? null, [rooms, id]);
}

export function useRoomSummaries(): RoomSummary[] {
  const rooms = useRooms();
  const agents = useAgents();
  return useMemo(
    () =>
      summarizeRooms(
        rooms,
        agents,
        (a) => attentionOf(a) !== null,
        (a) => isWorkingVisual(a.visual),
        (a) => a.subagents.length,
      ),
    [rooms, agents],
  );
}

export function useUnclaimedFolders(): UnclaimedFolder[] {
  const agents = useAgents();
  const rooms = useRooms();
  const [dismissed] = useSetting('rooms.dismissedFolders');
  return useMemo(() => unclaimedSessions(agents, rooms, dismissed), [agents, rooms, dismissed]);
}

export function useOtherRoomsNeedingYou(): number {
  const summaries = useRoomSummaries();
  const id = useCurrentRoomId();
  return otherRoomsNeedingYou(summaries, id);
}

export function useRoomAgents() {
  const agents = useAgents();
  const rooms = useRooms();
  const id = useCurrentRoomId();
  return useMemo(() => agentsInRoom(agents, rooms, id), [agents, rooms, id]);
}
