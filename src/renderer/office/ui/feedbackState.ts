// The Send feedback form

import { useSyncExternalStore } from 'react';
import { versionLine, type FeedbackPrepared } from '@shared/feedback';

export interface FeedbackView {
  open: boolean;
  prepared: FeedbackPrepared | null;
}

// A closing dialog needs this long to be gone before the screenshot is taken.
export const FEEDBACK_SETTLE_MS = 400;

let view: FeedbackView = { open: false, prepared: null };
let opening = false;
const listeners = new Set<() => void>();

function set(next: FeedbackView): void {
  view = next;
  for (const l of listeners) l();
}

const FALLBACK: FeedbackPrepared = {
  diagnostics: 'Crew could not read its version and log just now.',
  logLines: 0,
  screenshotPreview: null,
  versionLine: versionLine(''),
};

export async function openFeedback(settleMs = 0): Promise<void> {
  if (view.open || opening) return;
  opening = true;
  try {
    if (settleMs > 0) await new Promise((resolve) => window.setTimeout(resolve, settleMs));
    let prepared = FALLBACK;
    try {
      prepared = await window.crew.feedback.prepare();
    } catch {
      // the form still opens; saving then says what went wrong
    }
    set({ open: true, prepared });
  } finally {
    opening = false;
  }
}

export function closeFeedback(): void {
  if (!view.open) return;
  void window.crew.feedback.discard().catch(() => undefined);
  set({ ...view, open: false });
}

export function useFeedbackView(): FeedbackView {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => view,
  );
}
