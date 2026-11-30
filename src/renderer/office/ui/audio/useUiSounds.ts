import { useEffect, useRef } from 'react';
import { usePlayUi } from './AudioUiContext';
import { noteGesture } from '../feedback/gesture';

const PRESSABLE = 'button, [role="button"], [role="menuitem"], summary';
// Controls that tick softly when the pointer arrives.
const HOVERABLE = `${PRESSABLE}, select, .select, .switch-row, .option, .segmented label`;
const SILENT = '[data-silent], input[type="range"], input[type="checkbox"], input[type="radio"]';
/** A hover tick at most this often, and never twice in a row on the same control */
export const HOVER_GAP_MS = 90;

export function useUiSounds(): void {
  const playUi = usePlayUi();
  const playRef = useRef(playUi);
  useEffect(() => {
    playRef.current = playUi;
  }, [playUi]);

  useEffect(() => {
    let lastHover = 0;
    let lastHoverTarget: Element | null = null;
    const closestOf = (event: Event, selector: string): Element | null =>
      event.target instanceof Element ? event.target.closest(selector) : null;
    const disabled = (el: Element) =>
      (el as HTMLButtonElement).disabled === true || el.getAttribute('aria-disabled') === 'true';

    const onDown = (e: PointerEvent) => {
      noteGesture();
      if (e.button !== 0) return;
      const el = closestOf(e, PRESSABLE);
      if (!el || disabled(el) || el.closest(SILENT)) return;
      playRef.current('press');
    };
    const onOver = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      const el = closestOf(e, HOVERABLE);
      if (!el || el === lastHoverTarget || disabled(el) || el.closest(SILENT)) return;
      lastHoverTarget = el;
      const now = performance.now();
      if (now - lastHover < HOVER_GAP_MS) return;
      lastHover = now;
      playRef.current('hover');
    };
    const onOut = (e: PointerEvent) => {
      if (lastHoverTarget && !lastHoverTarget.contains(e.relatedTarget as Node | null)) {
        lastHoverTarget = null;
      }
    };
    const onKey = () => noteGesture();
    const onChange = (e: Event) => {
      const el = e.target;
      if (!(el instanceof HTMLInputElement)) return;
      if (el.type !== 'checkbox' && el.type !== 'radio') return;
      if (el.closest('[data-silent]')) return;
      // a switch turning on (or a radio choosing) rises, turning off falls (the Classic style has
      // one sound for both)
      playRef.current(el.type === 'radio' || el.checked ? 'toggleOn' : 'toggleOff');
    };
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('pointerover', onOver, true);
    document.addEventListener('pointerout', onOut, true);
    document.addEventListener('change', onChange, true);
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('pointerover', onOver, true);
      document.removeEventListener('pointerout', onOut, true);
      document.removeEventListener('change', onChange, true);
    };
  }, []);
}

export function usePanelSounds(open: boolean, enabled = true): void {
  const playUi = usePlayUi();
  const playRef = useRef(playUi);
  useEffect(() => {
    playRef.current = playUi;
  }, [playUi]);
  const previous = useRef<boolean | null>(null);
  useEffect(() => {
    if (!enabled) return;
    const before = previous.current;
    previous.current = open;
    if (before === null) {
      if (open) playRef.current('panelOpen');
    } else if (before !== open) {
      playRef.current(open ? 'panelOpen' : 'panelClose');
    }
  }, [open, enabled]);
}
