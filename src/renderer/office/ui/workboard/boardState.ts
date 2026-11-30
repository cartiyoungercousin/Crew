// what the user has chosen on the Board

import { useSyncExternalStore } from 'react';

export interface BoardUi {
  agentId: string | null;
  engine: string | null;
}

export interface DraggedCard {
  itemId: string;
  agentId: string;
  index: number;
}

interface State {
  ui: BoardUi;
  dragging: DraggedCard | null;
}

let state: State = { ui: { agentId: null, engine: null }, dragging: null };
const listeners = new Set<() => void>();

function set(next: State): void {
  state = next;
  for (const l of listeners) l();
}

export function setBoardAgent(agentId: string | null): void {
  if (state.ui.agentId === agentId) return;
  set({ ...state, ui: { ...state.ui, agentId } });
}

export function setBoardEngine(engine: string | null): void {
  if (state.ui.engine === engine) return;
  set({ ...state, ui: { ...state.ui, engine } });
}

export function clearBoardFilters(): void {
  set({ ...state, ui: { agentId: null, engine: null } });
}

export function startDrag(card: DraggedCard): void {
  set({ ...state, dragging: card });
}

export function endDrag(): void {
  if (state.dragging !== null) set({ ...state, dragging: null });
}

export const getBoardUi = (): BoardUi => state.ui;
export const getDragged = (): DraggedCard | null => state.dragging;

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const useBoardFilters = (): BoardUi => useSyncExternalStore(subscribe, getBoardUi);
export const useDragged = (): DraggedCard | null => useSyncExternalStore(subscribe, getDragged);
