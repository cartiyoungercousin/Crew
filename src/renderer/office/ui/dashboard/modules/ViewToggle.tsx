// List | Modules: the Dashboard's two layouts of the same agents.

import { LayoutGrid, LayoutList } from 'lucide-react';
import { DASH_VIEWS, type DashView } from '@shared/dashModules/prefs';
import { Icon } from '../../../../shared/theme/Icon';
import { tip } from '../../../../shared/theme/TooltipHost';
import { setDashView, useDashView } from './modulesPrefs';

const VIEWS: Record<DashView, { label: string; icon: typeof LayoutList; hint: string }> = {
  list: { label: 'List', icon: LayoutList, hint: 'A row for each agent, grouped by project' },
  modules: {
    label: 'Modules',
    icon: LayoutGrid,
    hint: 'Panels with charts, for tracking a large project at a glance',
  },
};

export function ViewToggle() {
  const view = useDashView();
  return (
    <div className="segmented mod-viewtoggle" role="radiogroup" aria-label="Dashboard layout">
      {DASH_VIEWS.map((id) => {
        const { label, icon, hint } = VIEWS[id];
        return (
          <label key={id} {...tip(hint, { side: 'bottom' })}>
            <input
              type="radio"
              name="dash-layout"
              checked={view === id}
              onChange={() => setDashView(id)}
              aria-label={label}
            />
            <span>
              <Icon icon={icon} />
              {label}
            </span>
          </label>
        );
      })}
    </div>
  );
}
