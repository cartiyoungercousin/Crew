import { ArrowLeft } from 'lucide-react';
import { Icon } from '../../../shared/theme/Icon';
import { tip } from '../../../shared/theme/TooltipHost';
import { navBack, useBackInfo } from './navStore';

export function BackLink({ className, panel = false }: { className?: string; panel?: boolean }) {
  const back = useBackInfo();
  // the page's Back waits while a panel is open over it: the panel's own Back (panel) is the one
  // that applies then
  if (!back || (!panel && back.panelOpen)) return null;
  const isMac = typeof navigator !== 'undefined' && /Mac/i.test(navigator.platform);
  return (
    <button
      type="button"
      className={`ghost compact nav-back${className ? ` ${className}` : ''}`}
      onClick={() => navBack()}
      data-testid="nav-back"
      aria-label={back.text}
      {...tip(back.text, { side: 'bottom', kbd: isMac ? 'Option+Left' : 'Alt+Left' })}
    >
      <Icon icon={ArrowLeft} />
      <span className="nav-back-text">{back.text}</span>
    </button>
  );
}
