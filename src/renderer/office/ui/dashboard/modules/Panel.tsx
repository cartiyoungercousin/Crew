// The frame every Modules panel wears

import { memo, useId, type CSSProperties, type ReactNode } from 'react';
import { ArrowLeft, ArrowRight, EyeOff, Info, Maximize2, Minimize2, Ellipsis } from 'lucide-react';
import { movePanel, toggleWide, togglePanel, type ModulePanelId } from '@shared/dashModules/prefs';
import { Icon } from '../../../../shared/theme/Icon';
import { tip } from '../../../../shared/theme/TooltipHost';
import { ExpandControl } from '../../panelChrome/ExpandControl';
import { isExpandHotkey, type PanelSize } from '../../panelChrome/panelModel';
import { useExpandable } from '../../panelChrome/useExpandable';
import { setExpandedPanel, useIsPanelExpanded } from './expandedPanel';
import { MenuButton } from './MenuButton';
import { editPrefs } from './modulesPrefs';
import { useNav } from './nav';

export interface PanelLayout {
  wide: boolean;
  first: boolean;
  last: boolean;
  lg: number;
  md: number;
}

interface Props extends PanelLayout {
  id: ModulePanelId;
  title: string;
  period?: string;
  // A short line at the right of the header ("6 of 7 turns reported tokens").
  note?: ReactNode;
  count?: number;
  tone?: 'warn';
  info?: string;
  children: ReactNode;
}

function PanelFrame({
  id,
  title,
  period,
  note,
  count,
  tone,
  info,
  wide,
  first,
  last,
  lg,
  md,
  children,
}: Props) {
  const heading = useId();
  const { unavailable } = useNav();
  // the shared expand control
  const open = useIsPanelExpanded(id);
  const size: PanelSize = open ? 'large' : 'normal';
  const setSize = (next: PanelSize) => setExpandedPanel(next === 'normal' ? null : id);
  useExpandable(`module-${id}`, size, setSize, 2, { enabled: open });
  return (
    <section
      className="mod-panel"
      data-panel={id}
      data-wide={wide ? 'true' : undefined}
      data-tone={tone}
      data-expanded={open ? 'true' : undefined}
      style={{ '--s-lg': lg, '--s-md': md } as CSSProperties}
      aria-labelledby={heading}
      tabIndex={-1}
      onKeyDown={(e) => {
        // with a panel focused (and no other panel open) the shortcut expands it
        if (!open && isExpandHotkey(e.nativeEvent)) {
          e.preventDefault();
          setSize('large');
        }
      }}
    >
      <header className="mod-head">
        <h2 id={heading} className="mod-title">
          {title}
        </h2>
        {info && (
          <button
            type="button"
            className="mod-info"
            aria-label={`How ${title} is worked out: ${info}`}
            {...tip(info, { side: 'bottom' })}
          >
            <Icon icon={Info} size={14} />
          </button>
        )}
        {count !== undefined && count > 0 && <span className="mod-count">{count}</span>}
        {period && <span className="mod-period">{period}</span>}
        <span className="mod-head-gap" />
        {note && <span className="mod-note">{note}</span>}
        <ExpandControl size={size} onChange={setSize} subject={title} className="mod-expand" />
        <MenuButton
          label={`${title}: panel options`}
          menuLabel={`${title} panel`}
          items={[
            {
              id: 'wide',
              label: wide ? 'Back to normal width' : 'Make it full width',
              icon: wide ? Minimize2 : Maximize2,
              onSelect: () => editPrefs((p) => toggleWide(p, id)),
            },
            {
              id: 'earlier',
              label: 'Move earlier',
              icon: ArrowLeft,
              disabled: first,
              onSelect: () => editPrefs((p) => movePanel(p, id, -1, unavailable)),
            },
            {
              id: 'later',
              label: 'Move later',
              icon: ArrowRight,
              disabled: last,
              onSelect: () => editPrefs((p) => movePanel(p, id, 1, unavailable)),
            },
            {
              id: 'hide',
              label: 'Hide this panel',
              icon: EyeOff,
              separatorBefore: true,
              onSelect: () => editPrefs((p) => togglePanel(p, id)),
            },
          ]}
        >
          <Icon icon={Ellipsis} />
        </MenuButton>
      </header>
      <div className="mod-body">{children}</div>
    </section>
  );
}

export const Panel = memo(PanelFrame);

export function PanelEmpty({ children, loading = false }: { children: ReactNode; loading?: boolean }) {
  if (loading) {
    return (
      <div className="mod-skeleton" role="status">
        <span className="sr-only">{children}</span>
        <span className="skeleton mod-skeleton-figure" aria-hidden="true" />
        <span className="skeleton mod-skeleton-label" aria-hidden="true" />
        <span className="mod-skeleton-chart" aria-hidden="true">
          <span className="skeleton" />
          <span className="skeleton" />
          <span className="skeleton" />
          <span className="skeleton" />
          <span className="skeleton" />
          <span className="skeleton" />
        </span>
      </div>
    );
  }
  return <p className="mod-empty">{children}</p>;
}

// A figure with its name: "184k" over "Tokens". `-` stands for "no figure", never 0.
export function Stat({
  label,
  value,
  sub,
  tone,
}: {
  label: string;
  value: string;
  sub?: ReactNode;
  tone?: 'ok' | 'warn' | 'fail' | 'dim';
}) {
  return (
    <div className="mod-stat" data-tone={tone}>
      <dt>{label}</dt>
      <dd>{value}</dd>
      {sub && <div className="mod-stat-sub">{sub}</div>}
    </div>
  );
}
