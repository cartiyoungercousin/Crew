import { describe, expect, it, vi } from 'vitest';
import { claimKeyCapture } from './keyCapture';

describe('claimKeyCapture', () => {
  it('only one row waits for keys: the next one stops the one before', () => {
    const first = vi.fn();
    const second = vi.fn();
    const endFirst = claimKeyCapture(first);
    const endSecond = claimKeyCapture(second);
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).not.toHaveBeenCalled();
    endFirst();
    claimKeyCapture(vi.fn())();
    expect(second).toHaveBeenCalledTimes(1);
    endSecond();
    claimKeyCapture(vi.fn())();
    expect(second).toHaveBeenCalledTimes(1);
  });
});
