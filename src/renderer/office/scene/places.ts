// where a character wants to be, from what its agent is doing.

import type { ActiveTool, VisualState } from '@shared/agent';
import type { ToolKind } from '@shared/events';

export type PlaceId =
  | 'desk'
  | 'globe'
  | 'whiteboard'
  | 'filingCabinet'
  | 'inbox'
  | 'work'
  | 'coffee'
  | 'window';

/** Tools that send their agent somewhere by name (the rest go by kind: web -> globe) */
export const TOOL_PLACES: Readonly<Record<string, PlaceId>> = {
  TodoWrite: 'whiteboard',
};

export function placeForTool(tool: string, kind: ToolKind): PlaceId | null {
  const named = TOOL_PLACES[tool];
  if (named) return named;
  return kind === 'web' ? 'globe' : null;
}

const DESK_STATES: readonly VisualState[] = ['needs_approval', 'error', 'blocked', 'done', 'idle'];

export function placeFor(visual: VisualState, activeTool: ActiveTool | null): PlaceId {
  if (DESK_STATES.includes(visual)) return 'desk';
  if (visual === 'web') return 'globe';
  if (activeTool) return placeForTool(activeTool.tool, activeTool.kind) ?? 'desk';
  return 'desk';
}

export const MIN_STAY_SECONDS = 2.2;

export class PlaceHold {
  current: PlaceId = 'desk';
  private stayed = 0;

  step(desired: PlaceId, dt: number, arrived: boolean, urgent = false): PlaceId {
    if (arrived) this.stayed += dt;
    else this.stayed = 0;
    if (desired !== this.current) {
      const leaving = this.current !== 'desk';
      if (urgent || !leaving || this.stayed >= MIN_STAY_SECONDS) {
        this.current = desired;
        this.stayed = 0;
      }
    }
    return this.current;
  }

  reset(place: PlaceId = 'desk'): void {
    this.current = place;
    this.stayed = 0;
  }
}
