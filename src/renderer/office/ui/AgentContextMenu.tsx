import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { isExternalAgent } from '@shared/agent';
import { useAgents } from '../../shared/useAgents';
import { startCall } from './calls/callPanelState';
import { requestRename } from './renameState';
import { openRunView } from './runview';

export interface ContextMenuTarget {
  agentId: string;
  x: number;
  y: number;
}

interface Props {
  target: ContextMenuTarget;
  onOpenChat: (agentId: string) => void;
  onClose: () => void;
}

export function AgentContextMenu({ target, onOpenChat, onClose }: Props) {
  const agent = useAgents().find((a) => a.config.id === target.agentId);
  const ref = useRef<HTMLElement>(null);
  const [place, setPlace] = useState({ left: target.x, top: target.y });

  // Keep the menu inside the window
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    setPlace({
      left: Math.max(8, Math.min(target.x, window.innerWidth - w - 8)),
      top: Math.max(8, Math.min(target.y, window.innerHeight - h - 8)),
    });
  }, [target.x, target.y]);

  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    document.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('blur', onClose);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('blur', onClose);
    };
  }, [onClose]);

  if (!agent) return null;
  const choose = (field: 'name' | 'role') => {
    onOpenChat(target.agentId);
    requestRename(target.agentId, field);
    onClose();
  };

  return (
    <section
      ref={ref}
      className="popover menu context-menu"
      role="menu"
      aria-label={`${agent.config.name}`}
      style={{ left: place.left, top: place.top }}
    >
      <button type="button" role="menuitem" className="ghost" onClick={() => choose('name')}>
        Rename…
      </button>
      <button type="button" role="menuitem" className="ghost" onClick={() => choose('role')}>
        Change role…
      </button>
      <button
        type="button"
        role="menuitem"
        className="ghost"
        onClick={() => {
          onOpenChat(target.agentId);
          onClose();
        }}
      >
        Open chat
      </button>
      {/* what this agent did, step by step, as a flowchart you can replay */}
        <button
          type="button"
          role="menuitem"
          className="ghost"
          data-testid="menu-show-run"
          onClick={() => {
            openRunView({ agentId: target.agentId });
            onClose();
          }}
        >
          Show run…
        </button>
      {/* a terminal session cannot be sent anything, so it cannot be called */}
      {!isExternalAgent(agent) && (
        <button
          type="button"
          role="menuitem"
          className="ghost"
          data-testid="menu-call"
          onClick={() => {
            startCall(target.agentId);
            onClose();
          }}
        >
          Call
        </button>
      )}
    </section>
  );
}
