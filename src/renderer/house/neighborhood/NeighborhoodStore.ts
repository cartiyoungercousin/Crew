// What the bot street's React side reads (Crew House bot street)

import type { StencilId } from '@shared/home/botsStencils';
import type { ToyId } from '../toys/toyState';

export interface PrankToastState {
  id: string;
  text: string;
  cost: number;
}

export interface NeighborhoodUiState {
  toysShown: boolean;
  equipped: ToyId | null;
  stencil: StencilId;
  color: number;
  /** 0 busy .. 1 ready, for the little cooldown bar */
  ready: number;
  note: string | null;
  tip: string | null;
  mailbox: { lotId: string } | null;
  panel: boolean;
  soon: boolean;
  prank: PrankToastState | null;
  confirmRepair: boolean;
  prankBack: boolean;
}

export const INITIAL_UI: NeighborhoodUiState = {
  toysShown: false,
  equipped: null,
  stencil: 'star',
  color: 0,
  ready: 1,
  note: null,
  tip: null,
  mailbox: null,
  panel: false,
  soon: false,
  prank: null,
  confirmRepair: false,
  prankBack: false,
};

export class NeighborhoodStore {
  private state: NeighborhoodUiState = INITIAL_UI;
  private readonly listeners = new Set<() => void>();

  getState = (): NeighborhoodUiState => this.state;

  subscribe = (l: () => void): (() => void) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };

  set(patch: Partial<NeighborhoodUiState>): void {
    let changed = false;
    const next: NeighborhoodUiState = { ...this.state };
    for (const key of Object.keys(patch) as (keyof NeighborhoodUiState)[]) {
      const a = this.state[key];
      const b = patch[key];
      const same =
        a === b ||
        (typeof a === 'object' &&
          typeof b === 'object' &&
          a !== null &&
          b !== null &&
          JSON.stringify(a) === JSON.stringify(b));
      if (!same) {
        (next as unknown as Record<string, unknown>)[key] = b;
        changed = true;
      }
    }
    if (!changed) return;
    this.state = next;
    for (const l of this.listeners) l();
  }
}
