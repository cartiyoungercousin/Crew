import type { ReactNode, SelectHTMLAttributes } from 'react';
import { ChevronDown } from 'lucide-react';
import { Icon } from '../../shared/theme/Icon';

type Props = SelectHTMLAttributes<HTMLSelectElement> & { children: ReactNode };

export function Select({ children, className, ...rest }: Props) {
  return (
    <span className={className ? `select ${className}` : 'select'}>
      <select {...rest}>{children}</select>
      <Icon icon={ChevronDown} />
    </span>
  );
}
