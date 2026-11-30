// has the fine metal of the card on screen made while the rough one is shown (cardMaterial.ts)

import { useEffect, useState } from 'react';
import type { CardFaceSide } from './cardField';
import { materialReady, prepareMaterial, type MaterialSpec } from './cardMaterial';

export interface WantedMaterial extends Omit<MaterialSpec, 'side'> {
  side: CardFaceSide | 'both';
}

export function useCardMaterial(want: WantedMaterial | null): number {
  const [ready, setReady] = useState(0);
  const { card, theme, format, side, k } = want ?? {};
  useEffect(() => {
    if (card === undefined || !theme || !format || !side) return;
    let stop = (): void => undefined;
    const spec = (s: CardFaceSide): MaterialSpec => ({
      card,
      theme,
      format,
      side: s,
      ...(k === undefined ? {} : { k }),
    });
    const make = (sides: readonly CardFaceSide[]): void => {
      const [first, ...rest] = sides.filter((s) => !materialReady(spec(s)));
      if (!first) return;
      stop = prepareMaterial(spec(first), () => {
        setReady((n) => n + 1);
        make(rest);
      });
    };
    make(side === 'both' ? ['front', 'back'] : [side]);
    return () => stop();
  }, [card, theme, format, side, k]);
  return ready;
}
