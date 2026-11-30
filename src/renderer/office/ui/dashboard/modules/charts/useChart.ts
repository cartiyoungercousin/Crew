// Two small hooks every chart shares

import {
  useCallback,
  useState,
  useSyncExternalStore,
  type FocusEvent,
  type KeyboardEvent,
} from 'react';

export function useBox(minHeight: number): [(el: HTMLElement | null) => void, number, number] {
  const [el, setEl] = useState<HTMLElement | null>(null);
  const subscribe = useCallback(
    (notify: () => void) => {
      if (!el || typeof ResizeObserver === 'undefined') return () => undefined;
      const observer = new ResizeObserver(notify);
      observer.observe(el);
      return () => observer.disconnect();
    },
    [el],
  );
  // one number carries both sizes (a snapshot must be a stable value): width * 10000 + height
  const packed = useSyncExternalStore(
    subscribe,
    () => {
      if (!el) return 0;
      const r = el.getBoundingClientRect();
      return Math.round(r.width) * 10_000 + Math.min(9999, Math.round(r.height));
    },
    () => 0,
  );
  return [setEl, Math.floor(packed / 10_000), Math.max(minHeight, packed % 10_000)];
}

export interface Active {
  index: number | null;
  set: (index: number | null) => void;
  keys: {
    tabIndex: 0;
    onKeyDown: (e: KeyboardEvent<HTMLElement>) => void;
    onFocus: (e: FocusEvent<HTMLElement>) => void;
    onBlur: () => void;
  };
}

export function useActive(count: number): Active {
  const [raw, setRaw] = useState<number | null>(null);
  const index = raw !== null && raw >= 0 && raw < count ? raw : null;
  const keys: Active['keys'] = {
    tabIndex: 0,
    onKeyDown: (e) => {
      if (count === 0) return;
      if (e.key === 'Escape') {
        setRaw(null);
        return;
      }
      const at = index ?? (e.key === 'ArrowLeft' ? count : -1);
      let next: number;
      switch (e.key) {
        case 'ArrowRight':
          next = Math.min(count - 1, at + 1);
          break;
        case 'ArrowLeft':
          next = Math.max(0, at - 1);
          break;
        case 'Home':
          next = 0;
          break;
        case 'End':
          next = count - 1;
          break;
        default:
          return;
      }
      e.preventDefault();
      setRaw(next);
    },
    onFocus: (e) => {
      if (count > 0 && e.currentTarget.matches(':focus-visible')) setRaw(count - 1);
    },
    onBlur: () => setRaw(null),
  };
  return { index, set: setRaw, keys };
}
