import { viewsFor } from '@shared/views';
import { formatAccelerator } from '../../../shared/copy';
import { Icon } from '../../../shared/theme/Icon';
import { tip } from '../../../shared/theme/TooltipHost';
import { isProMode } from '../../../shared/uiModeBoot';
import { useMonitorView } from '../dashboard/monitorView';
import { VIEW_HOTKEYS, VIEW_UI } from './views';

export function ViewSwitch({ quiet }: { quiet: boolean }) {
  const [view, setView] = useMonitorView();
  const isMac = typeof navigator !== 'undefined' && /Mac/i.test(navigator.platform);
  const mode = isProMode() ? 'pro' : 'crew';
  return (
    <div className="segmented view-switch" role="radiogroup" aria-label="View">
      {viewsFor(mode).map((def) => {
        const hotkey = VIEW_HOTKEYS[def.id];
        const Badge = VIEW_UI[def.id].Badge;
        return (
          <label
            key={def.id}
            {...tip(def.hint, {
              side: 'bottom',
              ...(hotkey ? { kbd: formatAccelerator(hotkey, isMac) } : {}),
            })}
          >
            <input
              type="radio"
              name="monitor-view"
              checked={view === def.id}
              onChange={() => setView(def.id)}
              aria-label={def.label}
            />
            <span>
              <Icon icon={VIEW_UI[def.id].icon} />
              {!quiet && def.label}
              {Badge && <Badge />}
            </span>
          </label>
        );
      })}
    </div>
  );
}
