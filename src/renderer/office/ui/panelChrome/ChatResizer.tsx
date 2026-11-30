import { useRef, type KeyboardEvent, type PointerEvent, type RefObject } from 'react';
import { CHAT_MAX_WIDTH, CHAT_MIN_WIDTH, clampChatWidth, nudgeWidth } from './panelModel';
import { setChatWidth } from './chatPanelStore';

export function ChatResizer({
  panelRef,
  width,
}: {
  panelRef: RefObject<HTMLElement | null>;
  /** the kept width (null = the default one the stylesheet gives) */
  width: number | null;
}) {
  const drag = useRef<{ startX: number; startWidth: number; last: number } | null>(null);

  const apply = (px: number): number => {
    const next = clampChatWidth(px, window.innerWidth);
    panelRef.current?.style.setProperty('--chat-width', `${next}px`);
    return next;
  };

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    const panel = panelRef.current;
    if (!panel || e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const startWidth = panel.getBoundingClientRect().width;
    drag.current = { startX: e.clientX, startWidth, last: startWidth };
    panel.dataset.resizing = 'true';
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    d.last = apply(d.startWidth + (d.startX - e.clientX)); // the panel is on the right: dragging left widens it
  };
  const end = () => {
    const d = drag.current;
    drag.current = null;
    if (panelRef.current) delete panelRef.current.dataset.resizing;
    if (d) setChatWidth(d.last);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const current = panelRef.current?.getBoundingClientRect().width ?? width ?? CHAT_MIN_WIDTH;
    const next = nudgeWidth(current, e.key, e.shiftKey, window.innerWidth);
    if (next === null) return;
    e.preventDefault();
    setChatWidth(apply(next));
  };
  const reset = () => {
    panelRef.current?.style.removeProperty('--chat-width');
    setChatWidth(null);
  };

  return (
    <div
      className="chat-resizer"
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize the chat panel"
      aria-valuemin={CHAT_MIN_WIDTH}
      aria-valuemax={CHAT_MAX_WIDTH}
      aria-valuenow={width ?? undefined}
      tabIndex={0}
      data-testid="chat-resizer"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={end}
      onPointerCancel={end}
      onKeyDown={onKeyDown}
      onDoubleClick={reset}
    />
  );
}
