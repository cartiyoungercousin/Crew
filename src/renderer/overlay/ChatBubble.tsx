import { engineLabel, engineNeedsSetup } from '@shared/engines';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import { ExternalLink, Mic, Send, Square, X } from 'lucide-react';
import { isExternalAgent, type AgentState } from '@shared/agent';
import { readOnlyNote, replyElsewhereNote } from '@shared/external';
import { ContinueInCrewButton } from '../office/ui/ContinueInCrewButton';
import { sessionRefOf } from '../office/ui/sessions/continueInCrew';
import { useContinueMemory } from '../office/ui/sessions/continueMemory';
import { stateText } from '../shared/copy';
import { Icon } from '../shared/theme/Icon';
import { StateBadge } from '../shared/theme/StateBadge';
import { tip } from '../shared/theme/TooltipHost';
import { semanticState } from '../shared/theme/tokens';
import { useAppState } from '../shared/useAppState';
import { useSetting } from '../shared/useSettings';
import { ApprovalCard } from '../office/ui/ApprovalCard';
import { errorMessage } from '../office/ui/format';
import { saveIdentity } from '../office/ui/agentIdentity';
import { ErrorNote } from '../office/ui/ErrorNote';
import { AgentFace } from '../office/ui/AgentSticker';
import { InlineEdit } from '../office/ui/InlineEdit';
import { SessionMonitor } from '../office/ui/SessionMonitor';
import { MAX_NAME_LENGTH, MAX_ROLE_EDIT_LENGTH } from '@shared/agent';
import { VoiceBar } from '../office/ui/VoiceBar';
import { useVoiceInput } from '../office/voice/useVoiceInput';
import { textAfterSend } from '../shared/textAfterSend';
import { quickReplyStore } from '../shared/quickReply/quickReplyStore';
import { getDraft, setDraftText, useDraft } from '../office/ui/chat/composerStore';
import { reportBubbleFailure } from './bubbleFailure';
import type { BubblePlacement } from './scene/bubbleLayout';

export const BUBBLE_MESSAGES = 8;

interface Props {
  agent: AgentState;
  // Where the bubble goes (above or below the buddy it belongs to), kept up to date by the overlay.
  placement: BubblePlacement;
  onClose: () => void;
}

