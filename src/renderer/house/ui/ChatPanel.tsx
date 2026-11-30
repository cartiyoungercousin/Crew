// The house chat panel (Crew House: direct chat from the house).

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { ExternalLink, Home, X } from 'lucide-react';
import { isExternalAgent, type AgentState } from '@shared/agent';
import { approvalQuestion } from '@shared/approvalText';
import { useAgent } from '../../shared/useAgents';
import { dangerSentence } from '../../shared/copy';
import { Icon } from '../../shared/theme/Icon';
import { AgentSticker } from '../../office/ui/AgentSticker';
import type { HouseController } from '../HouseController';
import { sendChat } from '../chat/chatActions';
import {
  chatList,
  composerState,
  needsYouCount,
  stepChatAgent,
  threadMessages,
} from '../chat/chatLogic';
import { answerApproval, openInOffice } from '../player/actions';

const drafts = new Map<string, string>();

function Composer({
  agentId,
  agent,
  focusSignal,
}: {
  agentId: string;
  agent: AgentState;
  focusSignal: number;
}) {
  const [text, setText] = useState(() => drafts.get(agentId) ?? '');
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const state = composerState({ external: isExternalAgent(agent) });

  useEffect(() => {
    box.current?.focus();
  }, [agentId, focusSignal]);

  const send = async () => {
    if (!state.canSend || sending || text.trim() === '') return;
    setSending(true);
    setError(null);
    const failure = await sendChat(agentId, text);
    setSending(false);
    if (failure === null) {
      drafts.delete(agentId);
      setText('');
    } else setError(failure);
  };

  if (!state.canSend) return <p className="ch-note">{state.note}</p>;
  return (
    <div className="ch-composer">
      {error && (
        <p className="ch-error" role="alert">
          {error}
        </p>
      )}
      <textarea
        ref={box}
        value={text}
        rows={2}
        placeholder={`Message ${agent.config.name}…`}
        aria-label={`Message ${agent.config.name}`}
        onChange={(e) => {
          setText(e.target.value);
          drafts.set(agentId, e.target.value);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            void send();
          }
        }}
      />
      <div className="ch-composer-row">
        <span className="ch-hint">
          <kbd>Enter</kbd> to send · <kbd>Shift</kbd> <kbd>Enter</kbd> for a new line ·{' '}
          <kbd>Esc</kbd> to close
        </span>
        <button
          type="button"
          className="compact"
          disabled={text.trim() === '' || sending}
          onClick={() => void send()}
        >
          Send
        </button>
      </div>
    </div>
  );
}

function Approval({ agentId, agent }: { agentId: string; agent: AgentState }) {
  const request = agent.pendingApprovals[0];
  if (!request) return null;
  const { verb, subject } = approvalQuestion(request);
  const danger = request.dangerReason ? dangerSentence(request.dangerReason) : '';
  return (
    <div className="ch-approval" role="group" aria-label={`${agent.config.name} needs approval`}>
      <div className="fp-question">
        {verb} <code>{subject}</code>?
      </div>
      {danger && <div className="fp-danger">{danger}</div>}
      <code className="fp-exact" title={`${request.tool} in ${request.workspace}`}>
        {request.target.length > 220 ? `${request.target.slice(0, 219)}…` : request.target}
      </code>
      <div className="bp-actions">
        <button
          type="button"
          className="allow compact"
          onClick={() => answerApproval(agentId, request.requestId, 'allow_once')}
        >
          Allow
        </button>
        <button
          type="button"
          className="danger compact"
          onClick={() => answerApproval(agentId, request.requestId, 'deny')}
        >
          Deny
        </button>
      </div>
    </div>
  );
}

