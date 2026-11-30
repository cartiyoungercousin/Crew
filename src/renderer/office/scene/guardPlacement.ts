// Where the "Guard stepped in" bubble goes.

import type { Rect } from './bubbleStack';

export interface Point {
  x: number;
  y: number;
}

const overlaps = (a: Rect, b: Rect): boolean =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

export function characterBox(head: Point): Rect {
  return { x: head.x - 34, y: head.y - 14, w: 68, h: 110 };
}

export interface GuardPlacementInput {
  above: Point;
  head: Point;
  rectFor: (anchor: Point) => Rect | null;
  avoid: readonly Rect[];
  room: { left: number; right: number };
  /** extra gap between the card's edge and the character's box when it goes beside the head */
  gap?: number;
}

export function chooseGuardAnchor(input: GuardPlacementInput): Point {
  const { above, head, rectFor, avoid, room } = input;
  const own = characterBox(head);
  // beside the head: far enough that the whole card (centred on its anchor) clears the character
  const usual = rectFor(above);
  if (!usual) return above;
  const side = usual.w / 2 + own.w / 2 + (input.gap ?? 10);
  const rightFirst = room.right >= room.left;
  const candidates: Point[] = [
    above,
    { x: head.x + (rightFirst ? side : -side), y: head.y + 16 },
    { x: head.x + (rightFirst ? -side : side), y: head.y + 16 },
    { x: above.x, y: above.y - 70 },
  ];
  let best: { point: Point; score: number } | null = null;
  for (const point of candidates) {
    const rect = rectFor(point);
    if (!rect) return above;
    const coversOwn = overlaps(rect, own);
    const hits = avoid.filter((r) => overlaps(rect, r)).length;
    if (!coversOwn && hits === 0) return point;
    const score = (coversOwn ? 100 : 0) + hits;
    if (!best || score < best.score) best = { point, score };
  }
  return best?.point ?? above;
}