export function ChatBubble({ agent, placement, onClose }: Props) {
  const id = agent.config.id;
  const appState = useAppState();
  const needsSetup = engineNeedsSetup(agent.config.adapter, appState);
  const terminal = isExternalAgent(agent); // a session in the user's terminal: read-only
  const readOnly = readOnlyNote(agent.config.external?.entrypoint);
  const continueMemory = useContinueMemory(sessionRefOf(agent)?.sessionId ?? null);
  const text = useDraft(id).text;
  const setText = useCallback(
    (next: string | ((current: string) => string)) =>
      setDraftText(id, typeof next === 'function' ? next(getDraft(id).text) : next),
    [id],
  );
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
    };
  }, []);
  const [error, setError] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const stick = useRef(true);

  // Type right away (main focused the window when the bubble opened)
  useEffect(() => {
    if (!terminal) inputRef.current?.focus();
  }, [id, terminal]);

  useLayoutEffect(() => {
    const el = listRef.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [agent.messages, agent.pendingApprovals.length]);

  const onScroll = () => {
    const el = listRef.current;
    if (el) stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
  };

  const sendMessageText = async (message: string): Promise<string | null> => {
    try {
      const result = await window.crew.sendMessage(id, message);
      if (result.ok) {
        stick.current = true;
        return null;
      }
      return result.error;
    } catch (e) {
      return errorMessage(e);
    }
  };

  const sendingRef = useRef(false);
  const send = async () => {
    const message = text.trim();
    if (!message || sendingRef.current) return;
    sendingRef.current = true;
    setError(null);
    try {
      const failure = await sendMessageText(message);
      if (failure === null) setText((current) => textAfterSend(current, message));
      else
        reportBubbleFailure(failure, {
          agentId: id,
          agentName: agent.config.name,
          isOpen: () => open.current,
          showError: setError,
          note: (reply) => quickReplyStore.add(reply),
        });
    } finally {
      sendingRef.current = false;
    }
  };

  const [pttHotkey] = useSetting('voice.pttHotkey');
  const [previewSeconds] = useSetting('voice.previewSeconds');
  const voice = useVoiceInput({
    agentId: id,
    enabled: !needsSetup && !terminal,
    hotkey: pttHotkey,
    previewSeconds,
    send: sendMessageText,
    toTextBox: (spoken) =>
      setText((current) => (current.trim() ? `${current.trim()} ${spoken}` : spoken)),
  });

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void send();
    }
  };

  const messages = agent.messages.slice(-BUBBLE_MESSAGES);
  const hidden = agent.messages.length - messages.length;

  return (
    <section
      className="chat-bubble"
      data-hit
      aria-label={`Chat with ${agent.config.name}`}
      data-side={placement.side}
      style={{
        left: placement.left,
        top: placement.top,
        width: placement.width,
        height: placement.height,
        ['--accent' as string]: agent.config.color,
        ['--tail-x' as string]: `${placement.tailX}px`,
      }}
    >
      <header className="cb-header">
        <span className="cb-avatar" aria-hidden="true">
          <AgentFace characterId={agent.config.characterId} name={agent.config.name} />
        </span>
        <div className="cb-title">
          <InlineEdit
            className="cb-name"
            value={agent.config.name}
            label="name"
            maxLength={MAX_NAME_LENGTH}
            onSave={(next) => saveIdentity(id, { name: next })}
          />
          {terminal && (
            <span className="terminal-badge" {...tip('Runs in your terminal')}>
              &gt;_
            </span>
          )}
          <InlineEdit
            className="cb-role"
            value={agent.config.role}
            label="role"
            maxLength={MAX_ROLE_EDIT_LENGTH}
            allowEmpty
            placeholder="Add a role"
            onSave={(next) => saveIdentity(id, { role: next })}
          />
        </div>
        <span className="cb-state" data-semantic={semanticState(agent.visual)}>
          <StateBadge visual={agent.visual} size="sm" />
          {stateText(agent.visual)}
        </span>
        <button
          type="button"
          className="ghost compact icon-button"
          onClick={onClose}
          aria-label="Close chat"
          {...tip('Close chat', { side: 'bottom' })}
        >
          <Icon icon={X} />
        </button>
      </header>
      <div className="cb-subheader">
        <span className="cb-label" {...tip(agent.label, { side: 'bottom' })}>
          {agent.label}
        </span>
        <button type="button" className="cb-link" onClick={() => void window.crew.focusOffice()}>
          <Icon icon={ExternalLink} />
          Open in office
        </button>
      </div>

      <SessionMonitor agent={agent} compact />

      <div className="cb-list" ref={listRef} onScroll={onScroll}>
        {hidden > 0 && (
          <p className="cb-hint">
            {hidden === 1 ? '1 earlier message is' : `${hidden} earlier messages are`} in the office
            window.
          </p>
        )}
        {agent.messages.length === 0 && agent.pendingApprovals.length === 0 && (
          <p className="cb-hint">
            {terminal
              ? `Nothing yet. ${readOnly.replace('Read-only: this', 'This')}.`
              : agent.config.adapter === 'mock'
                ? 'Send "demo" to see every state.'
                : `Ask ${agent.config.name} something.`}
          </p>
        )}
        {messages.map((m) => (
          <div key={m.id} className={`cb-msg cb-${m.role}`}>
            {m.text}
            {m.streaming && <span className="cb-caret" />}
          </div>
        ))}
        {agent.pendingApprovals.map((a) => (
          <ApprovalCard
            key={a.requestId}
            agentId={id}
            agentName={agent.config.name}
            approval={a}
            terminal={terminal}
          />
        ))}
      </div>

      {terminal ? (
        continueMemory !== null ? null : (
          <footer className="cb-input" data-testid="readonly-next">
            <p className="cb-hint">
              <strong>{readOnly}.</strong> {replyElsewhereNote(agent.config.external?.entrypoint)}
            </p>
            <ContinueInCrewButton agent={agent} />
          </footer>
        )
      ) : needsSetup ? (
        <footer className="cb-input">
          <p className="cb-hint">
            {engineLabel(agent.config)} needs setting up first. Do that in the office window.
          </p>
        </footer>
      ) : (
        <footer className="cb-input">
          {error && <ErrorNote error={error} agent={agent.config.name} />}
          <VoiceBar
            ui={voice.ui}
            onSendNow={voice.sendNow}
            onCancel={voice.cancelPreview}
            onEdit={voice.editPreview}
            onDismissError={voice.dismissError}
          />
          <textarea
            ref={inputRef}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder={`Message ${agent.config.name} (Enter to send)`}
            rows={2}
          />
          <div className="cb-actions">
            <button
              type="button"
              className="secondary compact mic-button"
              data-recording={voice.ui.phase === 'recording' ? 'true' : 'false'}
              aria-label="Hold to talk"
              onPointerDown={(e) => {
                e.preventDefault();
                e.currentTarget.setPointerCapture(e.pointerId);
                voice.pressMic();
              }}
              onPointerUp={voice.releaseMic}
              onPointerCancel={voice.releaseMic}
              {...tip('Hold to talk. Speech is turned into text on this computer.')}
            >
              <Icon icon={Mic} />
              Hold to talk
            </button>
            {agent.busy && (
              <button
                type="button"
                className="danger compact"
                onClick={() => void window.crew.stopAgent(id)}
              >
                <Icon icon={Square} />
                Stop
              </button>
            )}
            <button
              type="button"
              className="compact"
              onClick={() => void send()}
              disabled={text.trim() === ''}
            >
              <Icon icon={Send} />
              Send
            </button>
          </div>
        </footer>
      )}
    </section>
  );
}
