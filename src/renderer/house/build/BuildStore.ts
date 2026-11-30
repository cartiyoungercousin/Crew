import type { ComfortReport } from '@shared/home/comfort';
import type { DrawerTab } from './shop';
import type { ComfortMeter } from './comfortView';
import type { StyleChoice } from './restyle';

export type BuildTool = 'place' | 'paint' | 'pin';

export interface BuildFloor {
  level: number;
  label: string;
  name: string;
  // Its rooms, for the tooltip ("Living room, Kitchen").
  note: string;
}

export interface CarryInfo {
  itemId: string;
  name: string;
  thumbnail: string;
  moving: boolean;
  // The floor it was picked up on (a move to another floor says so).
  fromLevel: number | null;
}

export interface FitInfo {
  cells: number;
  /** The names of the rooms of this floor where it fits */
  rooms: string[];
  noFit: { message: string; goTo: { level: number; name: string } | null } | null;
  /** The floors that have a room which could take it at all (the floor switcher marks them) */
  levels: number[];
}

export interface SelectionInfo {
  uid: string;
  itemId: string;
  name: string;
  comfort: number;
  workSeats: number;
  pinned: { agentId: string; name: string }[];
  // The thumbnail manifest id of the item.
  thumbnail: string;
  spare: number;
  turnable: boolean;
  // The colourways it can take (empty when it has none), and the one it wears (null = its own
  // look).
  styles: StyleChoice[];
  style: string | null;
}

// A room as the room chip shows it.
export interface RoomChip {
  id: string;
  /** The name it shows (the user's, in the draft, else the blueprint's) */
  name: string;
  /** the blueprint's name ("Kitchen"): what Reset puts back, and the field's placeholder */
  defaultName: string;
  renamed: boolean;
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
  // Seats and who sits there (initials and colour), for the little badges.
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
  /** The paint chosen in the drawer (item id), while the paint tool is on */
  paint: string | null;
  carrying: CarryInfo | null;
  fit: FitInfo | null;
  tilt: boolean;
  // The catalog drawer is open (it folds away to give the room the whole window).
  drawerOpen: boolean;
  selection: SelectionInfo | null;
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
  focusRoom: RoomChip | null;
  renaming: boolean;
  /** Live reachability: what the draft would cut off (Done is held back while this is not empty) */
  warnings: BuildWarning[];
  headline: string | null;
  saving: boolean;
  notice: BuildNotice | null;
  // The "leave without saving?" confirm is up.
  confirmLeave: boolean;
  /** A confirm to put a room back to its starter look */
  confirmReset: { roomId: string; name: string } | null;
  pinPicker: { uid: string; name: string; x: number; y: number } | null;
  markers: PinMarker[];
  stale: boolean;
  // Bumps whenever the draft changes (the drawer re-reads the inventory on it).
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
  fit: null,
  tilt: false,
  drawerOpen: true,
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
  focusRoom: null,
  renaming: false,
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

// How long a notice stays on screen.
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

  // Merge a change; listeners hear only when something differs.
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
