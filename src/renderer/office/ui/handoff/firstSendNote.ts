import { firstSendNoteKey } from '@shared/sessionHandoff';

// The bit of storage this needs (window.localStorage in the app, a map in tests).
export interface NoteStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function storage(): NoteStorage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function firstSendNoteSeen(engine: string, store: NoteStorage | null = storage()): boolean {
  if (store === null) return true;
  try {
    return store.getItem(firstSendNoteKey(engine)) !== null;
  } catch {
    return true;
  }
}

// Remember that the note for this engine was shown.
export function markFirstSendNoteSeen(engine: string, store: NoteStorage | null = storage()): void {
  try {
    store?.setItem(firstSendNoteKey(engine), '1');
  } catch {
    // nothing to do: at worst the note shows once more
  }
}

// The user's messages in this chat: how many, and when the newest was sent (0 = none).
export function ownerSends(messages: readonly { role: string; ts?: number }[]): {
  sends: number;
  latestTs: number;
} {
  let sends = 0;
  let latestTs = 0;
  for (const m of messages) {
    if (m.role !== 'user') continue;
    sends += 1;
    latestTs = Math.max(latestTs, m.ts ?? 0);
  }
  return { sends, latestTs };
}

const SEND_GRACE_MS = 5_000;

export function shouldShowFirstSendNote(
  before: { agentId: string; sends: number; openedAt: number },
  now: { agentId: string; sends: number; latestTs: number },
  engineHasNote: boolean,
  seen: boolean,
): boolean {
  return (
    engineHasNote &&
    !seen &&
    before.agentId === now.agentId &&
    now.sends > before.sends &&
    now.latestTs >= before.openedAt - SEND_GRACE_MS
  );
}
