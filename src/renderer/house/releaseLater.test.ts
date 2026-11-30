import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RELEASE_AFTER_MS, releaseWhenSafe } from './releaseLater';

describe('giving the house back after two minutes hidden', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('releases when nothing is unsaved', () => {
    const release = vi.fn();
    releaseWhenSafe(() => false, release);
    vi.advanceTimersByTime(RELEASE_AFTER_MS - 1);
    expect(release).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(release).toHaveBeenCalledTimes(1);
  });

  it('keeps the house, and asks again later, while build mode holds unsaved changes', () => {
    const release = vi.fn();
    let unsaved = true;
    releaseWhenSafe(() => unsaved, release);
    vi.advanceTimersByTime(RELEASE_AFTER_MS * 5);
    expect(release).not.toHaveBeenCalled();
    unsaved = false;
    vi.advanceTimersByTime(RELEASE_AFTER_MS);
    expect(release).toHaveBeenCalledTimes(1);
  });

  it('is cancelled when the owner comes back', () => {
    const release = vi.fn();
    const cancel = releaseWhenSafe(() => true, release);
    vi.advanceTimersByTime(RELEASE_AFTER_MS);
    cancel();
    vi.advanceTimersByTime(RELEASE_AFTER_MS * 3);
    expect(release).not.toHaveBeenCalled();
  });
});
