// The Modules view's controls, the filters of its header (DashHeader)

import { Monitor, Moon, SlidersHorizontal, Sun } from 'lucide-react';
import {
  MODULE_PANELS,
  MODULE_PERIODS,
  MODULE_SCHEMES,
  NEED_HINT,
  PANEL_NEEDS,
  PANEL_TITLE,
  PERIOD_TEXT,
  isAvailable,
  isCustomLayout,
  resetLayout,
  setCost,
  togglePanel,
  type Availability,
  type ModuleScheme,
  type ModulesPrefs,
} from '@shared/dashModules/prefs';
import { Icon } from '../../../../shared/theme/Icon';
import { tip } from '../../../../shared/theme/TooltipHost';
import { MenuButton, type MenuItem } from './MenuButton';
import { editPrefs, setPeriod, setScheme } from './modulesPrefs';

const SCHEME: Record<ModuleScheme, { label: string; icon: typeof Sun; hint: string }> = {
  light: { label: 'Light', icon: Sun, hint: 'Light, like the rest of Crew' },
  dark: { label: 'Dark', icon: Moon, hint: 'Dark, for a second monitor' },
  system: { label: 'System', icon: Monitor, hint: 'Follow the system' },
};

interface Props {
  prefs: ModulesPrefs;
  availability: Availability;
}

export function ModulesBar({ prefs, availability }: Props) {
  const items: MenuItem[] = MODULE_PANELS.map((id): MenuItem => {
    if (id === 'cost') {
      // opt-in: the panel is only drawn when the user turns the estimate on, and the menu says what
      // it is
      return {
        id,
        label: PANEL_TITLE[id],
        checked: prefs.cost && !prefs.hidden.includes(id),
        hint: 'API-equivalent estimate, not a bill',
        onSelect: () => editPrefs((p) => setCost(p, !p.cost)),
      };
    }
    const missing = PANEL_NEEDS[id] !== null && !isAvailable(id, availability);
    const hint = missing ? NEED_HINT[PANEL_NEEDS[id]!] : undefined;
    return {
      id,
      label: PANEL_TITLE[id],
      checked: !prefs.hidden.includes(id),
      ...(hint !== undefined ? { hint } : {}),
      onSelect: () => editPrefs((p) => togglePanel(p, id)),
    };
  });
  if (isCustomLayout(prefs)) {
    items.push({
      id: 'reset',
      label: 'Reset layout',
      separatorBefore: true,
      onSelect: () => editPrefs(resetLayout),
    });
  }
  return (
    <div className="mod-bar" data-testid="modules-bar">
      <div
        className="segmented mod-period-switch"
        role="radiogroup"
        aria-label="Period for the charts"
        {...tip('Keys 1, 2 and 3', { side: 'bottom' })}
      >
        {MODULE_PERIODS.map((id) => (
          <label key={id}>
            <input
              type="radio"
              name="mod-period"
              checked={prefs.period === id}
              onChange={() => setPeriod(id)}
              aria-label={PERIOD_TEXT[id].long}
            />
            <span>{PERIOD_TEXT[id].short}</span>
          </label>
        ))}
      </div>
      <MenuButton
        label="Choose which panels show"
        menuLabel="Panels"
        align="start"
        items={items}
        className="ghost compact mod-panels-btn"
      >
        <Icon icon={SlidersHorizontal} />
        Panels
      </MenuButton>
      <div className="segmented mod-scheme-switch" role="radiogroup" aria-label="Appearance">
        {MODULE_SCHEMES.map((id) => (
          <label key={id} {...tip(SCHEME[id].hint, { side: 'bottom' })}>
            <input
              type="radio"
              name="mod-scheme"
              checked={prefs.scheme === id}
              onChange={() => setScheme(id)}
              aria-label={SCHEME[id].label}
            />
            <span>
              <Icon icon={SCHEME[id].icon} />
            </span>
          </label>
        ))}
      </div>
    </div>
  );
}
