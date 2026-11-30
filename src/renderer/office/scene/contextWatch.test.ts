import { describe, expect, it, vi } from 'vitest';
import { ContextWatch } from './contextWatch';

const lose = (canvas: EventTarget): Event => {
  const event = new Event('webglcontextlost', { cancelable: true });
  canvas.dispatchEvent(event);
  return event;
};

describe('the office canvas losing its graphics context', () => {
  it('lets the browser give it back, and draws nothing meanwhile', () => {
    const canvas = new EventTarget();
    const watch = new ContextWatch(canvas, () => undefined);
    expect(watch.lost).toBe(false);
    const event = lose(canvas);
    expect(event.defaultPrevented).toBe(true);
    expect(watch.lost).toBe(true);
  });

  it('asks for the scene to be drawn again when the context is back', () => {
    const canvas = new EventTarget();
    const restored = vi.fn();
    const watch = new ContextWatch(canvas, restored);
    lose(canvas);
    expect(restored).not.toHaveBeenCalled();
    canvas.dispatchEvent(new Event('webglcontextrestored'));
    expect(watch.lost).toBe(false);
    expect(restored).toHaveBeenCalledTimes(1);
  });

  it('comes back after a second loss too', () => {
    const canvas = new EventTarget();
    const restored = vi.fn();
    new ContextWatch(canvas, restored);
    for (let i = 0; i < 3; i++) {
      lose(canvas);
      canvas.dispatchEvent(new Event('webglcontextrestored'));
    }
    expect(restored).toHaveBeenCalledTimes(3);
  });

  it('stops listening when disposed', () => {
    const canvas = new EventTarget();
    const restored = vi.fn();
    const watch = new ContextWatch(canvas, restored);
    watch.dispose();
    canvas.dispatchEvent(new Event('webglcontextrestored'));
    expect(restored).not.toHaveBeenCalled();
  });
});
