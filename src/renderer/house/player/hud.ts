// What the first-person HUD shows (Crew House C6), as a tiny store the player writes and React
// reads.

export type ViewMode = 'first' | 'third' | 'map';

export interface LiftFloor {
  level: number;
  label: string;
}

export type HudCard =
  | { kind: 'approval'; agentId: string }
  | { kind: 'elevator'; floors: LiftFloor[]; current: number; selected: number };

export interface HudState {
  ready: boolean;
  mode: ViewMode;
  /** The pointer is captured (the mouse turns the view) */
  locked: boolean;
  prompt: { key: string; text: string } | null;
  /** "G", "B1", "2" and the room's name */
  floor: string;
  room: string;
  heading: number;
  card: HudCard | null;
  wheel: { open: boolean; slot: number | null };
  drive: { bike: boolean; help: boolean; brought: boolean } | null;
  hint: boolean;
  /** "Going to 2" while the elevator carries the player */
  lift: string | null;
  reduced: boolean;
  marker: { x: number; y: number } | null;
  quiet: boolean;
}

export const INITIAL_HUD: HudState = {
  ready: false,
  mode: 'first',
  locked: false,
  prompt: null,
  floor: 'G',
  room: '',
  heading: 0,
  card: null,
  wheel: { open: false, slot: null },
  drive: null,
  hint: true,
  lift: null,
  reduced: false,
  marker: null,
  quiet: false,
};

function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  const ka = Object.keys(a as object);
  const kb = Object.keys(b as object);
  if (ka.length !== kb.length) return false;
  return ka.every((k) =>
    same((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]),
  );
}

export class HudStore {
  private state: HudState = INITIAL_HUD;
  private readonly listeners = new Set<() => void>();

  getState = (): HudState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  // Merge a change; listeners hear only when something differs (the player calls this every frame).
  set(patch: Partial<HudState>): void {
    let changed = false;
    const next: HudState = { ...this.state };
    for (const key of Object.keys(patch) as (keyof HudState)[]) {
      if (!same(this.state[key], patch[key])) {
        (next as unknown as Record<string, unknown>)[key] = patch[key];
        changed = true;
      }
    }
    if (!changed) return;
    this.state = next;
    for (const l of this.listeners) l();
  }
}
