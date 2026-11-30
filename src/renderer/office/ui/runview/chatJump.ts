// "Jump to the chat message": scroll the open chat to the message a step came from and flash it

const FLASH_MS = 1800;

function find(turnId: string, which: 'user' | 'assistant', nth: number): HTMLElement | null {
  if (which === 'user') {
    return document.querySelector<HTMLElement>(
      `.chat [data-msg-id="${CSS.escape(`${turnId}:user`)}"]`,
    );
  }
  const replies = document.querySelectorAll<HTMLElement>(
    `.chat [data-msg-id^="${CSS.escape(`${turnId}:a`)}"]`,
  );
  return replies[Math.min(nth, replies.length - 1)] ?? null;
}

export function jumpToChatMessage(turnId: string, which: 'user' | 'assistant', nth = 0): void {
  let tries = 0;
  const attempt = () => {
    const el = find(turnId, which, nth);
    if (el) {
      el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      el.setAttribute('data-run-flash', 'true');
      window.setTimeout(() => el.removeAttribute('data-run-flash'), FLASH_MS);
      return;
    }
    if (++tries < 20) window.setTimeout(attempt, 60);
  };
  attempt();
}

/** the turn a chat message belongs to, or null for a message that is not part of a turn (a note) */
export function turnOfMessage(messageId: string): string | null {
  const at = messageId.lastIndexOf(':');
  if (at <= 0) return null;
  const tail = messageId.slice(at + 1);
  return tail === 'user' || /^a\d+$/.test(tail) ? messageId.slice(0, at) : null;
}

export function turnOfRef(ref: string, agentId: string): string | null {
  for (const prefix of ['run:', 'turn:']) {
    const head = `${prefix}${agentId}:`;
    if (ref.startsWith(head) && ref.length > head.length) return ref.slice(head.length);
  }
  return null;
}
