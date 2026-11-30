import { useEffect, useRef } from 'react';

export const captureState = { interactive: false };

export interface ClickThroughOptions {
  sceneHit?: (x: number, y: number) => boolean;
  // true while the user is dragging a buddy: the window must keep the mouse however fast the
  // pointer moves
  hold?: () => boolean;
  releaseSignal?: number;
}

export function useClickThrough({ sceneHit, hold, releaseSignal }: ClickThroughOptions): void {
  const release = useRef<() => void>(() => undefined);
  useEffect(() => {
    release.current();
  }, [releaseSignal]);

  useEffect(() => {
    let interactive = false;

    const setInteractive = (next: boolean) => {
      if (next === interactive) return; // only talk to main when something changed
      interactive = next;
      captureState.interactive = next;
      window.crew.setOverlayInteractive(next);
    };

    const onMouseMove = (event: MouseEvent) => {
      // Mid-drag the window keeps the mouse (the buddy follows the pointer a beat behind it).
      if (hold?.()) {
        document.documentElement.style.cursor = 'grabbing';
        setInteractive(true);
        return;
      }
      // A button held while the pointer crosses the overlay is a drag that began in another app
      if (event.buttons !== 0 && !interactive) {
        document.documentElement.style.cursor = '';
        return;
      }
      const element = document.elementFromPoint(event.clientX, event.clientY);
      const overDom = element?.closest('[data-hit]') != null;
      const overMini = !overDom && (sceneHit?.(event.clientX, event.clientY) ?? false);
      document.documentElement.style.cursor = overMini ? 'grab' : '';
      setInteractive(overDom || overMini);
    };
    release.current = () => setInteractive(false);
    // Cursor left the window entirely
    const onMouseLeave = () => {
      if (!hold?.()) setInteractive(false);
    };

    document.addEventListener('mousemove', onMouseMove);
    document.documentElement.addEventListener('mouseleave', onMouseLeave);
    return () => {
      document.removeEventListener('mousemove', onMouseMove);
      document.documentElement.removeEventListener('mouseleave', onMouseLeave);
      document.documentElement.style.cursor = '';
      setInteractive(false);
    };
  }, [sceneHit, hold]);
}
