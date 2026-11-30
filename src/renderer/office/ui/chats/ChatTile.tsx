import {
  memo,
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type DragEvent,
  type RefObject,
} from 'react';
import {
  ChevronDown,
  ChevronUp,
  PanelRightOpen,
  Paperclip,
  Pin,
  PinOff,
  Users,
} from 'lucide-react';
import { engineNeedsSetup } from '@shared/engines';
import { isExternalAgent, type ChatMessage } from '@shared/agent';
import { readOnlyNote } from '@shared/external';
import { attentionOf } from '@shared/monitor';
import {
  labelRepeatsState,
  shortName,
  shortStatus,
  stateText,
  stripErrorPrefix,
} from '../../../shared/copy';
import { Icon } from '../../../shared/theme/Icon';
import { StateBadge } from '../../../shared/theme/StateBadge';
import { tip } from '../../../shared/theme/TooltipHost';
import { useAppState } from '../../../shared/useAppState';
import { ApprovalCard } from '../ApprovalCard';
import { AgentFace } from '../AgentSticker';
import { EngineChip } from '../EngineChip';
import { ErrorNote } from '../ErrorNote';
import { SplitMessage } from '../chat/AttachmentChips';
import { addFiles } from '../chat/composerStore';
import { useDropTarget } from '../chat/useDropTarget';
import { TileComposer } from './TileComposer';
import { useThrottledAgent } from './useChatAgents';
import { VirtualList } from './VirtualList';

/** What a dragged tile carries, so the drop knows it is a tile (and not a file or a chat message) */
export const TILE_MIME = 'application/x-crew-chat-tile';

// how often a streaming tile may draw again.
const TILE_INTERVAL_MS = 160;

export interface ChatTileProps {
  agentId: string;
  scrollRoot: RefObject<HTMLElement | null>;
  pinned: boolean;
  collapsed: boolean;
  focused: boolean;
  onFocusTile: (agentId: string) => void;
  onPin: (agentId: string) => void;
  onFold: (agentId: string) => void;
  onOpen: (agentId: string) => void;
  /** A tile was dropped on this one (`after`: on its far half) */
  onDropTile: (draggedId: string, targetId: string, after: boolean) => void;
}

const messageKey = (m: ChatMessage): string => m.id;

/** One message in a tile: the same words the panel shows, without the hand-off tools */
const TileMessage = memo(function TileMessage({ message }: { message: ChatMessage }) {
  return (
    <div className={`msg msg-${message.role}`}>
      <div className="msg-text">
        {message.role === 'user' ? <SplitMessage text={message.text} /> : message.text}
        {message.streaming && <span className="caret" aria-hidden="true" />}
      </div>
    </div>
  );
});

