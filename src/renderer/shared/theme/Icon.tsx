import type { LucideIcon } from 'lucide-react';
import { ICON_SIZE, ICON_STROKE } from './tokens';

export type IconSize = keyof typeof ICON_SIZE | number;

interface Props {
  icon: LucideIcon;
  size?: IconSize;
  stroke?: number;
  className?: string;
}

export function Icon({ icon: Glyph, size = 'sm', stroke = ICON_STROKE, className }: Props) {
  const px = typeof size === 'number' ? size : ICON_SIZE[size];
  return (
    <Glyph
      size={px}
      strokeWidth={stroke}
      className={className ? `icon ${className}` : 'icon'}
      aria-hidden="true"
      focusable="false"
    />
  );
}
