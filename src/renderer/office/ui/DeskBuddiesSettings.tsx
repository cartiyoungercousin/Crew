import { DESK_DISPLAYS, type DeskDisplays } from '@shared/settings';
import { tip } from '../../shared/theme/TooltipHost';
import { useHotkey } from '../../shared/useHotkeys';
import { useSetting } from '../../shared/useSettings';
import { Select } from './Select';

const DISPLAYS_LABEL: Record<DeskDisplays, string> = {
  primary: 'Main display',
  all: 'Every display',
};

const isMac = typeof navigator !== 'undefined' && /mac/i.test(navigator.platform);

const HOURS = Array.from({ length: 24 }, (_, h) => h);
const hourLabel = (h: number): string => `${String(h).padStart(2, '0')}:00`;

export function DeskBuddiesSettings() {
  const overlayKey = useHotkey('overlay');
  const [displays, setDisplays] = useSetting('desk.displays');
  const [fullscreen, setFullscreen] = useSetting('desk.hideInFullscreen');
  const [quiet, setQuiet] = useSetting('desk.quietHours');
  const [start, setStart] = useSetting('desk.quietStart');
  const [end, setEnd] = useSetting('desk.quietEnd');

  return (
    <section className="setting-block" data-testid="desk-buddies-section">
      <h3 className="setting-title">Desk buddies</h3>
      <div
        className="setting-row"
        {...tip(
          `${overlayKey.text} shows or hides them. Right-click a buddy to hide them for a while.`,
          {
            side: 'left',
          },
        )}
      >
        <span className="setting-label">Show on</span>
        <div className="segmented" role="radiogroup" aria-label="Which displays get buddies">
          {DESK_DISPLAYS.map((d) => (
            <label key={d}>
              <input
                type="radio"
                name="desk-displays"
                checked={displays === d}
                onChange={() => setDisplays(d)}
              />
              <span>{DISPLAYS_LABEL[d]}</span>
            </label>
          ))}
        </div>
      </div>
      {!isMac && (
        <label
          className="switch-row"
          {...tip('Games, videos and presentations: the buddies step out of the way.', {
            side: 'left',
          })}
        >
          <span>
            <strong>Hide behind full-screen apps</strong>
          </span>
          <input
            type="checkbox"
            className="switch"
            role="switch"
            checked={fullscreen}
            onChange={(e) => setFullscreen(e.target.checked)}
          />
        </label>
      )}
      <label
        className="switch-row"
        {...tip('In quiet hours buddies only nap: no games.', {
          side: 'left',
        })}
      >
        <span>
          <strong>Quiet hours</strong>
        </span>
        <input
          type="checkbox"
          className="switch"
          role="switch"
          checked={quiet}
          onChange={(e) => setQuiet(e.target.checked)}
        />
      </label>
      {quiet && (
        <div className="setting-row">
          <span className="setting-label">From</span>
          <span className="setting-inline">
            <Select
              aria-label="Quiet hours start"
              value={start}
              onChange={(e) => setStart(Number(e.target.value))}
            >
              {HOURS.map((h) => (
                <option key={h} value={h}>
                  {hourLabel(h)}
                </option>
              ))}
            </Select>
            <span className="setting-label">to</span>
            <Select
              aria-label="Quiet hours end"
              value={end}
              onChange={(e) => setEnd(Number(e.target.value))}
            >
              {HOURS.map((h) => (
                <option key={h} value={h}>
                  {hourLabel(h)}
                </option>
              ))}
            </Select>
          </span>
        </div>
      )}
    </section>
  );
}
