// A small confirm over the house (Crew House C8, C9)

import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import type { BuildStore } from '../build/BuildStore';

export interface ConfirmProps {
  title: string;
  lines: string[];
  confirmLabel: string;
  cancelLabel?: string;
  messageOnly?: boolean;
  danger?: boolean;
  busy?: boolean;
  store?: BuildStore;
  onConfirm(): void;
  onCancel(): void;
}

export function ConfirmDialog(p: ConfirmProps) {
  // the handlers change every render; the listener must not (it would reset `modal` each time and
  // loop the HUD)
  const latest = useRef(p);
  useEffect(() => {
    latest.current = p;
  });
  const { store } = p;
  useEffect(() => {
    store?.set({ modal: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const cur = latest.current;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        cur.onCancel();
      } else if (e.key === 'Enter') {
        if (cur.danger) return;
        e.preventDefault();
        e.stopPropagation();
        if (!cur.busy) (cur.messageOnly ? cur.onCancel : cur.onConfirm)();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      store?.set({ modal: false });
    };
  }, [store]);
  // over the whole house, not just the panel that asked (a drawer clips what it holds)
  const host = document.querySelector('.house-stage') ?? document.body;
  return createPortal(
    <div
      className="cd-scrim"
      role="presentation"
      onMouseDown={(e) => e.target === e.currentTarget && p.onCancel()}
    >
      <div className="cd-card" role="alertdialog" aria-label={p.title} aria-modal="true">
        <div className="cd-title">{p.title}</div>
        {p.lines.map((l, i) => (
          <p key={i} className="cd-line">
            {l}
          </p>
        ))}
        <div className="cd-actions">
          {!p.messageOnly && (
            <button
              type="button"
              className={p.danger ? 'danger' : undefined}
              disabled={p.busy}
              onClick={p.onConfirm}
              autoFocus={!p.danger}
            >
              {p.confirmLabel}
            </button>
          )}
          <button
            type="button"
            className={p.messageOnly ? undefined : 'ghost'}
            onClick={p.onCancel}
            autoFocus={p.messageOnly || p.danger}
          >
            {p.messageOnly ? p.confirmLabel : (p.cancelLabel ?? 'Cancel')}
          </button>
        </div>
      </div>
    </div>,
    host,
  );
}
