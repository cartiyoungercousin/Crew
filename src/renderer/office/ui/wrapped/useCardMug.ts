// The little coffee mug behind the card's text: the landing page's own character, one still for
// each look.

import { useEffect, useState } from 'react';
import type { CardTheme } from './wrappedState';
import darkUrl from './mug-dark.webp?inline';
import lightUrl from './mug-light.webp?inline';

const URLS: Readonly<Record<CardTheme, string>> = { light: lightUrl, dark: darkUrl };
const loading = new Map<CardTheme, Promise<HTMLImageElement | null>>();

// The mug for a look, ready to draw.
export function loadCardMug(theme: CardTheme): Promise<HTMLImageElement | null> {
  let wait = loading.get(theme);
  if (!wait) {
    const img = new Image();
    img.src = URLS[theme];
    wait = img.decode().then(
      () => img,
      () => null,
    );
    loading.set(theme, wait);
  }
  return wait;
}

// The mug for the look on screen, or null while it is on its way.
export function useCardMug(theme: CardTheme): HTMLImageElement | null {
  const [loaded, setLoaded] = useState<{ theme: CardTheme; img: HTMLImageElement | null } | null>(
    null,
  );
  useEffect(() => {
    let live = true;
    void loadCardMug(theme).then((img) => {
      if (live) setLoaded({ theme, img });
    });
    return () => {
      live = false;
    };
  }, [theme]);
  return loaded?.theme === theme ? loaded.img : null;
}
