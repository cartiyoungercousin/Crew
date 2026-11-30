import { describe, expect, it } from 'vitest';
import {
  BubbleDismiss,
  engagesBubble,
  CLICK_MAX_MOVE_PX,
  CLICK_MAX_MS,
  ClickGesture,
  PointerGesture,
  LEAVE_CLOSE_MS,
  isDeliberateClick,
} from './gesture';
import { textAfterSend } from '../shared/textAfterSend';

const at = (x: number, y: number, t: number) => ({ x, y, t });

describe('isDeliberateClick', () => {
  it('accepts a quick, still press and release', () => {
    expect(isDeliberateClick(at(10, 10, 0), at(12, 11, 120))).toBe(true);
    expect(isDeliberateClick(at(10, 10, 0), at(10, 10, CLICK_MAX_MS))).toBe(true);
  });
  it('rejects a slow press, a drag, and a release before the press', () => {
    expect(isDeliberateClick(at(10, 10, 0), at(10, 10, CLICK_MAX_MS + 1))).toBe(false);
    expect(isDeliberateClick(at(10, 10, 0), at(10 + CLICK_MAX_MOVE_PX, 10, 100))).toBe(false);
    expect(isDeliberateClick(at(10, 10, 100), at(10, 10, 50))).toBe(false);
  });
});

describe('ClickGesture', () => {
  it('opens on a quick press and release on the same mini', () => {
    const g = new ClickGesture();
    g.move(0, 50, 50);
    g.press('scout', 1, at(50, 50, 1000));
    expect(g.release('scout', at(51, 50, 1100))).toBe('scout');
  });

  it('does not open on a slow press (holding, thinking about it)', () => {
    const g = new ClickGesture();
    g.press('scout', 1, at(50, 50, 1000));
    expect(g.release('scout', at(50, 50, 1000 + CLICK_MAX_MS + 50))).toBeNull();
  });

  it('does not open on a drag, even one that ends on the mini', () => {
    const g = new ClickGesture();
    g.press('scout', 1, at(50, 50, 1000));
    g.move(1, 50 + CLICK_MAX_MOVE_PX + 4, 50);
    expect(g.release('scout', at(50, 50, 1100))).toBeNull();
  });

  it('does not open when the release is over a different mini or nothing', () => {
    const g = new ClickGesture();
    g.press('scout', 1, at(50, 50, 1000));
    expect(g.release('maya', at(50, 50, 1100))).toBeNull();
    g.press('scout', 1, at(50, 50, 2000));
    expect(g.release(null, at(50, 50, 2100))).toBeNull();
  });

  it('ignores a pass-through: pressing over nothing, or a non-primary button', () => {
    const g = new ClickGesture();
    g.press(null, 1, at(50, 50, 1000));
    expect(g.release('scout', at(50, 50, 1100))).toBeNull();
    g.press('scout', 2, at(50, 50, 2000));
    expect(g.release('scout', at(50, 50, 2100))).toBeNull();
  });

  it('ignores everything while a button that was already held entered the strip (a drag from another app)', () => {
    const g = new ClickGesture();
    g.move(1, 30, 50); // moving with the button down, no press of ours
    g.press('scout', 1, at(50, 50, 1000));
    expect(g.release('scout', at(50, 50, 1100))).toBeNull();
    // the button came up: the next quick click counts again
    g.move(0, 60, 50);
    g.press('scout', 1, at(60, 50, 2000));
    expect(g.release('scout', at(60, 50, 2100))).toBe('scout');
  });

  it('forgets a cancelled press', () => {
    const g = new ClickGesture();
    g.press('scout', 1, at(50, 50, 1000));
    g.cancel();
    expect(g.release('scout', at(50, 50, 1100))).toBeNull();
  });
});

