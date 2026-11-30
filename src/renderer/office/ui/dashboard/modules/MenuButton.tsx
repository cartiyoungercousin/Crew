import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Check, type LucideIcon } from 'lucide-react';
import { Icon } from '../../../../shared/theme/Icon';

export interface MenuItem {
  id: string;
  label: string;
  icon?: LucideIcon;
  // Present = a switch (role menuitemcheckbox) that shows whether it is on.
  checked?: boolean;
  disabled?: boolean;
  /** A small line under the label ("No data yet") */
  hint?: string;
  separatorBefore?: boolean;
  badge?: string | number;
  kbd?: string;
  onSelect: () => void;
}

interface Props {
  label: string;
  /** what is drawn on the button: an icon, or words */
  children: ReactNode;
  items: readonly MenuItem[];
  className?: string;
  align?: 'start' | 'end';
  menuLabel?: string;
  tipText?: string;
  tipSide?: 'top' | 'bottom';
  /** named test hook */
  testId?: string;
}

const MENU_W = 220;
const MENU_W_KBD = 320;
const MENU_W_HINT = 272;

export function MenuButton({
  label,
  children,
  items,
  className,
  align = 'end',
  menuLabel,
  tipText,
  tipSide,
  testId,
}: Props) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top?: number; bottom?: number; left: number } | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const width = items.some((item) => item.kbd)
    ? MENU_W_KBD
    : items.some((item) => item.hint)
      ? MENU_W_HINT
      : MENU_W;

  const show = () => {
    const r = button.current?.getBoundingClientRect();
    if (!r) return;
    const left = Math.max(
      8,
      Math.min(window.innerWidth - width - 8, align === 'end' ? r.right - width : r.left),
    );
    const below = window.innerHeight - r.bottom;
    setPos(
      below < items.length * 36 + 24 && r.top > below
        ? { bottom: window.innerHeight - r.top + 4, left }
        : { top: r.bottom + 4, left },
    );
    setOpen(true);
  };
  const close = (refocus: boolean) => {
    setOpen(false);
    if (refocus) button.current?.focus();
  };

  useEffect(() => {
    if (!open) return;
    menu.current
      ?.querySelector<HTMLElement>('[role^="menuitem"]:not([aria-disabled="true"])')
      ?.focus();
    const away = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!menu.current?.contains(t) && !button.current?.contains(t)) setOpen(false);
    };
    const leave = () => setOpen(false);
    document.addEventListener('pointerdown', away, true);
    window.addEventListener('resize', leave);
    window.addEventListener('scroll', leave, true);
    return () => {
      document.removeEventListener('pointerdown', away, true);
      window.removeEventListener('resize', leave);
      window.removeEventListener('scroll', leave, true);
    };
  }, [open]);

  const onMenuKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const all = [
      ...e.currentTarget.querySelectorAll<HTMLElement>(
        '[role^="menuitem"]:not([aria-disabled="true"])',
      ),
    ];
    const at = all.indexOf(document.activeElement as HTMLElement);
    const go = (i: number) => {
      e.preventDefault();
      all[(i + all.length) % all.length]?.focus();
    };
    if (e.key === 'ArrowDown') go(at + 1);
    else if (e.key === 'ArrowUp') go(at - 1);
    else if (e.key === 'Home') go(0);
    else if (e.key === 'End') go(all.length - 1);
    else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close(true);
    } else if (e.key === 'Tab') close(false);
  };

  return (
    <>
      <button
        type="button"
        ref={button}
        className={className ?? 'ghost compact mod-menu-btn'}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={label}
        data-tip={tipText ?? label}
        {...(tipSide ? { 'data-tip-side': tipSide } : {})}
        {...(testId ? { 'data-testid': testId } : {})}
        onClick={() => (open ? close(false) : show())}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' && !open) {
            e.preventDefault();
            show();
          }
        }}
      >
        {children}
      </button>
      {open && pos && (
        <div
          ref={menu}
          className="mod-menu"
          role="menu"
          aria-label={menuLabel ?? label}
          style={{ ...pos, width }}
          data-place={pos.top !== undefined ? 'below' : 'above'}
          data-align={align}
          onKeyDown={onMenuKey}
        >
          {items.map((item) => (
            <div
              key={item.id}
              role="none"
              className="mod-menu-row"
              data-sep={item.separatorBefore ? 'true' : undefined}
            >
              <button
                type="button"
                role={item.checked !== undefined ? 'menuitemcheckbox' : 'menuitem'}
                aria-checked={item.checked}
                aria-disabled={item.disabled || undefined}
                className="mod-menu-item"
                tabIndex={-1}
                onClick={() => {
                  if (item.disabled) return;
                  item.onSelect();
                  if (item.checked === undefined) close(true);
                }}
              >
                <span className="mod-menu-mark">
                  {item.checked ? (
                    <Icon icon={Check} />
                  ) : item.icon ? (
                    <Icon icon={item.icon} />
                  ) : null}
                </span>
                <span className="mod-menu-text">
                  {item.label}
                  {item.hint && <span className="mod-menu-hint">{item.hint}</span>}
                </span>
                {item.badge !== undefined && <span className="mod-menu-badge">{item.badge}</span>}
                {item.kbd && <kbd className="mod-menu-kbd">{item.kbd}</kbd>}
              </button>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
