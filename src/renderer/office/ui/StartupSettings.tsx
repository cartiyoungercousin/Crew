import { tip } from '../../shared/theme/TooltipHost';
import { useSetting } from '../../shared/useSettings';
import { useAppInfo } from './DataSettings';

const isMac = typeof navigator !== 'undefined' && /mac/i.test(navigator.platform);

export function StartupSettings() {
  const info = useAppInfo();
  const [on, setOn] = useSetting('ui.openAtLogin');
  const [keep, setKeep] = useSetting('ui.keepInTray');
  if (!info) return null;
  const where = isMac ? 'menu bar' : 'tray';
  return (
    <section className="setting-block" data-testid="startup-section">
      <h3 className="setting-title">Starting Crew</h3>
      <label
        className="switch-row"
        {...tip(
          `Closing the window hides Crew to the ${where}, so the desk buddies, the badge and calls keep going. Quit from the ${where} icon.`,
          { side: 'left' },
        )}
      >
        <span>
          <strong>Keep Crew running when I close the window</strong>
        </span>
        <input
          type="checkbox"
          className="switch"
          role="switch"
          data-testid="keep-in-tray"
          checked={keep}
          onChange={(e) => setKeep(e.target.checked)}
        />
      </label>
      {!info.storeEdition && (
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
      )}
    </section>
  );
}
