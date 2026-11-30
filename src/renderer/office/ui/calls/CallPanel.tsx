import { engineNeedsSetup } from '@shared/engines';
import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { Mic, PhoneOff } from 'lucide-react';
import { isExternalAgent, type AgentState } from '@shared/agent';
import { labelRepeatsState, shortName, shortStatus, stateText } from '../../../shared/copy';
import { Icon } from '../../../shared/theme/Icon';
import { StateBadge } from '../../../shared/theme/StateBadge';
import { tip } from '../../../shared/theme/TooltipHost';
import { useAppState } from '../../../shared/useAppState';
import { useSetting } from '../../../shared/useSettings';
import { useVoiceInput } from '../../voice/useVoiceInput';
import { SetupCardFor } from '../CliSetupCard';
import { ErrorNote } from '../ErrorNote';
import { textAfterSend } from '../../../shared/textAfterSend';
import { errorMessage } from '../format';
import { VoiceBar } from '../VoiceBar';
import { hangUp } from './callPanelState';

interface Props {
  agent: AgentState;
  onOpenChat: (agentId: string) => void;
}

// The agent's latest reply, shortened by CSS for a small panel (display only: it is never copied
// into a call).
function lastReply(agent: AgentState): string {
  for (let i = agent.messages.length - 1; i >= 0; i--) {
    const m = agent.messages[i]!;
    if (m.role === 'assistant' && m.text.trim() !== '') return m.text.trim();
  }
  return '';
}

export function CallPanel({ agent, onOpenChat }: Props) {
  const id = agent.config.id;
  const name = agent.config.name;
  const appState = useAppState();
  const needsSetup = engineNeedsSetup(agent.config.adapter, appState);
  const terminal = isExternalAgent(agent);
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    input.current?.focus();
  }, [id, needsSetup]);

  const sendMessageText = async (message: string): Promise<string | null> => {
    try {
      const result = await window.crew.sendMessage(id, message);
      return result.ok ? null : result.error;
    } catch (e) {
      return errorMessage(e);
    }
  };

  // One send at a time (a quick second Enter would send the same words again), and what was typed
  // meanwhile stays.
  const sendingRef = useRef(false);
  const send = async () => {
    const message = text.trim();
    if (!message || sendingRef.current) return;
    sendingRef.current = true;
    setError(null);
    try {
      const failure = await sendMessageText(message);
      if (failure === null) setText((current) => textAfterSend(current, message));
      else setError(failure);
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
    } else if (e.key === 'Escape') {
      e.stopPropagation();
      hangUp();
    }
  };

  const reply = lastReply(agent);
  // the state is named once; the label only adds what the agent is doing (not "Idle" again)
  const doing =
    agent.label !== '' &&
    agent.pendingApprovals.length === 0 &&
    !labelRepeatsState(agent.label, agent.visual)
      ? agent.label
      : '';

  return (
    <aside
      className="call-panel"
      data-testid="call-panel"
      aria-label={`Call with ${name}`}
      style={{ '--accent': agent.config.color } as CSSProperties}
    >
      <header className="call-panel-head">
        <span className="call-panel-dot" aria-hidden="true" />
        <div className="call-panel-id">
          <strong className="call-panel-name" data-testid="call-panel-name">
            {name}
          </strong>
          <span
            className="call-panel-state"
            data-testid="call-panel-state"
            data-state={agent.visual}
          >
            <StateBadge visual={agent.visual} size="sm" />
            <span className="call-panel-state-text">{stateText(agent.visual)}</span>
            {doing && <span className="call-panel-doing">{shortStatus(doing)}</span>}
          </span>
        </div>
        <button
          type="button"
          className="ghost compact"
          onClick={() => onOpenChat(id)}
          {...tip('Open the full chat', { side: 'bottom' })}
        >
          Chat
        </button>
        <button
          type="button"
          className="secondary compact"
          data-testid="call-hangup"
          onClick={hangUp}
          {...tip('End the call', { side: 'bottom', kbd: 'Esc' })}
        >
          <Icon icon={PhoneOff} />
          Hang up
        </button>
      </header>

      {reply !== '' && <p className="call-panel-reply">{reply}</p>}

      {needsSetup ? (
        <SetupCardFor adapter={agent.config.adapter} state={appState} />
      ) : (
        <div className="call-panel-input">
          {error && <ErrorNote error={error} agent={name} />}
          <VoiceBar
            ui={voice.ui}
            onSendNow={voice.sendNow}
            onCancel={voice.cancelPreview}
            onEdit={voice.editPreview}
            onDismissError={voice.dismissError}
          />
          <textarea
            ref={input}
            data-testid="call-input"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder={`Say something to ${shortName(name)}…`}
            aria-label={`Message ${name}`}
            rows={2}
          />
          <div className="call-panel-actions">
            <button
              type="button"
              className="ghost icon-button mic-button"
              data-testid="call-mic"
              data-recording={voice.ui.phase === 'recording' ? 'true' : 'false'}
              aria-label="Hold to talk"
              onPointerDown={(e) => {
                e.preventDefault();
                e.currentTarget.setPointerCapture(e.pointerId);
                voice.pressMic();
              }}
              onPointerUp={voice.releaseMic}
              onPointerCancel={voice.releaseMic}
              {...tip(
                `Hold to talk (or hold ${pttHotkey === 'Backquote' ? 'backquote' : pttHotkey} outside the text box)`,
              )}
            >
              <Icon icon={Mic} />
            </button>
            <span className="call-panel-spacer" />
            <button
              type="button"
              onClick={() => void send()}
              disabled={text.trim() === ''}
              {...tip('Send', { kbd: 'Enter' })}
            >
              Send
            </button>
          </div>
        </div>
      )}
    </aside>
  );
}
