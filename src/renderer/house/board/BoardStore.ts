import type { BoardRow } from './boardRows';

export interface BoardUiState {
  rows: BoardRow[];
  footer: string;
  open: boolean;
  guide: { agentId: string; text: string } | null;
  note: string | null;
}

const INITIAL: BoardUiState = { rows: [], footer: '', open: false, guide: null, note: null };

export class BoardStore {
  private state: BoardUiState = INITIAL;
  private readonly listeners = new Set<() => void>();

  getState = (): BoardUiState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  set(patch: Partial<BoardUiState>): void {
    const next = { ...this.state, ...patch };
    if (
      next.open === this.state.open &&
      next.note === this.state.note &&
      next.footer === this.state.footer &&
      next.guide?.agentId === this.state.guide?.agentId &&
      next.guide?.text === this.state.guide?.text &&
      next.rows === this.state.rows
    )
      return;
    this.state = next;
    for (const l of this.listeners) l();
  }
}
