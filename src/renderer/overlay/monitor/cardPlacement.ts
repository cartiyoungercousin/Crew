// Where the hover card goes

export const CARD_WIDTH = 332;
export const CARD_MARGIN = 8;
/** Gap between the buddy (plus its label) and the card's tail tip */
export const CARD_GAP = 12;
const TAIL_INSET = 28;
export const CARD_MAX_HEIGHT = 680;
const COMFORTABLE = 260;

export interface CardAnchor {
  /** x the tail points at (window px) */
  x: number;
  top: number;
  bottom: number;
}

export interface CardPlacement {
  left: number;
  width: number;
  side: 'above' | 'below';
  // 'above': distance from the window's BOTTOM edge to the card's bottom edge. 'below': distance
  // from the TOP
  edge: number;
  maxHeight: number;
  tailX: number;
}

export function placeCard(
  anchor: CardAnchor,
  win: { width: number; height: number },
): CardPlacement {
  const width = Math.min(CARD_WIDTH, Math.max(180, win.width - 2 * CARD_MARGIN));
  const roomAbove = anchor.top - CARD_GAP - CARD_MARGIN;
  const roomBelow = win.height - anchor.bottom - CARD_GAP - CARD_MARGIN;
  const side: 'above' | 'below' =
    roomAbove >= COMFORTABLE || roomAbove >= roomBelow ? 'above' : 'below';
  const room = Math.max(120, Math.floor(side === 'above' ? roomAbove : roomBelow));
  const left = Math.max(
    CARD_MARGIN,
    Math.min(win.width - CARD_MARGIN - width, Math.round(anchor.x - width / 2)),
  );
  return {
    left,
    width,
    side,
    edge: Math.round(
      side === 'above' ? win.height - (anchor.top - CARD_GAP) : anchor.bottom + CARD_GAP,
    ),
    maxHeight: Math.min(CARD_MAX_HEIGHT, room),
    tailX: Math.max(TAIL_INSET, Math.min(width - TAIL_INSET, Math.round(anchor.x - left))),
  };
}
