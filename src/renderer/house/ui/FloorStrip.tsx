// The floor selector (C5): a small vertical strip on the left, top floor first, with "All" for the
// closed house.

import { ChevronDown, ChevronUp, RotateCcw, RotateCw } from 'lucide-react';
import type { HouseController, HouseUiState } from '../HouseController';
import { Icon } from '../../shared/theme/Icon';
import { tip } from '../../shared/theme/TooltipHost';

const WALL_LABEL = { cutaway: 'Cutaway', down: 'Walls down', up: 'Walls up' } as const;

export function FloorStrip({
  controller,
  state,
}: {
  controller: HouseController;
  state: HouseUiState;
}) {
  return (
    <div className="floor-strip" role="group" aria-label="Floors">
      <button
        type="button"
        className="ghost icon-button compact"
        aria-label="Up one floor"
        onClick={() => controller.stepFloor(1)}
        {...tip('Up one floor', { side: 'right', kbd: 'PgUp' })}
      >
        <Icon icon={ChevronUp} />
      </button>
      <div className="floor-list">
        {state.choices.map((c) => (
          <button
            key={String(c.focus)}
            type="button"
            className="floor-pill"
            data-active={c.focus === state.focus}
            aria-pressed={c.focus === state.focus}
            aria-label={c.note}
            onClick={() => controller.setFocus(c.focus)}
            {...tip(c.note, { side: 'right' })}
          >
            {c.label}
          </button>
        ))}
      </div>
      <button
        type="button"
        className="ghost icon-button compact"
        aria-label="Down one floor"
        onClick={() => controller.stepFloor(-1)}
        {...tip('Down one floor', { side: 'right', kbd: 'PgDn' })}
      >
        <Icon icon={ChevronDown} />
      </button>
      <span className="floor-sep" aria-hidden="true" />
      <button
        type="button"
        className="ghost icon-button compact"
        aria-label="Turn the view left"
        onClick={() => controller.orbit(1)}
        {...tip('Turn the view', { side: 'right', kbd: 'Q' })}
      >
        <Icon icon={RotateCcw} />
      </button>
      <button
        type="button"
        className="ghost icon-button compact"
        aria-label="Turn the view right"
        onClick={() => controller.orbit(-1)}
        {...tip('Turn the view', { side: 'right', kbd: 'E' })}
      >
        <Icon icon={RotateCw} />
      </button>
      <button
        type="button"
        className="floor-walls"
        onClick={() => controller.cycleWallMode()}
        {...tip('Cutaway, all walls down, or all walls up', { side: 'right', kbd: 'T' })}
      >
        {WALL_LABEL[state.wallMode]}
      </button>
    </div>
  );
}
