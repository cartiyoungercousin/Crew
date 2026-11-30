import { useEffect, useState, type CSSProperties } from 'react';
import { ArrowUpRight, X } from 'lucide-react';
import type { QuickReply } from '@shared/quickChat';
import { Icon } from '../shared/theme/Icon';
import { agentStore } from '../shared/agentStore';
import { quickReplyStore, useQuickReplies } from '../shared/quickReply/quickReplyStore';
import { placeBubble, type BubbleAnchor, type BubblePlacement } from './scene/bubbleLayout';

const TOAST_WIDTH = 300;
const TOAST_HEIGHT = 128;
export const TOAST_MS = 12_000;

const KIND_LABEL: Record<QuickReply['kind'], string> = {
  reply: 'replied',
  needs_you: 'needs you',
  error: 'hit a snag',
};

interface Props {
  anchorOf: (agentId: string) => BubbleAnchor | null;
  // "Open chat": the overlay's own chat bubble over that buddy.
  onOpen: (agentId: string) => void;
  fallback: (agentId: string) => boolean;
}

export function QuickReplyToasts({ anchorOf, onOpen, fallback }: Props) {
  const replies = useQuickReplies();
  return (
    <>
      {replies.map((reply) => (
        <Toast
          key={`${reply.agentId}:${reply.ts}`}
          reply={reply}
          anchorOf={anchorOf}
          onOpen={onOpen}
          fallback={fallback}
        />
      ))}
    </>
  );
}

function Toast({ reply, anchorOf, onOpen, fallback }: { reply: QuickReply } & Props) {
  const [held, setHeld] = useState(false);
  const [placement, setPlacement] = useState<BubblePlacement | null>(null);
  const color = agentStore.getAgent(reply.agentId)?.config.color;

  // Keep it by its buddy (the buddy may walk; the toast follows, eased by the stylesheet).
  useEffect(() => {
    const update = () => {
      const win = { width: window.innerWidth, height: window.innerHeight };
      let anchor = anchorOf(reply.agentId);
      if (!anchor && fallback(reply.agentId)) {
        // the buddy is on no screen (more than ten, or the 2D strip): the middle of the floor
        anchor = { x: win.width / 2, top: win.height - 96, bottom: win.height - 40 };
      }
      if (!anchor) {
        setPlacement(null);
        return;
      }
      const next = placeBubble(anchor, win, { width: TOAST_WIDTH, height: TOAST_HEIGHT });
      setPlacement((cur) =>
        cur &&
        Math.abs(cur.left - next.left) < 0.5 &&
        Math.abs(cur.top - next.top) < 0.5 &&
        cur.side === next.side &&
        Math.abs(cur.tailX - next.tailX) < 0.5
          ? cur
          : next,
      );
    };
    update();
    const timer = window.setInterval(update, 100);
    window.addEventListener('resize', update);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('resize', update);
    };
  }, [anchorOf, reply.agentId, fallback]);

  useEffect(() => {
    if (held) return;
    const timer = window.setTimeout(
      () => quickReplyStore.dismiss(reply.agentId, reply.ts),
      TOAST_MS,
    );
    return () => window.clearTimeout(timer);
  }, [held, reply.agentId, reply.ts]);

  if (!placement) return null;
  const agent = agentStore.getAgent(reply.agentId);
  const name = agent?.config.name ?? reply.agentName;
  return (
    <div
      className="qr-toast"
      data-hit
      data-kind={reply.kind}
      data-side={placement.side}
      role="status"
      aria-label={`${name} ${KIND_LABEL[reply.kind]}`}
      style={
        {
          left: placement.left,
          top: placement.top,
          width: placement.width,
          '--tail-x': `${placement.tailX}px`,
          ...(color ? { '--accent': color } : {}),
        } as CSSProperties
      }
      onMouseEnter={() => setHeld(true)}
      onMouseLeave={() => setHeld(false)}
    >
      <div className="qr-head">
        <span className="qr-title">
          <strong>{name}</strong> {KIND_LABEL[reply.kind]}
        </span>
        <button
          type="button"
          className="ghost icon-button compact"
          aria-label="Dismiss"
          onClick={() => quickReplyStore.dismiss(reply.agentId, reply.ts)}
        >
          <Icon icon={X} />
        </button>
      </div>
      <p className="qr-text">{reply.text}</p>
      <div className="qr-actions">
        <button
          type="button"
          className="compact"
          onClick={() => {
            quickReplyStore.dismiss(reply.agentId);
            onOpen(reply.agentId);
          }}
        >
          <Icon icon={ArrowUpRight} />
          Open chat
        </button>
      </div>
    </div>
  );
}
