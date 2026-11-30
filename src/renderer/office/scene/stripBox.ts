// Where the "Needs you" chips under the toolbar end

import { TOOLBAR_SAFE_TOP } from './bubblePlacement';

export interface StripBox {
  right: number;
  bottom: number;
}

const GAP = 8;
let box: StripBox | null = null;

export const setStripBox = (next: StripBox | null): void => {
  box = next;
};
export const stripBox = (): StripBox | null => box;

/** The top a bubble whose left edge is `left` must keep free */
export function bubbleTop(left: number, strip: StripBox | null): number {
  return strip !== null && left < strip.right + GAP
    ? Math.max(TOOLBAR_SAFE_TOP, strip.bottom + GAP)
    : TOOLBAR_SAFE_TOP;
}
