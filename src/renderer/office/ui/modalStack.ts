// Which open dialog answers Escape

const stack: symbol[] = [];

export function pushModal(token: symbol): () => void {
  stack.push(token);
  return () => {
    const at = stack.lastIndexOf(token);
    if (at >= 0) stack.splice(at, 1);
  };
}

export function tabTarget<T>(items: readonly T[], active: T | null, backwards: boolean): T | null {
  if (items.length === 0) return null;
  const at = active === null ? -1 : items.indexOf(active);
  if (at === -1) return backwards ? items[items.length - 1]! : items[0]!;
  if (!backwards && at === items.length - 1) return items[0]!;
  if (backwards && at === 0) return items[items.length - 1]!;
  return null;
}

export function isTopModal(token: symbol): boolean {
  return stack[stack.length - 1] === token;
}

export function listenForPanelEscape(onEscape: () => void): () => void {
  const layer = Symbol('panel');
  const leave = pushModal(layer);
  const onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape' && !e.defaultPrevented && isTopModal(layer)) onEscape();
  };
  window.addEventListener('keydown', onKey);
  return () => {
    window.removeEventListener('keydown', onKey);
    leave();
  };
}
