import {
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from 'react';
import { X } from 'lucide-react';
import { Icon } from '../../shared/theme/Icon';
import { tip } from '../../shared/theme/TooltipHost';
import { BackLink } from './nav/BackLink';
import { isTopModal, pushModal, tabTarget } from './modalStack';

const FOCUSABLE =
  'a[href], button, input:not([type="hidden"]), select, textarea, summary, [tabindex]:not([tabindex="-1"])';

function focusablesIn(root: Element | null): HTMLElement[] {
  if (!root) return [];
  return [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    (el) =>
      !(el as HTMLButtonElement).disabled &&
      !el.closest('[inert], [hidden]') &&
      el.getClientRects().length > 0 &&
      getComputedStyle(el).visibility !== 'hidden' &&
      el.getAttribute('tabindex') !== '-1',
  );
}

interface Props {
  title: string;
  subtitle?: ReactNode;
  onClose: () => void;
  // Something is in flight: the dialog cannot be dismissed.
  busy?: boolean;
  // A form: Enter submits it. The footer's primary button should be type="submit".
  onSubmit?: (event: FormEvent) => void;
  footer?: ReactNode;
  /** A page of its own (Settings, Sessions): the header carries "Back to <where you were>" */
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

  // Whatever had the focus when the dialog opened, read during the first render
  const [opener] = useState<HTMLElement | null>(() =>
    document.activeElement instanceof HTMLElement ? document.activeElement : null,
  );
  // The latest onClose, without re-registering anything when the parent draws again with a new
  // inline function.
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  });
  const [token] = useState(() => Symbol('modal'));

  // Only the newest open dialog answers Escape (with two open, one key used to close both).
  useEffect(() => pushModal(token), [token]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || busy || e.defaultPrevented || !isTopModal(token)) return;
      e.stopPropagation();
      closeRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, token]);
  // Focus goes back to what opened the dialog, once, when the dialog is gone (not on every draw of
  // the parent).
  useEffect(
    () => () => {
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    },
    [opener],
  );

  const shell = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const el = shell.current;
    if (!el || el.contains(document.activeElement)) return;
    // (never a footer button: an Enter or Space right after the dialog opens must not press Skip or
    // Delete)
    const first = focusablesIn(el.querySelector('.modal-body'))[0];
    (first ?? el).focus({ preventScroll: true });
  }, []);
  const onTab = (e: ReactKeyboardEvent) => {
    const el = shell.current;
    if (e.key !== 'Tab' || e.defaultPrevented || !el || !isTopModal(token)) return;
    // (a menu drawn outside the dialog still bubbles its keys here through React: those are not
    // ours)
    if (!(e.target instanceof Node) || !el.contains(e.target)) return;
    const items = focusablesIn(el);
    const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const target = tabTarget(items, active, e.shiftKey);
    if (!target) return;
    e.preventDefault();
    target.focus();
  };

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
        tabIndex={-1}
        ref={(el: HTMLElement | null) => {
          shell.current = el;
        }}
        onKeyDown={onTab}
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
