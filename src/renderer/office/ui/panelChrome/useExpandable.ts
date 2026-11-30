// Wires an open panel into the one keyboard handler for expanding

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ExpandStack,
  isExpandHotkey,
  nextSize,
  type Expandable,
  type PanelSize,
} from './panelModel';

const stack = new ExpandStack();
let listening = false;

function onKeyDown(e: KeyboardEvent): void {
  if (isExpandHotkey(e)) {
    if (stack.toggleTop()) {
      e.preventDefault();
      e.stopPropagation();
    }
    return;
  }
  if (e.key !== 'Escape' || e.defaultPrevented) return;
  // a dialog on top owns Esc (unless the expanded panel is that dialog), and so does a queued
  // message being edited
  if (document.querySelector('.modal-backdrop') && !stack.top()?.modal) return;
  const target = e.target;
  if (target instanceof HTMLElement && target.closest('[data-editing="true"]')) return;
  if (stack.escape()) {
    e.preventDefault();
    e.stopPropagation();
  }
}

export function registerExpandable(entry: Expandable): () => void {
  const off = stack.push(entry);
  if (!listening) {
    listening = true;
    window.addEventListener('keydown', onKeyDown, true);
  }
  return () => {
    off();
    if (stack.size === 0 && listening) {
      listening = false;
      window.removeEventListener('keydown', onKeyDown, true);
    }
  };
}

interface Options {
  enabled?: boolean;
  modal?: boolean;
}

export function useExpandable(
  id: string,
  size: PanelSize,
  setSize: (size: PanelSize) => void,
  levels: 2 | 3,
  { enabled = true, modal = false }: Options = {},
): void {
  const sizeRef = useRef(size);
  useEffect(() => {
    sizeRef.current = size;
  });
  useEffect(() => {
    if (!enabled) return;
    return registerExpandable({
      id,
      isExpanded: () => sizeRef.current !== 'normal',
      toggle: () => setSize(nextSize(sizeRef.current, levels)),
      restore: () => setSize('normal'),
      modal,
    });
  }, [id, levels, setSize, enabled, modal]);
}

export function usePanelSize(
  id: string,
  options: Options = {},
): { size: PanelSize; setSize: (size: PanelSize) => void; expanded: boolean } {
  const [size, setSizeState] = useState<PanelSize>('normal');
  const setSize = useCallback((next: PanelSize) => setSizeState(next), []);
  useExpandable(id, size, setSize, 2, options);
  return { size, setSize, expanded: size !== 'normal' };
}
