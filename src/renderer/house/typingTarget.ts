// Is the user typing?

interface TargetLike {
  tagName?: unknown;
  isContentEditable?: unknown;
}

export function isTypingTarget(target: EventTarget | TargetLike | null | undefined): boolean {
  if (!target || typeof target !== 'object') return false;
  const t = target as TargetLike;
  if (t.isContentEditable === true) return true;
  const tag = typeof t.tagName === 'string' ? t.tagName.toUpperCase() : '';
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

export function isTyping(e: Pick<KeyboardEvent, 'target'>): boolean {
  return isTypingTarget(e.target);
}