function Thread({
  agentId,
  controller,
  focusSignal,
}: {
  agentId: string;
  controller: HouseController;
  focusSignal: number;
}) {
  const agent = useAgent(agentId);
  const board = useSyncExternalStore(
    controller.boardStore.subscribe,
    controller.boardStore.getState,
  );
  const row = board.rows.find((r) => r.id === agentId);
  const messages = useMemo(() => threadMessages(agent?.messages ?? []), [agent?.messages]);
  const scroller = useRef<HTMLDivElement>(null);
  const last = messages.at(-1);
  useEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [agentId, messages.length, last?.text, agent?.pendingApprovals.length]);
  if (!agent) return <div className="ch-thread-pane" />;
  const waitingForReply =
    agent.busy &&
    agent.pendingApprovals.length === 0 &&
    (last === undefined || last.role === 'user');
  return (
    <section className="ch-thread-pane" aria-label={`Chat with ${agent.config.name}`}>
      <header className="ch-head">
        <AgentSticker agentId={agentId} size={40} />
        <div className="ch-who">
          <strong>{agent.config.name}</strong>
          <span>{agent.config.role}</span>
        </div>
        <span
          className="fp-pill"
          data-state={row?.status === 'waiting' ? 'needs_approval' : agent.visual}
        >
          {row ? row.headline.replace(/^waiting for you.*/, 'Waiting for you') : agent.visual}
        </span>
        {row?.out && (
          <button
            type="button"
            className="compact"
            onClick={() => controller.callHome(agentId)}
            title="Bring them home: the most idle resident steps out to make room"
          >
            <Icon icon={Home} />
            Call home
          </button>
        )}
        <button
          type="button"
          className="ghost compact"
          onClick={() => openInOffice(agentId)}
          title="Open in the office, with the whole history"
        >
          <Icon icon={ExternalLink} />
          Open in office
        </button>
      </header>
      {row?.where && <div className="ch-where">{row.where}</div>}
      <div className="ch-thread" ref={scroller} aria-live="polite">
        {messages.length === 0 && (
          <p className="ch-empty">
            Nothing said yet. Write below and {agent.config.name} will pick it up.
          </p>
        )}
        {messages.map((m) => (
          <div key={m.id} className="ch-msg" data-role={m.role}>
            <span className="ch-from">{m.role === 'user' ? 'You' : agent.config.name}</span>
            <p>
              {m.text}
              {m.streaming && <span className="ch-typing" aria-label="typing" />}
            </p>
            {m.clipped && <span className="ch-more">The rest is in the office.</span>}
          </div>
        ))}
        {waitingForReply && (
          <div className="ch-msg" data-role="assistant" data-pending="true">
            <span className="ch-from">{agent.config.name}</span>
            <p>
              <span className="ch-typing" aria-label="working" />
            </p>
          </div>
        )}
        <Approval agentId={agentId} agent={agent} />
      </div>
      <Composer key={agentId} agentId={agentId} agent={agent} focusSignal={focusSignal} />
    </section>
  );
}

export function ChatPanel({ controller }: { controller: HouseController }) {
  const state = useSyncExternalStore(controller.subscribe, controller.getState);
  const board = useSyncExternalStore(
    controller.boardStore.subscribe,
    controller.boardStore.getState,
  );
  const items = useMemo(() => chatList(board.rows), [board.rows]);
  const needs = needsYouCount(board.rows);
  const [focusSignal, setFocusSignal] = useState(0);
  const agentId = state.chatAgent;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const typing = (e.target as HTMLElement | null)?.tagName === 'TEXTAREA';
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        controller.closeChat();
      } else if (!typing && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        e.preventDefault();
        e.stopPropagation();
        const next = stepChatAgent(items, agentId, e.key === 'ArrowDown' ? 1 : -1);
        if (next) controller.openChat(next);
      } else if (
        !typing &&
        e.key === 'Enter' &&
        (e.target as HTMLElement | null)?.tagName !== 'BUTTON'
      ) {
        e.preventDefault();
        e.stopPropagation();
        setFocusSignal((n) => n + 1);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [controller, items, agentId]);

  return (
    <div className="ch" role="dialog" aria-label="Chat with your agents">
      <aside className="ch-list" aria-label="Agents">
        <div className="ch-list-head">
          <h2>Chat</h2>
          {needs > 0 && (
            <span className="ch-count">
              {needs} need{needs === 1 ? 's' : ''} you
            </span>
          )}
        </div>
        <ul>
          {items.map((i) => (
            <li key={i.id}>
              <button
                type="button"
                className="ch-item"
                data-selected={i.id === agentId}
                data-needs={i.needsYou}
                data-out={i.out !== null}
                aria-current={i.id === agentId}
                onClick={() => controller.openChat(i.id)}
              >
                <span className="ch-face">
                  <AgentSticker agentId={i.id} size={34} />
                  {i.needsYou && <span className="ch-dot" aria-label="needs you" />}
                </span>
                <span className="ch-item-text">
                  <strong>{i.name}</strong>
                  <span>{i.line}</span>
                </span>
              </button>
            </li>
          ))}
          {items.length === 0 && (
            <li className="ch-empty">No agents at home yet. Hire one in the office.</li>
          )}
        </ul>
      </aside>
      {agentId ? (
        <Thread agentId={agentId} controller={controller} focusSignal={focusSignal} />
      ) : (
        <div className="ch-thread-pane">
          <p className="ch-empty">Pick an agent on the left to talk to.</p>
        </div>
      )}
      <button
        type="button"
        className="ghost icon-button compact ch-close"
        aria-label="Close chat"
        onClick={() => controller.closeChat()}
      >
        <Icon icon={X} />
      </button>
    </div>
  );
}
