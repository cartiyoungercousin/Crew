import type { ComfortReport } from '@shared/home/comfort';
import type { DrawerTab } from './shop';
import type { ComfortMeter } from './comfortView';
import type { StyleChoice } from './restyle';

export type BuildTool = 'place' | 'paint' | 'pin';

export interface BuildFloor {
  level: number;
  label: string;
  note: string;
}

export interface SelectionInfo {
  uid: string;
  itemId: string;
  name: string;
  comfort: number;
  // A work spot: the pin tool can seat an agent here.
  workSeats: number;
  pinned: { agentId: string; name: string }[];
  thumbnail: string;
  // The colourways it can take (empty when it has none), and the one it wears (null = its own
  // look).
  styles: StyleChoice[];
  style: string | null;
}

export interface BuildWarning {
  message: string;
  blockers: string[];
}

export interface BuildNotice {
  text: string;
  tone: 'info' | 'warn' | 'error';
  seq: number;
}

export interface PinMarker {
  uid: string;
  x: number;
  y: number;
  seats: number;
  agents: { agentId: string; initial: string; color: string; name: string }[];
}

export interface BuildUiState {
  active: boolean;
  level: number;
  floors: BuildFloor[];
  tool: BuildTool;
  drawerTab: DrawerTab;
  group: string;
  query: string;
  paint: string | null;
  // An item picked up from the inventory, following the cursor.
  carrying: { itemId: string; name: string } | null;
  selection: SelectionInfo | null;
  /** The ghost's verdict while an item is carried or dragged */
  ghost: { ok: boolean; reason: string | null } | null;
  dirty: boolean;
  changes: number;
  canUndo: boolean;
  canRedo: boolean;
  undoLabel: string | null;
  redoLabel: string | null;
  comfort: ComfortMeter | null;
  /** The saved house's Comfort (what the meter compares against) */
  saved: ComfortReport | null;
  room: { id: string; name: string } | null;
  warnings: BuildWarning[];
  headline: string | null;
  saving: boolean;
  notice: BuildNotice | null;
  confirmLeave: boolean;
  confirmReset: { roomId: string; name: string } | null;
  // The pin picker: an item and where it is on screen (pixels).
  pinPicker: { uid: string; name: string; x: number; y: number } | null;
  markers: PinMarker[];
  // Another window saved first: Done will be refused.
  stale: boolean;
  version: number;
  modal: boolean;
}

export const INITIAL_BUILD: BuildUiState = {
  active: false,
  level: 0,
  floors: [],
  tool: 'place',
  drawerTab: 'owned',
  group: 'all',
  query: '',
  paint: null,
  carrying: null,
  selection: null,
  ghost: null,
  dirty: false,
  changes: 0,
  canUndo: false,
  canRedo: false,
  undoLabel: null,
  redoLabel: null,
  comfort: null,
  saved: null,
  room: null,
  warnings: [],
  headline: null,
  saving: false,
  notice: null,
  confirmLeave: false,
  confirmReset: null,
  pinPicker: null,
  markers: [],
  stale: false,
  version: 0,
  modal: false,
};

function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a as object);
  const kb = Object.keys(b as object);
  if (ka.length !== kb.length) return false;
  return ka.every((k) =>
    same((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]),
  );
}

// how long a notice stays on screen.
export const NOTICE_MS = 4200;

export class BuildStore {
  private state: BuildUiState = INITIAL_BUILD;
  private readonly listeners = new Set<() => void>();
  private noticeSeq = 0;
  private noticeTimer = 0;

  getState = (): BuildUiState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  set(patch: Partial<BuildUiState>): void {
    let changed = false;
    const next: BuildUiState = { ...this.state };
    for (const key of Object.keys(patch) as (keyof BuildUiState)[]) {
      if (!same(this.state[key], patch[key])) {
        (next as unknown as Record<string, unknown>)[key] = patch[key];
        changed = true;
      }
    }
    if (!changed) return;
    this.state = next;
    for (const l of this.listeners) l();
  }

  // Show a short message (it fades by itself in the HUD).
  notify(text: string, tone: BuildNotice['tone'] = 'info'): void {
    const seq = ++this.noticeSeq;
    this.set({ notice: { text, tone, seq } });
    window.clearTimeout(this.noticeTimer);
    this.noticeTimer = window.setTimeout(() => {
      if (this.state.notice?.seq === seq) this.set({ notice: null });
    }, NOTICE_MS);
  }

  reset(): void {
    window.clearTimeout(this.noticeTimer);
    this.state = INITIAL_BUILD;
    for (const l of this.listeners) l();
  }
}
