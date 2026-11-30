export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Point {
  x: number;
  y: number;
}

export interface OverlayCursor extends Point {
  // seconds since the user last touched the keyboard or mouse, or null when unknown.
  idle: number | null;
}

/** the cursor feed runs at this rate, and only while the overlay is visible and the screen unlocked */
export const CURSOR_FEED_HZ = 15;

export const CURSOR_WINDOW_MARGIN = 160;

export function overlayBoundsFor(workArea: Rect): Rect {
  return {
    x: Math.round(workArea.x),
    y: Math.round(workArea.y),
    width: Math.max(300, Math.round(workArea.width)),
    height: Math.max(200, Math.round(workArea.height)),
  };
}

// The cursor's position relative to the overlay window's top-left corner (may be outside the
// window)
export function cursorInWindow(cursor: Point, bounds: Rect): Point {
  return { x: cursor.x - bounds.x, y: cursor.y - bounds.y };
}

export function nearWindow(cursor: Point, bounds: Rect, margin = CURSOR_WINDOW_MARGIN): boolean {
  return (
    cursor.x >= bounds.x - margin &&
    cursor.y >= bounds.y - margin &&
    cursor.x <= bounds.x + bounds.width + margin &&
    cursor.y <= bounds.y + bounds.height + margin
  );
}

export interface ApprovalProbe {
  visual: string;
  pendingApprovals: readonly unknown[];
}

// Does this agent need the user (a pending approval card, or the needs_approval state)?
export function agentNeedsApproval(agent: ApprovalProbe): boolean {
  return agent.pendingApprovals.length > 0 || agent.visual === 'needs_approval';
}

export function wantsCursorFeed(deskModeVisible: boolean, screenLocked = false): boolean {
  return deskModeVisible && !screenLocked;
}

export type HideMode = 'hour' | 'tomorrow';
export const HIDE_MODES: readonly HideMode[] = ['hour', 'tomorrow'];

/** The part of the app state that decides whether the overlay shows */
export interface DeskVisibility {
  deskModeVisible: boolean;
  deskSnoozeUntil?: number | null;
}

export function isSnoozed(state: DeskVisibility, now: number): boolean {
  return typeof state.deskSnoozeUntil === 'number' && state.deskSnoozeUntil > now;
}

export function effectiveDeskVisible(state: DeskVisibility, now: number): boolean {
  return state.deskModeVisible && !isSnoozed(state, now);
}

// The same for a window that draws the state: main clears the snooze the moment it ends, so no
// clock is needed.
export function deskShowing(state: DeskVisibility | null | undefined): boolean {
  return !!state && state.deskModeVisible && !state.deskSnoozeUntil;
}

export function snoozeUntil(mode: HideMode, now: Date): number {
  if (mode === 'hour') return now.getTime() + 60 * 60 * 1000;
  const morning = new Date(now);
  morning.setHours(6, 0, 0, 0);
  if (morning.getTime() <= now.getTime()) morning.setDate(morning.getDate() + 1);
  return morning.getTime();
}

export function parseHideMode(value: unknown): HideMode | null {
  return typeof value === 'string' && (HIDE_MODES as readonly string[]).includes(value)
    ? (value as HideMode)
    : null;
}

export interface DisplayInfo {
  id: number;
  primary: boolean;
  workArea: Rect;
}

export function overlayDisplays(displays: readonly DisplayInfo[], spread: boolean): DisplayInfo[] {
  const sorted = [...displays].sort(
    (a, b) =>
      Number(b.primary) - Number(a.primary) ||
      a.workArea.x - b.workArea.x ||
      a.workArea.y - b.workArea.y,
  );
  return spread ? sorted : sorted.slice(0, 1);
}
