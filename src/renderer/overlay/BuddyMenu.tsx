import { useEffect, useRef } from 'react';
import { Clock, MessageCircle, Moon } from 'lucide-react';
import type { HideMode } from '@shared/overlay';
import { Icon } from '../shared/theme/Icon';

interface Props {
  x: number;
  y: number;
  agentName: string;
  onChat: () => void;
  onHide: (mode: HideMode) => void;
  onClose: () => void;
}

const MENU_WIDTH = 232;
const MENU_HEIGHT = 124;
// The menu closes by itself when the pointer has been away from it this long (ms).
const LEAVE_MS = 3000;

export function BuddyMenu({ x, y, agentName, onChat, onHide, onClose }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const left = Math.max(6, Math.min(window.innerWidth - MENU_WIDTH - 6, x));
  const top = Math.max(6, Math.min(window.innerHeight - MENU_HEIGHT - 6, y));

  useEffect(() => {
    let lastInside = performance.now();
    const inside = (cx: number, cy: number) => {
      const r = ref.current?.getBoundingClientRect();
      return (
        !!r && cx >= r.left - 12 && cx <= r.right + 12 && cy >= r.top - 12 && cy <= r.bottom + 12
      );
    };
    const onMove = (e: MouseEvent) => {
      if (inside(e.clientX, e.clientY)) lastInside = performance.now();
    };
    const onDown = (e: PointerEvent) => {
      if (!(e.target as Element | null)?.closest('.buddy-menu')) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const timer = window.setInterval(() => {
      if (performance.now() - lastInside > LEAVE_MS) onClose();
    }, 300);
    document.addEventListener('mousemove', onMove);
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('keydown', onKey);
    window.addEventListener('blur', onClose);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('blur', onClose);
    };
  }, [onClose]);

  return (
    <div
      ref={ref}
      className="buddy-menu"
      data-hit
      role="menu"
      aria-label={`${agentName} menu`}
      style={{ left, top, width: MENU_WIDTH }}
    >
      <button type="button" role="menuitem" onClick={onChat}>
        <Icon icon={MessageCircle} />
        Chat with {agentName}
      </button>
      <button type="button" role="menuitem" onClick={() => onHide('hour')}>
        <Icon icon={Clock} />
        Hide buddies for 1 hour
      </button>
      <button type="button" role="menuitem" onClick={() => onHide('tomorrow')}>
        <Icon icon={Moon} />
        Hide buddies until tomorrow
      </button>
    </div>
  );
}
