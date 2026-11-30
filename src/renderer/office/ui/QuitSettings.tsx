import { tip } from '../../shared/theme/TooltipHost';
import { useSetting } from '../../shared/useSettings';

export function QuitSettings() {
  const [on, setOn] = useSetting('ui.confirmQuit');
  return (
    <section className="setting-block" data-testid="quit-section">
      <h3 className="setting-title">Quitting Crew</h3>
      <label
        className="switch-row"
        {...tip(
          'Quitting stops a running turn (what is done so far stays in its session) and leaves queued messages unsent until you press Resume. Crew never asks when nothing is running.',
          { side: 'left' },
        )}
      >
        <span>
          <strong>Ask before quitting while agents are working</strong>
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
