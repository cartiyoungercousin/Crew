import { useSyncExternalStore } from 'react';
import { ArrowLeft } from 'lucide-react';
import { needsYouQueue } from '@shared/monitor';
import { Icon } from '../../shared/theme/Icon';
import { tip } from '../../shared/theme/TooltipHost';
import { useAgents } from '../../shared/useAgents';
import { useHotkey } from '../../shared/useHotkeys';
import type { HouseController } from '../HouseController';

export function waitingLine(n: number): string {
  return n === 1 ? '1 needs you' : `${n} need you`;
}

export function BackToOffice({ controller }: { controller: HouseController }) {
  const hud = useSyncExternalStore(controller.hud.subscribe, controller.hud.getState);
  const agents = useAgents();
  const key = useHotkey('house');
  if (!hud.ready || hud.mode === 'map') return null;
  const waiting = needsYouQueue(agents).length;
  return (
    <div className="hb-back">
      <button
        type="button"
        className="hb-btn"
        data-testid="house-back-to-office"
        data-waiting={waiting > 0}
        onClick={() => void window.crew.toggleViewMode()}
        aria-label={
          waiting > 0 ? `Back to the office, ${waitingLine(waiting)}` : 'Back to the office'
        }
        {...tip(
          waiting > 0
            ? `Back to the office: ${waitingLine(waiting)}`
            : 'Back to the office: your agents kept working',
          { side: 'bottom', ...(key.kbd ? { kbd: key.kbd } : {}) },
        )}
      >
        <Icon icon={ArrowLeft} size={15} />
        <span>Office</span>
        {/* the key on the chip itself: with the mouse captured the chip cannot be clicked, but the shortcut still works */}
        {key.kbd && <kbd className="hb-kbd">{key.kbd}</kbd>}
        {waiting > 0 && <span className="hb-count">{waitingLine(waiting)}</span>}
      </button>
    </div>
  );
}
