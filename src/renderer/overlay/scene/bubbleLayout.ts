// Where the chat bubble goes in the full-window overlay

export const BUBBLE_WIDTH = 340;
export const BUBBLE_HEIGHT = 380;
export const BUBBLE_MIN_HEIGHT = 220;
export const BUBBLE_MARGIN = 8;
// Gap between the buddy and the bubble's tail tip.
export const BUBBLE_TAIL = 12;
const TAIL_INSET = 30;

export interface BubbleAnchor {
  x: number;
  /** top of the thing to stay clear of (the buddy plus its label) and its bottom */
  top: number;
  bottom: number;
}

export interface BubblePlacement {
  left: number;
  top: number;
  width: number;
  height: number;
  // Which side of the buddy the bubble is on: 'above' puts the tail on the bubble's bottom edge.
  side: 'above' | 'below';
  // Where the tail sits, measured from the bubble's left edge.
  tailX: number;
}

export function placeBubble(
  anchor: BubbleAnchor,
  win: { width: number; height: number },
  size: { width: number; height: number } = { width: BUBBLE_WIDTH, height: BUBBLE_HEIGHT },
): BubblePlacement {
  const width = Math.min(size.width, Math.max(160, win.width - 2 * BUBBLE_MARGIN));
  const roomAbove = anchor.top - BUBBLE_TAIL - BUBBLE_MARGIN;
  const roomBelow = win.height - anchor.bottom - BUBBLE_TAIL - BUBBLE_MARGIN;
  // Prefer above; go below when above cannot hold a usable bubble and below can hold more.
  const side: 'above' | 'below' =
    roomAbove >= Math.min(size.height, 300) || roomAbove >= roomBelow ? 'above' : 'below';
  const room = side === 'above' ? roomAbove : roomBelow;
  const height = Math.max(
    Math.min(BUBBLE_MIN_HEIGHT, win.height - 2 * BUBBLE_MARGIN),
    Math.min(size.height, Math.floor(room)),
  );
  const maxLeft = win.width - BUBBLE_MARGIN - width;
  const left = Math.max(BUBBLE_MARGIN, Math.min(maxLeft, anchor.x - width / 2));
  const top =
    side === 'above'
      ? Math.max(BUBBLE_MARGIN, anchor.top - BUBBLE_TAIL - height)
      : Math.min(win.height - BUBBLE_MARGIN - height, anchor.bottom + BUBBLE_TAIL);
  const tailX = Math.max(TAIL_INSET, Math.min(width - TAIL_INSET, anchor.x - left));
  return { left, top, width, height, side, tailX };
}
