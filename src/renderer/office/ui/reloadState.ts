interface Stash {
  agentId: string | null;
  /** A message typed in that chat and not sent */
  draft: string;
}

const KEY = 'crew.reload.v1';
let probe: (() => Stash) | null = null;
let restored: Stash | null | undefined;

// the open window says how to read its state at the moment of a switch (the app registers this
// once).
export function registerReloadProbe(read: () => Stash): () => void {
  probe = read;
  return () => {
    if (probe === read) probe = null;
  };
}

export function stashForReload(): void {
  try {
    const value = probe?.() ?? null;
    if (value) sessionStorage.setItem(KEY, JSON.stringify(value));
  } catch {
    // a window without sessionStorage: the switch still works, only the open chat is forgotten
  }
}

function restore(): Stash | null {
  if (restored !== undefined) return restored;
  restored = null;
  try {
    const raw = sessionStorage.getItem(KEY);
    sessionStorage.removeItem(KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<Stash>;
      restored = {
        agentId: typeof parsed.agentId === 'string' ? parsed.agentId : null,
        draft: typeof parsed.draft === 'string' ? parsed.draft.slice(0, 20_000) : '',
      };
    }
  } catch {
    restored = null;
  }
  return restored;
}

/** The chat that was open before the reload (once) */
export function takeReloadAgent(): string | null {
  return restore()?.agentId ?? null;
}

// The message that was being typed for this agent before the reload (once), else an empty box.
export function takeReloadDraft(agentId: string): string {
  const stash = restore();
  if (!stash || stash.agentId !== agentId || stash.draft === '') return '';
  const draft = stash.draft;
  stash.draft = '';
  return draft;
}
