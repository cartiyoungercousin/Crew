import { describe, expect, it } from 'vitest';
import type { QuickReply } from '@shared/quickChat';
import { reportBubbleFailure } from './bubbleFailure';

const make = (open: boolean) => {
  const shown: string[] = [];
  const notes: QuickReply[] = [];
  const target = {
    agentId: 'a1',
    agentName: 'Nova',
    isOpen: () => open,
    showError: (r: string) => void shown.push(r),
    note: (r: QuickReply) => void notes.push(r),
    now: () => 42,
  };
  return { shown, notes, target };
};

describe('a failed send from a buddy’s chat bubble', () => {
  it('is shown in the bubble while it is open', () => {
    const { shown, notes, target } = make(true);
    reportBubbleFailure('Nova is busy.', target);
    expect(shown).toEqual(['Nova is busy.']);
    expect(notes).toEqual([]);
  });

  it('is told by the buddy once the bubble has closed', () => {
    const { shown, notes, target } = make(false);
    reportBubbleFailure('Nova is busy.', target);
    expect(shown).toEqual([]);
    expect(notes).toEqual([
      {
        agentId: 'a1',
        agentName: 'Nova',
        kind: 'error',
        text: 'Your message was not sent. Nova is busy.',
        ts: 42,
      },
    ]);
  });
});
