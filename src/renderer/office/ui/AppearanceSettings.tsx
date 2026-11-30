import {
  PRO_THEMES,
  UI_MODE_LABEL,
  UI_MODE_NOTE,
  type ProTheme,
  type UiMode,
} from '@shared/uiMode';
import { bootedMode, setUiMode } from '../../shared/uiModeBoot';
import { useSetting } from '../../shared/useSettings';
import { tip } from '../../shared/theme/TooltipHost';
import { CrewPreview, ProPreview } from './ModePreviews';

const THEME_LABEL: Record<ProTheme, string> = { dark: 'Dark', light: 'Light', system: 'System' };

function ModeCard({ mode, current }: { mode: UiMode; current: UiMode }) {
  return (
    <label className="appearance-card" data-mode-card={mode}>
      <input
        type="radio"
        name="ui-mode"
        checked={current === mode}
        onChange={() => void setUiMode(mode)}
        aria-label={`${UI_MODE_LABEL[mode]}: ${UI_MODE_NOTE[mode]}`}
      />
      {mode === 'pro' ? <ProPreview /> : <CrewPreview />}
      <span className="appearance-card-name">
        <strong>{UI_MODE_LABEL[mode]}</strong>
        <span>{UI_MODE_NOTE[mode]}</span>
      </span>
    </label>
  );
}

export function AppearanceSettings() {
  const current = bootedMode();
  const [theme, setTheme] = useSetting('ui.proTheme');
  const [sounds, setSounds] = useSetting('ui.proSounds');
  const [strip, setStrip] = useSetting('ui.proStrip');
  const [hideFullscreen, setHideFullscreen] = useSetting('desk.hideInFullscreen');
  return (
    <section className="setting-block" data-testid="appearance-section">
      <h3 className="setting-title">Appearance</h3>
      <div className="appearance-cards" role="radiogroup" aria-label="Interface">
        <ModeCard mode="crew" current={current} />
        <ModeCard mode="pro" current={current} />
      </div>
      <p className="muted small">
        The same agents, chats and approvals in both. Switching reloads this window and keeps your
        place; nothing is lost, and you can switch back here at any time.
      </p>
      {current === 'pro' && (
        <>
          <div className="setting-row">
            <span className="setting-label">Scheme</span>
            <div className="segmented" role="radiogroup" aria-label="Colour scheme">
              {PRO_THEMES.map((t) => (
                <label key={t}>
                  <input
                    type="radio"
                    name="pro-theme"
                    checked={theme === t}
                    onChange={() => setTheme(t)}
                  />
                  <span>{THEME_LABEL[t]}</span>
                </label>
              ))}
            </div>
          </div>
          <label
            className="switch-row"
            {...tip(
              'A short tick on buttons and one alert tone when an agent needs you. Off by default.',
              {
                side: 'left',
              },
            )}
          >
            <span>
              <strong>Interface sounds</strong>
            </span>
            <input
              type="checkbox"
              className="switch"
              role="switch"
              checked={sounds}
              onChange={(e) => setSounds(e.target.checked)}
            />
          </label>
          <label
            className="switch-row"
            {...tip(
              'A small always-on-top list of your agents and who needs you. Drag it anywhere.',
              {
                side: 'left',
              },
            )}
          >
            <span>
              <strong>Status strip</strong>
            </span>
            <input
              type="checkbox"
              className="switch"
              role="switch"
              checked={strip.on}
              onChange={(e) => setStrip({ ...strip, on: e.target.checked })}
            />
          </label>
          <label
            className="switch-row"
            {...tip(
              'Hide the strip while a fullscreen app (a game, a video, a presentation) is in front.',
              { side: 'left' },
            )}
          >
            <span>
              <strong>Hide the strip in fullscreen apps</strong>
            </span>
            <input
              type="checkbox"
              className="switch"
              role="switch"
              checked={hideFullscreen}
              onChange={(e) => setHideFullscreen(e.target.checked)}
            />
          </label>
        </>
      )}
    </section>
  );
}
