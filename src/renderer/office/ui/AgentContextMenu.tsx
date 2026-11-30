import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { isExternalAgent } from '@shared/agent';
import { offersLimitContinue } from '@shared/queue/model';
import { useAgents } from '../../shared/useAgents';
import { useAppState } from '../../shared/useAppState';
import { HandoffMenuItems } from './handoff/HandoffMenuItems';
import { LimitContinueButton } from './queue/QueueOptions';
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
  /** Open this agent's chat (the rename field lives in its header) */
  onOpenChat: (agentId: string) => void;
  onClose: () => void;
}

export function AgentContextMenu({ target, onOpenChat, onClose }: Props) {
  const agent = useAgents().find((a) => a.config.id === target.agentId);
  const watching = useAppState()?.doneWatch?.includes(target.agentId) ?? false;
  const ref = useRef<HTMLElement>(null);
  const [place, setPlace] = useState({ left: target.x, top: target.y });
  // the moment the menu opened (a menu lives for seconds; the reset time is minutes or hours away)
  const [openedAt] = useState(() => Date.now());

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
      {/* a Claude Code agent's chat is its own Claude Code session: pick it up in Claude (not while a turn runs) */}
      <HandoffMenuItems agent={agent} />
      {/* the tool refused this agent for a usage limit and said when it resets */}
      {!isExternalAgent(agent) &&
        offersLimitContinue(agent.limit, openedAt) && (
          <LimitContinueButton agent={agent} now={openedAt} menu onDone={onClose} />
        )}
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
      {/* one notification when this turn ends; shown while it works, or to switch it off again */}
      {(agent.busy || watching) && (
        <button
          type="button"
          role="menuitem"
          className="ghost"
          data-testid="menu-done-watch"
          onClick={() => {
            void window.crew.toggleDoneWatch(target.agentId);
            onClose();
          }}
        >
          {watching ? 'Don’t tell me when it’s done' : 'Tell me when it’s done'}
        </button>
      )}
      <button
        type="button"
        role="menuitem"
        className="ghost"
        data-testid="menu-open-folder"
          onClick={() => {
            void window.crew.openAgentFolder(target.agentId);
            onClose();
          }}
        >
        Open folder
      </button>
    </section>
  );
}
