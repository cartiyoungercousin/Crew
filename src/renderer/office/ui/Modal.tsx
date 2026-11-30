import { useEffect, useId, type FormEvent, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { Icon } from '../../shared/theme/Icon';
import { tip } from '../../shared/theme/TooltipHost';
import { BackLink } from './nav/BackLink';

interface Props {
  title: string;
  subtitle?: ReactNode;
  // Escape, the close button and (unless `modalBusy`) a click outside call this.
  onClose: () => void;
  busy?: boolean;
  /** A form: Enter submits it. The footer's primary button should be type="submit". */
  onSubmit?: (event: FormEvent) => void;
  footer?: ReactNode;
  back?: boolean;
  wide?: boolean;
  className?: string;
  children: ReactNode;
}

export function Modal({
  title,
  subtitle,
  onClose,
  busy = false,
  onSubmit,
  footer,
  wide = false,
  back = false,
  className,
  children,
}: Props) {
  const titleId = useId();

  // Escape closes (unless busy); focus returns to whatever opened the dialog
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, [busy, onClose]);

  const Shell = onSubmit ? 'form' : 'div';
  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <Shell
        className={`modal${wide ? ' modal-wide' : ''}${className ? ` ${className}` : ''}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        {...(onSubmit ? { onSubmit } : {})}
      >
        <header className="modal-head">
          {back && <BackLink panel className="modal-back" />}
          <div className="modal-titles">
            <h2 id={titleId}>{title}</h2>
            {subtitle && <p className="muted small">{subtitle}</p>}
          </div>
          <button
            type="button"
            className="ghost icon-button compact"
            onClick={onClose}
            disabled={busy}
            aria-label="Close"
            {...tip('Close')}
          >
            <Icon icon={X} />
          </button>
        </header>
        <div className="modal-body">{children}</div>
        {footer && <footer className="modal-actions">{footer}</footer>}
      </Shell>
    </div>
  );
}
