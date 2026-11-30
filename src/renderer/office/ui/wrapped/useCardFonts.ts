import { useEffect, useState } from 'react';

const WEIGHTS = [500, 600, 650, 700];
let ready: Promise<void> | null = null;

function loadFonts(): Promise<void> {
  if (ready) return ready;
  const fonts = typeof document !== 'undefined' ? document.fonts : undefined;
  ready = fonts
    ? Promise.all(WEIGHTS.map((w) => fonts.load(`${w} 24px "Figtree Variable"`))).then(
        () => undefined,
        () => undefined,
      )
    : Promise.resolve();
  return ready;
}

let done = false;

export function useCardFonts(): boolean {
  const [ok, setOk] = useState(done);
  useEffect(() => {
    if (done) return;
    let live = true;
    void loadFonts().then(() => {
      done = true;
      if (live) setOk(true);
    });
    return () => {
      live = false;
    };
  }, []);
  return ok;
}
