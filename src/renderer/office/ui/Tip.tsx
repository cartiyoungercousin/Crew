import type { ReactNode } from 'react';
import { tip } from '../../shared/theme/TooltipHost';

interface Props {
  text: string;
  side?: 'top' | 'bottom' | 'left' | 'right';
  kbd?: string;
  children: ReactNode;
  className?: string;
}

export function Tip({ text, side, kbd, children, className }: Props) {
  return (
    <span className={className ? `tip ${className}` : 'tip'} {...tip(text, { side, kbd })}>
      {children}
    </span>
  );
}
