import { tip } from '../../shared/theme/TooltipHost';
import { useSetting } from '../../shared/useSettings';

export function OffTrackSettings() {
  const [on, setOn] = useSetting('monitor.offTrack');
  return (
    <section className="setting-block" data-testid="offtrack-section">
      <h3 className="setting-title">Off track</h3>
      <label
        className="switch-row"
        {...tip(
          'An agent that fails the same command again and again, repeats itself, goes quiet for a long while or burns through tokens gets an amber mark and a line in Needs you. No sound and no notification; Crew only reads what it already sees.',
          { side: 'left' },
        )}
      >
        <span>
          <strong>Flag agents that look off track</strong>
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
