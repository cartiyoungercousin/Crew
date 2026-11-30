import { tip } from '../../shared/theme/TooltipHost';
import { useSetting } from '../../shared/useSettings';
import { useAppInfo } from './DataSettings';

export function StartupSettings() {
  const info = useAppInfo();
  const [on, setOn] = useSetting('ui.openAtLogin');
  if (!info || info.storeEdition) return null;
  return (
    <section className="setting-block" data-testid="startup-section">
      <h3 className="setting-title">Starting Crew</h3>
      <label
        className="switch-row"
        {...tip(
          'Crew opens minimised, with the desk buddies showing, so it is watching before you start.',
          {
            side: 'left',
          },
        )}
      >
        <span>
          <strong>Open Crew when I sign in</strong>
        </span>
        <input
          type="checkbox"
          className="switch"
          role="switch"
          checked={on}
          onChange={(e) => setOn(e.target.checked)}
        />
      </label>
    </section>
  );
}
