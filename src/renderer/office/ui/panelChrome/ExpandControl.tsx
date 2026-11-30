import { Fullscreen, Maximize2, Minimize2 } from 'lucide-react';
import { formatAccelerator } from '../../../shared/copy';
import { Icon } from '../../../shared/theme/Icon';
import { tip } from '../../../shared/theme/TooltipHost';
import { EXPAND_HOTKEY, expandLabel, nextSize, type PanelSize } from './panelModel';

interface Props {
  size: PanelSize;
  onChange: (size: PanelSize) => void;
  subject: string;
  levels?: 2 | 3;
  className?: string;
}

const WORD = { Expand: 'Expand', 'Fill the window': 'Fill', 'Restore size': 'Restore' } as const;

export function ExpandControl({ size, onChange, subject, levels = 2, className }: Props) {
  const isMac = typeof navigator !== 'undefined' && /Mac/i.test(navigator.platform);
  const label = expandLabel(size, levels);
  const next = nextSize(size, levels);
  const glyph = next === 'normal' ? Minimize2 : next === 'large' ? Maximize2 : Fullscreen;
  return (
    <button
      type="button"
      className={`ghost icon-button compact panel-expand${className ? ` ${className}` : ''}`}
      aria-label={`${label}: ${subject}`}
      aria-pressed={size !== 'normal'}
      data-word={WORD[label as keyof typeof WORD]}
      data-size={size}
      onClick={() => onChange(next)}
      {...tip(label, { side: 'bottom', kbd: formatAccelerator(EXPAND_HOTKEY, isMac) })}
    >
      <Icon icon={glyph} />
    </button>
  );
}
