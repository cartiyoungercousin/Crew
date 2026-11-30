import { afterEach, describe, expect, it, vi } from 'vitest';

const calls = vi.hoisted(() => ({
  updateQueued: vi.fn(async (): Promise<string | null> => null),
  enqueueMessage: vi.fn(async (): Promise<string | null> => null),
  stopAndSend: vi.fn(async (): Promise<string | null> => null),
}));
vi.mock('../queue/queueActions', () => calls);

import { beginEdit, getDraft, getEditingId, setDraftText } from './composerStore';
import { sendDraft } from './sendDraft';

afterEach(() => vi.clearAllMocks());

describe('sending from a tile while a queued message is being edited', () => {
  it('saves the queued message instead of queueing a second copy', async () => {
    setDraftText('a', 'half a thought');
    beginEdit('a', 'q1', 'fix the total', []);
    setDraftText('a', 'fix the total and the test');
    expect(await sendDraft('a', 'queue')).toBeNull();
    expect(calls.updateQueued).toHaveBeenCalledWith('q1', { text: 'fix the total and the test' });
    expect(calls.enqueueMessage).not.toHaveBeenCalled();
    expect(calls.stopAndSend).not.toHaveBeenCalled();
    expect(getEditingId('a')).toBeNull();
    expect(getDraft('a').text).toBe('half a thought');
  });
  it('keeps the words when saving failed', async () => {
    beginEdit('b', 'q2', 'one', []);
    setDraftText('b', 'two');
    calls.updateQueued.mockResolvedValueOnce('That message has already started.');
    expect(await sendDraft('b', 'queue')).toBe('That message has already started.');
    expect(getDraft('b').text).toBe('two');
    expect(getEditingId('b')).toBe('q2');
  });
});
