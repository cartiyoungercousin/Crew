import { describe, expect, it } from 'vitest';
import { CLOSE_GRACE_MS, HoverIntent, OPEN_DELAY_MS } from './hoverIntent';

describe('hover card intent', () => {
  it('opens only after the pointer rests on the same buddy for 250 ms', () => {
    const h = new HoverIntent();
    h.pointerOver('a', 0);
    expect(h.tick(OPEN_DELAY_MS - 1)).toBeNull();
    expect(h.tick(OPEN_DELAY_MS)).toBe('a');
  });

  it('a pointer that passes over a buddy and moves on never opens it', () => {
    const h = new HoverIntent();
    h.pointerOver('a', 0);
    h.pointerOver(null, 100);
    expect(h.tick(400)).toBeNull();
    expect(h.active).toBe(false);
  });

  it('moving to another buddy restarts the delay', () => {
    const h = new HoverIntent();
    h.pointerOver('a', 0);
    h.pointerOver('b', 200);
    expect(h.tick(300)).toBeNull();
    expect(h.tick(450)).toBe('b');
  });

  it('stays while the pointer is on the buddy or on the card, and closes after the grace once it left both', () => {
    const h = new HoverIntent();
    h.pointerOver('a', 0);
    h.tick(300);
    h.pointerOver(null, 400);
    h.cardPointer(true, 410);
    expect(h.tick(2000)).toBe('a');
    h.cardPointer(false, 2000);
    expect(h.tick(2000 + CLOSE_GRACE_MS - 1)).toBe('a');
    expect(h.tick(2000 + CLOSE_GRACE_MS)).toBeNull();
  });

  it('has time to cross the gap from the buddy to the card', () => {
    const h = new HoverIntent();
    h.pointerOver('a', 0);
    h.tick(300);
    h.pointerOver(null, 500);
    expect(h.tick(500 + CLOSE_GRACE_MS - 20)).toBe('a');
    h.cardPointer(true, 500 + CLOSE_GRACE_MS - 10);
    expect(h.tick(2000)).toBe('a');
  });

  it('a focused card stays even with the pointer away', () => {
    const h = new HoverIntent();
    h.pointerOver('a', 0);
    h.tick(300);
    h.pointerOver(null, 400);
    h.cardFocus(true, 400);
    expect(h.tick(5000)).toBe('a');
    h.cardFocus(false, 5000);
    expect(h.tick(5000 + CLOSE_GRACE_MS)).toBeNull();
  });

  it('never opens while something else owns the overlay, and closes an open card when that starts', () => {
    const h = new HoverIntent();
    h.pointerOver('a', 0);
    expect(h.tick(300)).toBe('a');
    h.suppress(true);
    expect(h.tick(310)).toBeNull();
    h.pointerOver('a', 320);
    expect(h.tick(900)).toBeNull();
    h.suppress(false);
    h.pointerOver('a', 1000);
    expect(h.tick(1100)).toBeNull();
    expect(h.tick(1250)).toBe('a');
  });

  it('dismiss closes the card at once (a press elsewhere)', () => {
    const h = new HoverIntent();
    h.pointerOver('a', 0);
    h.tick(300);
    h.dismiss();
    h.pointerOver(null, 310);
    expect(h.tick(311)).toBeNull();
  });

  it('switches straight to a different buddy once the pointer rested on it', () => {
    const h = new HoverIntent();
    h.pointerOver('a', 0);
    h.tick(300);
    h.pointerOver('b', 400);
    expect(h.tick(500)).toBe('a');
    expect(h.tick(650)).toBe('b');
  });
});