describe('BubbleDismiss', () => {
  it('closes after the pointer has been away for 3 s with nothing typed', () => {
    const d = new BubbleDismiss();
    d.open(0);
    expect(d.shouldClose(LEAVE_CLOSE_MS - 1)).toBe(false);
    expect(d.shouldClose(LEAVE_CLOSE_MS)).toBe(true);
  });

  it('is kept alive while the pointer is over the bubble, and counts from the last time it was', () => {
    const d = new BubbleDismiss();
    d.open(0);
    d.pointer(2500, true);
    expect(d.shouldClose(2500 + LEAVE_CLOSE_MS - 1)).toBe(false);
    d.pointer(4000, false);
    expect(d.shouldClose(2500 + LEAVE_CLOSE_MS)).toBe(true);
  });

  it('never closes by itself once the owner typed or focused the input', () => {
    const d = new BubbleDismiss();
    d.open(0);
    d.engage();
    expect(d.isEngaged).toBe(true);
    expect(d.shouldClose(60_000)).toBe(false);
  });

  it('starts fresh when it opens again', () => {
    const d = new BubbleDismiss();
    d.open(0);
    d.engage();
    d.open(10_000);
    expect(d.isEngaged).toBe(false);
    expect(d.shouldClose(10_000 + LEAVE_CLOSE_MS)).toBe(true);
  });
});

describe('PointerGesture: a click, a pick-up, or nothing', () => {
  it('a quick still press and release on a buddy is a click', () => {
    const g = new PointerGesture();
    g.press('a', 1, at(10, 10, 0));
    expect(g.move(1, 11, 10)).toBeNull();
    expect(g.release('a', at(11, 10, 120))).toEqual({ kind: 'click', id: 'a' });
  });

  it('moving 6 px with the button held picks the buddy up; the release is a drop, never a click', () => {
    const g = new PointerGesture();
    g.press('a', 1, at(10, 10, 0));
    expect(g.move(1, 12, 10)).toBeNull();
    expect(g.move(1, 20, 12)).toEqual({ startDrag: 'a' });
    expect(g.dragId).toBe('a');
    expect(g.move(1, 200, 100)).toEqual({ drag: true });
    expect(g.release('a', at(200, 100, 300))).toEqual({ kind: 'drop' });
    expect(g.dragId).toBeNull();
  });

  it('a slow press is nothing, and a press over empty space is nothing', () => {
    const g = new PointerGesture();
    g.press('a', 1, at(0, 0, 0));
    expect(g.release('a', at(0, 0, 900))).toEqual({ kind: 'none' });
    g.press(null, 1, at(0, 0, 0));
    expect(g.release(null, at(0, 0, 50))).toEqual({ kind: 'none' });
  });

  it('a button already held when the pointer came in (a drag from another app) never counts', () => {
    const g = new PointerGesture();
    g.move(1, 5, 5); // moving with a button down and no press of ours
    g.press('a', 1, at(5, 5, 0));
    expect(g.release('a', at(5, 5, 50))).toEqual({ kind: 'none' });
    g.move(0, 6, 6); // the button came up: back to normal
    g.press('a', 1, at(6, 6, 100));
    expect(g.release('a', at(6, 6, 150))).toEqual({ kind: 'click', id: 'a' });
  });

  it('a click released over a different buddy is not a click, and a right button never presses', () => {
    const g = new PointerGesture();
    g.press('a', 1, at(0, 0, 0));
    expect(g.release('b', at(0, 0, 50))).toEqual({ kind: 'none' });
    g.press('a', 2, at(0, 0, 0));
    expect(g.release('a', at(0, 0, 50))).toEqual({ kind: 'none' });
  });

  it('cancelling mid-drag drops the buddy', () => {
    const g = new PointerGesture();
    g.press('a', 1, at(0, 0, 0));
    g.move(1, 50, 50);
    expect(g.cancel()).toEqual({ kind: 'drop' });
    expect(g.cancel()).toEqual({ kind: 'none' });
  });
});

describe('what keeps the chat bubble open and what it leaves in the box', () => {
  const at = (...matches: string[]) => ({
    closest: (selector: string) =>
      selector.split(',').some((s) => matches.includes(s.trim())) ? ({} as Element) : null,
  });

  it('speaking and renaming count as writing: a spoken message is not dropped when the pointer walks away', () => {
    expect(engagesBubble(at('.chat-bubble textarea') as never)).toBe(true);
    expect(engagesBubble(at('.chat-bubble .mic-button') as never)).toBe(true);
    expect(engagesBubble(at('.chat-bubble input') as never)).toBe(true);
    expect(engagesBubble(at('.chat-bubble button') as never)).toBe(false);
    expect(engagesBubble(null)).toBe(false);
  });

  it('keeps what was typed while the message was on its way', () => {
    expect(textAfterSend(' hello ', 'hello')).toBe('');
    expect(textAfterSend('hello and one more thing', 'hello')).toBe('hello and one more thing');
  });
});