export const ChatTile = memo(function ChatTile({
  agentId,
  scrollRoot,
  pinned,
  collapsed,
  focused,
  onFocusTile,
  onPin,
  onFold,
  onOpen,
  onDropTile,
}: ChatTileProps) {
  const root = useRef<HTMLElement>(null);
  const [visible, setVisible] = useState(true);
  const agent = useThrottledAgent(agentId, TILE_INTERVAL_MS, !visible);
  const appState = useAppState();
  const [over, setOver] = useState<'before' | 'after' | null>(null);
  const attach = useCallback((files: File[]) => void addFiles(agentId, files), [agentId]);

  // out of view -> stop drawing
  useEffect(() => {
    const el = root.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        const last = entries.at(-1);
        if (last) setVisible(last.isIntersecting);
      },
      { root: scrollRoot.current, rootMargin: '0px 120px 120px 0px' },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [scrollRoot]);

  const terminal = agent !== null && isExternalAgent(agent);
  const needsSetup =
    agent !== null && !terminal && engineNeedsSetup(agent.config.adapter, appState);
  const dropping = useDropTarget(
    root,
    attach,
    agent !== null && !terminal && !needsSetup && !collapsed,
  );

  if (!agent) return null;
  const name = agent.config.name;
  const attention = attentionOf(agent);
  const helpers = agent.subagents.length;
  const last = agent.messages.at(-1);
  const waitingForReply =
    agent.busy &&
    agent.pendingApprovals.length === 0 &&
    (last === undefined || last.role === 'user' || last.role === 'system');
  const showError = agent.visual === 'error' && !agent.busy;
  const doing =
    agent.label !== '' &&
    agent.pendingApprovals.length === 0 &&
    !labelRepeatsState(agent.label, agent.visual);

  const onDragStart = (e: DragEvent<HTMLElement>) => {
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData(TILE_MIME, agentId);
    if (root.current) e.dataTransfer.setDragImage(root.current, 24, 24);
  };
  const isTileDrag = (e: DragEvent) => e.dataTransfer.types.includes(TILE_MIME);
  const onDragOver = (e: DragEvent<HTMLElement>) => {
    if (!isTileDrag(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    const box = e.currentTarget.getBoundingClientRect();
    const horizontal = box.width >= box.height * 0.6;
    const after = horizontal
      ? e.clientX > box.left + box.width / 2
      : e.clientY > box.top + box.height / 2;
    setOver(after ? 'after' : 'before');
  };
  const onDrop = (e: DragEvent<HTMLElement>) => {
    if (!isTileDrag(e)) return;
    e.preventDefault();
    const dragged = e.dataTransfer.getData(TILE_MIME);
    const side = over;
    setOver(null);
    if (dragged) onDropTile(dragged, agentId, side === 'after');
  };

  return (
    <article
      ref={root}
      className="chat-tile"
      data-tile={agentId}
      data-needs={attention ?? undefined}
      data-pinned={pinned ? 'true' : undefined}
      data-collapsed={collapsed ? 'true' : undefined}
      data-focused={focused ? 'true' : undefined}
      data-dragging={dropping ? 'true' : undefined}
      data-over={over ?? undefined}
      aria-label={`Chat with ${name}`}
      tabIndex={-1}
      style={{ '--accent': agent.config.color } as CSSProperties}
      onFocusCapture={() => onFocusTile(agentId)}
      onDragOver={onDragOver}
      onDragLeave={() => setOver(null)}
      onDrop={onDrop}
    >
      <div className="chat-drop" aria-hidden="true">
        <Icon icon={Paperclip} size="md" />
        <span>Drop to attach to {shortName(name)}</span>
      </div>
      <header
        className="tile-head"
        draggable
        onDragStart={onDragStart}
        onDragEnd={() => setOver(null)}
      >
        <span className="avatar tile-avatar" aria-hidden="true">
          <AgentFace characterId={agent.config.characterId} name={name} />
        </span>
        <div className="tile-title">
          <span className="tile-name" {...tip(`${name}. Drag to rearrange.`, { side: 'bottom' })}>
            {name}
          </span>
          <span className="tile-sub">
            <StateBadge visual={agent.visual} size="sm" />
            <span className="tile-state">{stateText(agent.visual)}</span>
            {doing && (
              <span className="tile-doing" {...tip(agent.label, { side: 'bottom' })}>
                {shortStatus(agent.label)}
              </span>
            )}
          </span>
        </div>
        <EngineChip
          config={agent.config}
          model={agent.config.adapter === 'external' ? agent.model : agent.config.model}
          used={agent.config.adapter === 'external' ? null : agent.model}
          effort={agent.config.effort ?? null}
        />
        {helpers > 0 && (
          <span
            className="tile-helpers"
            {...tip(
              `${helpers} ${helpers === 1 ? 'helper is' : 'helpers are'} working for ${shortName(name)}`,
              {
                side: 'bottom',
              },
            )}
          >
            <Icon icon={Users} size={14} />
            {helpers}
          </span>
        )}
        {attention && (
          <span className="tile-needs" data-testid="tile-needs">
            {attention === 'approval' ? 'Needs you' : 'Error'}
          </span>
        )}
        <span className="tile-tools">
          <button
            type="button"
            className="ghost icon-button compact"
            aria-pressed={pinned}
            aria-label={pinned ? `Unpin ${name}` : `Pin ${name}`}
            onClick={() => onPin(agentId)}
            {...tip(pinned ? 'Unpin' : 'Pin to the front', { side: 'bottom' })}
          >
            <Icon icon={pinned ? PinOff : Pin} />
          </button>
          <button
            type="button"
            className="ghost icon-button compact"
            aria-expanded={!collapsed}
            aria-label={collapsed ? `Unfold ${name}` : `Fold ${name}`}
            onClick={() => onFold(agentId)}
            {...tip(collapsed ? 'Unfold' : 'Fold to the header', { side: 'bottom' })}
          >
            <Icon icon={collapsed ? ChevronDown : ChevronUp} />
          </button>
          <button
            type="button"
            className="ghost icon-button compact"
            aria-label={`Open ${name} in the chat panel`}
            onClick={() => onOpen(agentId)}
            {...tip('Open in the chat panel', { side: 'bottom' })}
          >
            <Icon icon={PanelRightOpen} />
          </button>
        </span>
      </header>

      {!collapsed && (
        <>
          <VirtualList
            className="tile-list"
            label={`${name}'s messages`}
            items={agent.messages}
            getKey={messageKey}
            render={(m) => <TileMessage message={m} />}
            empty={
              <p className="tile-empty">
                {terminal
                  ? 'Nothing yet. Prompts, tool use and replies from this session show here.'
                  : `Ask ${shortName(name)} something.`}
              </p>
            }
            footer={
              <>
                {waitingForReply && (
                  <div className="vrow">
                    <div
                      className="msg msg-assistant msg-pending"
                      aria-label={`${name} is working on it`}
                    >
                      <span className="skeleton" />
                      <span className="skeleton skeleton-short" />
                    </div>
                  </div>
                )}
                {agent.pendingApprovals.map((a) => (
                  <ApprovalCard
                    key={a.requestId}
                    agentId={agentId}
                    agentName={name}
                    approval={a}
                    terminal={terminal}
                  />
                ))}
                {showError && (
                  <ErrorNote
                    error={stripErrorPrefix(agent.label) || 'Something went wrong.'}
                    agent={name}
                  />
                )}
              </>
            }
          />
          {terminal ? (
            <div className="tile-readonly" role="note" data-testid="tile-readonly">
              <span className="terminal-badge">&gt;_</span>
              <span>{readOnlyNote(agent.config.external?.entrypoint)}. Crew only watches it.</span>
            </div>
          ) : needsSetup ? (
            <div className="tile-readonly" role="note">
              <span>This agent's tool is not set up yet.</span>
              <button type="button" className="ghost compact" onClick={() => onOpen(agentId)}>
                Open setup
              </button>
            </div>
          ) : (
            <TileComposer
              agentId={agentId}
              name={name}
              busy={agent.busy}
              agent={agent}
              onFocused={() => onFocusTile(agentId)}
            />
          )}
        </>
      )}
    </article>
  );
});
