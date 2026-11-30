import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LeavingItems } from './leavingItems';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const item = (id: string) => ({ id });

describe('LeavingItems', () => {
  it('lets a finished item go after its exit, however often the list is drawn again meanwhile', () => {
    let gone: readonly { id: string }[] = [];
    const list = new LeavingItems<{ id: string }>(
      (g) => {
        gone = g;
        list.update([item('b')]); // showing it leave draws the list again, with a new array
      },
      () => 200,
    );
    list.update([item('a'), item('b')]);
    list.update([item('b')]);
    expect(gone.map((g) => g.id)).toEqual(['a']);
    vi.advanceTimersByTime(100);
    list.update([item('b')]);
    vi.advanceTimersByTime(101);
    expect(gone).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('an item that comes back is not also leaving, and nothing runs after dispose', () => {
    const changes = vi.fn();
    const list = new LeavingItems<{ id: string }>(changes, () => 200);
    list.update([item('a')]);
    list.update([]);
    list.update([item('a')]);
    expect(changes).toHaveBeenLastCalledWith([]);
    list.update([]);
    list.dispose();
    changes.mockClear();
    vi.advanceTimersByTime(1000);
    expect(changes).not.toHaveBeenCalled();
  });
});
