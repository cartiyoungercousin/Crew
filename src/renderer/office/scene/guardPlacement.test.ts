import { describe, expect, it } from 'vitest';
import { characterBox, chooseGuardAnchor, type Point } from './guardPlacement';

const W = 220;
const H = 70;
const rectFor = (a: Point) => ({ x: a.x - W / 2, y: a.y - 10 - H, w: W, h: H });

describe('chooseGuardAnchor', () => {
  const head = { x: 600, y: 400 };

  it('keeps the usual spot above the label when it is clear', () => {
    const above = { x: 600, y: 330 };
    expect(
      chooseGuardAnchor({ above, head, rectFor, avoid: [], room: { left: 500, right: 500 } }),
    ).toEqual(above);
  });

  it('moves beside the head when the usual spot would cover the character (flipped below the anchor)', () => {
    // near the top of the screen the card flips below its anchor, onto the head
    const flipped = (a: Point) => ({ x: a.x - W / 2, y: a.y + 10, w: W, h: H });
    const above = { x: 600, y: 380 };
    const chosen = chooseGuardAnchor({
      above,
      head,
      rectFor: (a) => (a.y < 390 && a.x === 600 ? flipped(a) : rectFor(a)),
      avoid: [],
      room: { left: 100, right: 800 },
    });
    expect(chosen).not.toEqual(above);
    const rect = rectFor(chosen);
    const own = characterBox(head);
    expect(rect.x + rect.w <= own.x || rect.x >= own.x + own.w || rect.y + rect.h <= own.y).toBe(
      true,
    );
    expect(chosen.x).toBeGreaterThan(head.x); // the side with more room
  });

  it('goes left when there is more room on the left', () => {
    const above = { x: 600, y: 440 }; // the card above would cover the head
    const chosen = chooseGuardAnchor({
      above,
      head,
      rectFor,
      avoid: [],
      room: { left: 700, right: 90 },
    });
    expect(chosen.x).toBeLessThan(head.x);
  });

  it('also keeps clear of other labels when it can', () => {
    const above = { x: 600, y: 330 };
    const label = { x: 480, y: 250, w: 240, h: 30 };
    const chosen = chooseGuardAnchor({
      above,
      head,
      rectFor,
      avoid: [label],
      room: { left: 500, right: 500 },
    });
    expect(chosen).not.toEqual(above);
    const rect = rectFor(chosen);
    expect(
      rect.y + rect.h <= label.y ||
        rect.y >= label.y + label.h ||
        rect.x + rect.w <= label.x ||
        rect.x >= label.x + label.w,
    ).toBe(true);
  });

  it('falls back to the usual spot when the card cannot be measured', () => {
    const above = { x: 1, y: 2 };
    expect(
      chooseGuardAnchor({
        above,
        head,
        rectFor: () => null,
        avoid: [],
        room: { left: 1, right: 1 },
      }),
    ).toEqual(above);
  });

  it('when everything covers something, the character is the one it spares', () => {
    const above = { x: 600, y: 440 };
    const everywhere = [{ x: 0, y: 0, w: 5000, h: 5000 }];
    const chosen = chooseGuardAnchor({
      above,
      head,
      rectFor,
      avoid: everywhere,
      room: { left: 500, right: 500 },
    });
    const rect = rectFor(chosen);
    const own = characterBox(head);
    expect(rect.x + rect.w <= own.x || rect.x >= own.x + own.w || rect.y + rect.h <= own.y).toBe(
      true,
    );
  });
});
