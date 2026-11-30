import { engineNeedsSetup, isEngine } from '@shared/engines';
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from 'react';
import {
  GitBranch,
  GripVertical,
  ListPlus,
  Mic,
  Paperclip,
  SlidersHorizontal,
  Square,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  MAX_NAME_LENGTH,
  MAX_ROLE_EDIT_LENGTH,
  isExternalAgent,
  type AgentState,
} from '@shared/agent';
import { readOnlyNote, replyElsewhereNote } from '@shared/external';
import {
  refFromParsed,
  splitAttachmentTrailer,
  withAttachmentTrailer,
  type AttachmentRef,
} from '@shared/attachments';
import { workflowTagFor } from '@shared/workflow';
import {
  labelRepeatsState,
  shortcutLabel,
  shortName,
  shortStatus,
  stateText,
  stripErrorPrefix,
} from '../../shared/copy';
import { Icon } from '../../shared/theme/Icon';
import { StateBadge } from '../../shared/theme/StateBadge';
import { tip } from '../../shared/theme/TooltipHost';
import { useAgents } from '../../shared/useAgents';
import { useAppState } from '../../shared/useAppState';
import { useSetting } from '../../shared/useSettings';
import { orderItems } from '@shared/queue/model';
import { isLive, type QueueItemView } from '@shared/queue/types';
import { useAgentQueue, waitingCount } from '../../shared/queueStore';
import { useClock } from '../../shared/useClock';
import { useVoiceInput } from '../voice/useVoiceInput';
import { QueueList } from './queue/QueueList';
import { QueueOptions } from './queue/QueueOptions';
import { enqueueMessage, removeQueued, stopAndSend, updateQueued } from './queue/queueActions';
import {
  composerMode,
  defaultOptions,
  isDefaultOptions,
  lastEditable,
  summaryOf,
} from './queue/queueText';
import { useCallAgent } from './calls/callPanelState';
import { useWorkflowRuns } from '../../shared/useWorkflows';
import { AgentSettings, PermissionLabel } from './AgentSettings';
import { EngineChip } from './EngineChip';
import { saveIdentity } from './agentIdentity';
import { InlineEdit } from './InlineEdit';
import { signalFor, takeRenameRequest, useRenameRequest } from './renameState';
import { ApprovalCard } from './ApprovalCard';
import { SetupCardFor } from './CliSetupCard';
import { ErrorNote } from './ErrorNote';
import { errorMessage, formatCount } from './format';
import { endMessageDrag, startMessageDrag } from './handoffDnd';
import { openHandoff } from './handoffDraft';
import { openRunView } from './runview';
import { SaveReplyButton } from './deliverables';
import { turnOfMessage } from './runview/chatJump';
import { PathText } from './PathText';
import { AgentFace } from './AgentSticker';
import { PlanChecklist } from './PlanChecklist';
import { SessionMonitor } from './SessionMonitor';
import { ExternalSessionInfo } from './ExternalSessionInfo';
import { HelpersList } from './HelpersList';
import { ContinueInCrewButton } from './ContinueInCrewButton';
import { sessionRefOf } from './sessions/continueInCrew';
import { useContinueMemory } from './sessions/continueMemory';
import { Presence } from './Presence';
import { VoiceBar } from './VoiceBar';
import { useMaybeOffice, useOfficeUi } from './useOffice';
import { isProMode } from '../../shared/uiModeBoot';
import { takeReloadDraft } from './reloadState';
import { AttachButton } from './chat/AttachButton';
import { DraftChips, SplitMessage } from './chat/AttachmentChips';
import { AutoGrowTextarea } from './chat/AutoGrowTextarea';
import { useSentPulse } from './chat/useSentPulse';
import { canSubmit, placeholderFor } from './chat/composerModel';
import {
  addFiles,
  beginEdit,
  clearAfterSend,
  endEdit,
  endEditGone,
  dismissNotice,
  getDraft,
  removeFile,
  seedDraftText,
  setDraftText,
  setStagedFiles,
  useEditingId,
  stageDraftFiles,
  useDraft,
} from './chat/composerStore';
import { filesFromPaste, useDropTarget } from './chat/useDropTarget';
import { ComposerPickers } from './chat/ComposerPickers';
import { SlashMenu, useSlashMenu } from './chat/SlashMenu';
import { runSlash, type Picker } from './chat/slashCommands';
import { ChatResizer } from './panelChrome/ChatResizer';
import { setChatSize, useChatSize, useChatWidth } from './panelChrome/chatPanelStore';
import { ExpandControl } from './panelChrome/ExpandControl';
import { HandoffBar, HeldSendBanner } from './HandoffBar';
import { isHeldRefusal } from '@shared/sessionHandoff';
import { useExpandable } from './panelChrome/useExpandable';

// The character picker draws 3D previews
const CharacterPicker = lazy(() =>
  import('./CharacterPicker').then((m) => ({ default: m.CharacterPicker })),
);

interface Props {
  agent: AgentState;
  onClose: () => void;
}

export function ChatPanel({ agent, onClose }: Props) {
  const office = useMaybeOffice();
  const ui = useOfficeUi();
  const pro = isProMode();
  const appState = useAppState();
  const id = agent.config.id;
  const name = agent.config.name;
  const agents = useAgents();
  const workflowRuns = useWorkflowRuns();
  const terminal = isExternalAgent(agent); // a session in the user's terminal: read-only
  const readOnly = readOnlyNote(agent.config.external?.entrypoint);
  const continueMemory = useContinueMemory(sessionRefOf(agent)?.sessionId ?? null);
  // Terminal sessions can send (drag their messages to an agent) but never receive.
  const others = agents.filter((a) => a.config.id !== id && !isExternalAgent(a));
  const needsSetup = engineNeedsSetup(agent.config.adapter, appState);

  // The half-written message is kept per agent (chat/composerStore.ts)
  useState(() => {
    seedDraftText(id, takeReloadDraft(id));
  });
  const draft = useDraft(id);
  const text = draft.text;
  const files = draft.files;
  const setText = useCallback(
    (next: string | ((current: string) => string)) =>
      setDraftText(id, typeof next === 'function' ? next(getDraft(id).text) : next),
    [id],
  );
  const attach = useCallback((picked: File[]) => void addFiles(id, picked), [id]);
  const [staging, setStaging] = useState(false);
  const panelRef = useRef<HTMLElement>(null);
  const size = useChatSize();
  const savedWidth = useChatWidth();
  useExpandable('chat', size, setChatSize, 3);
  const dropping = useDropTarget(panelRef, attach, !terminal && !needsSetup);
  const queueView = useAgentQueue(id);
  const waiting = waitingCount(queueView);
  const mode = composerMode(agent.busy, waiting);
  const editingId = useEditingId(id);
  const [draftOptions, setDraftOptions] = useState(defaultOptions);
  const [optionsOpen, setOptionsOpen] = useState(false);
  // The model / effort / mode menu above the composer (a chip or a typed /model opens it).
  const [picker, setPicker] = useState<Picker | null>(null);
  const [confirmAuto, setConfirmAuto] = useState(false);
  const slash = useSlashMenu(text, agent.config.adapter, setText);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const clockNow = useClock(false);
  const sameRoom = others.filter(
    (a) => (a.config.roomId ?? null) === (agent.config.roomId ?? null),
  );
  // The message being edited started or went away meanwhile
  const editing =
    (editingId !== null && queueView?.items.find((i) => i.id === editingId && isLive(i.status))) ||
    null;
  useEffect(() => {
    if (editingId !== null && editing === null) endEditGone(id);
  }, [id, editingId, editing]);
  // "Rename..." from a context menu (or anywhere): open the name or the role for editing in the
  // header
  const renameRequest = useRenameRequest();
  const nameSignal = signalFor(renameRequest, id, 'name');
  const roleSignal = signalFor(renameRequest, id, 'role');
  const forgetRename = useCallback(() => takeRenameRequest(id), [id]);
  const [error, setError] = useState<string | null>(null);
  const [characterError, setCharacterError] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  // The element the agent settings sheet is drawn into (over the message list).
  const [sheetHost, setSheetHost] = useState<HTMLDivElement | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const stickToBottom = useRef(true);
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [sent, pulseSent] = useSentPulse();

  // Close the handoff menu when clicking anywhere else
  useEffect(() => {
    if (menuFor === null) return;
    const close = (e: MouseEvent) => {
      const target = e.target as Element | null;
      if (!target?.closest('.handoff-menu, .msg-handoff')) setMenuFor(null);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [menuFor]);

  // Auto-scroll while the user is at the bottom; stop if they scroll up to read
  useLayoutEffect(() => {
    const el = listRef.current;
    if (el && stickToBottom.current) el.scrollTop = el.scrollHeight;
  }, [agent.messages, agent.pendingApprovals.length, agent.busy, agent.visual]);

  // the list gets shorter when a line appears above or below it
  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    const watch = new ResizeObserver(() => {
      if (stickToBottom.current) el.scrollTop = el.scrollHeight;
    });
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  const onScroll = useCallback(() => {
    const el = listRef.current;
    if (el) stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
  }, []);

  /** The one way a typed or spoken message becomes a turn: sendMessage. Null = sent, else the error. */
  const sendMessageText = async (message: string): Promise<string | null> => {
    try {
      const result = await window.crew.sendMessage(id, message);
      if (result.ok) {
        stickToBottom.current = true;
        return null;
      }
      // Another writer holds the session (the Claude app, or Crew cannot tell): not an error.
      if (isHeldRefusal(result.error)) return await queueMessage(message);
      return result.error;
    } catch (e) {
      return errorMessage(e);
    }
  };

  // A typed or spoken message
  const sendOrQueue = async (message: string): Promise<string | null> => {
    if (mode === 'send') return sendMessageText(message);
    return queueMessage(message);
  };

  const queueMessage = async (message: string): Promise<string | null> => {
    const failure = await enqueueMessage(
      id,
      message,
      isDefaultOptions(draftOptions) ? undefined : draftOptions,
    );
    if (failure === null) {
      stickToBottom.current = true;
      setDraftOptions(defaultOptions());
      setOptionsOpen(false);
    }
    return failure;
  };

  const composeMessage = async (
    message: string,
  ): Promise<{ text: string; refs: AttachmentRef[] } | null> => {
    if (getDraft(id).files.length === 0) return { text: message, refs: [] };
    setStaging(true);
    const staged = await stageDraftFiles(id);
    setStaging(false);
    if (!staged.ok) {
      setError(staged.error);
      return null;
    }
    return { text: withAttachmentTrailer(message, staged.refs), refs: staged.refs };
  };

  const send = async (command?: string) => {
    const message = (command ?? text).trim();
    if (!canSubmit(message, files.length) || staging) return;
    setError(null);
    // "/model opus", "/clear", "/plan"
    if (!editing && message.startsWith('/')) {
      const outcome = await runSlash(agent, message);
      if (outcome.handled) {
        if (outcome.error) setError(outcome.error);
        if (outcome.open) {
          setPicker(outcome.open);
          setConfirmAuto(outcome.confirmAuto === true);
        }
        return;
      }
    }
    const composed = await composeMessage(message);
    if (!composed) return;
    if (editing) {
      const failure = await updateQueued(editing.id, { text: composed.text });
      if (failure === null) {
        clearAfterSend(id, composed.refs, text);
        endEdit(id);
        pulseSent();
      } else setError(failure);
      return;
    }
    const failure = await sendOrQueue(composed.text);
    if (failure === null) {
      clearAfterSend(id, composed.refs, text);
      pulseSent();
    } else setError(failure);
  };

  /** Ctrl+Enter / Alt+Enter */
  const stopAndSendNow = async () => {
    const message = text.trim();
    if (!canSubmit(message, files.length) || editing || staging) return;
    if (mode === 'send') return send();
    setError(null);
    const composed = await composeMessage(message);
    if (!composed) return;
    const failure = await stopAndSend(id, composed.text);
    if (failure === null) {
      stickToBottom.current = true;
      clearAfterSend(id, composed.refs, text);
      pulseSent();
    } else setError(failure);
  };

  const startEdit = (item: QueueItemView) => {
    // a queued message carries its files in the text: the words go back in the box and the files
    // come back as chips
    const parsed = splitAttachmentTrailer(item.text);
    beginEdit(id, item.id, parsed.body, parsed.files.map(refFromParsed));
    window.setTimeout(() => {
      const box = inputRef.current;
      if (!box) return;
      box.focus();
      box.setSelectionRange(box.value.length, box.value.length);
    }, 0);
  };
  // "Cancel" on the waiting banner
  const cancelHeldSend = async () => {
    const waitingItems = orderItems(queueView?.items.filter((i) => isLive(i.status)) ?? []);
    const bodies: string[] = [];
    const files: AttachmentRef[] = [];
    // file chips come back only into an empty file shelf; otherwise the attachment lines stay in
    // the words
    const chips = getDraft(id).files.length === 0;
    for (const item of waitingItems) {
      if ((await removeQueued(id, item.id)) !== null) continue;
      if (chips) {
        const parsed = splitAttachmentTrailer(item.text);
        bodies.push(parsed.body);
        files.push(...parsed.files.map(refFromParsed));
      } else bodies.push(item.text);
    }
    if (bodies.length === 0) return;
    const typed = text.trim();
    setText([...bodies, ...(typed ? [typed] : [])].join('\n\n'));
    if (files.length > 0) setStagedFiles(id, files);
    window.setTimeout(() => inputRef.current?.focus(), 0);
  };
  const cancelEdit = () => {
    endEdit(id);
  };

  const [pttHotkey] = useSetting('voice.pttHotkey');
  const [previewSeconds] = useSetting('voice.previewSeconds');
  // While a call is open its panel owns push-to-talk (two listeners on one key would both record).
  const onCall = useCallAgent() !== null;
  const voice = useVoiceInput({
    agentId: id,
    enabled: !needsSetup && !terminal && !onCall,
    hotkey: pttHotkey,
    previewSeconds,
    send: sendOrQueue,
    toTextBox: (spoken) =>
      setText((current) => (current.trim() ? `${current.trim()} ${spoken}` : spoken)),
  });
  const speaking = !agent.config.voiceMuted;

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    const menu = editing ? false : slash.onKey(e);
    if (typeof menu === 'object') {
      void send(menu.run);
      return;
    }
    if (menu) return;
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      if (e.ctrlKey || e.altKey || e.metaKey) void stopAndSendNow();
      else void send();
    } else if (e.key === 'ArrowUp' && text === '' && !editing && !e.shiftKey && !e.altKey) {
      // like Claude Code: the up arrow in an empty box brings back the last queued message to edit
      const last = lastEditable(queueView?.items ?? []);
      if (last) {
        e.preventDefault();
        startEdit(last);
      }
    } else if (e.key === 'Escape' && editing) {
      e.preventDefault();
      e.stopPropagation();
      cancelEdit();
    }
  };

  const resetCharacter = async () => {
    setCharacterError(null);
    try {
      await window.crew.saveVrmChoice(id, null);
      office?.useDefaultCharacter(id);
    } catch (e) {
      setCharacterError(errorMessage(e));
    }
  };

  const tokens = agent.tokens;
  const last = agent.messages.at(-1);
  // Sent, and nothing has come back yet: show where the reply will land.
  const waitingForReply =
    agent.busy &&
    agent.pendingApprovals.length === 0 &&
    (last === undefined || last.role === 'user' || last.role === 'system');
  const showError = agent.visual === 'error' && !agent.busy;
  // an open approval card says what is being asked in its own title, so the status line does not
  // repeat it
  const doing =
    agent.label !== '' &&
    agent.pendingApprovals.length === 0 &&
    !labelRepeatsState(agent.label, agent.visual);

  // Closing the panel puts it back to its normal size, so the next chat opens the way chats open
  const close = () => {
    setChatSize('normal');
    onClose();
  };

  return (
    <aside
      ref={panelRef}
      className="chat"
      aria-label={`Chat with ${name}`}
      data-size={size}
      data-dragging={dropping ? 'true' : undefined}
      style={
        {
          '--accent': agent.config.color,
          // the width the user dragged it to (only the normal size: the large and full sizes have
          // their own)
          ...(size === 'normal' && savedWidth !== null
            ? { '--chat-width': `${savedWidth}px` }
            : {}),
        } as CSSProperties
      }
    >
      {size === 'normal' && <ChatResizer panelRef={panelRef} width={savedWidth} />}
      <div className="chat-drop" aria-hidden="true">
        <Icon icon={Paperclip} size="md" />
        <span>Drop to attach to {shortName(name)}</span>
      </div>
      <header className="chat-header">
        <span className="avatar" aria-hidden="true">
          <AgentFace characterId={agent.config.characterId} name={name} />
        </span>
        <div className="chat-title">
          <InlineEdit
            className="chat-name"
            value={name}
            label="name"
            maxLength={MAX_NAME_LENGTH}
            startSignal={nameSignal}
            onStarted={forgetRename}
            onSave={(next) => saveIdentity(id, { name: next })}
          />
          <span className="chat-role">
            {terminal && (
              <span
                className="terminal-badge"
                {...tip('Runs in your terminal')}
                aria-label="Terminal session"
              >
                &gt;_
              </span>
            )}
            <InlineEdit
              className="chat-role-text"
              value={agent.config.role}
              label="role"
              maxLength={MAX_ROLE_EDIT_LENGTH}
              allowEmpty
              placeholder="Add a role"
              startSignal={roleSignal}
              onStarted={forgetRename}
              onSave={(next) => saveIdentity(id, { role: next })}
            />
            <span className="chat-role-sep" aria-hidden="true">
              ·
            </span>
            <EngineChip
              config={agent.config}
              model={terminal ? agent.model : agent.config.model}
              used={terminal ? null : agent.model}
              effort={agent.config.effort ?? null}
            />
            {/* the mode has its own chip in the composer; the header keeps it only where there is no composer to show it */}
            {!terminal && (needsSetup || !isEngine(agent.config.adapter)) && (
              <>
                <span className="chat-role-sep" aria-hidden="true">
                  ·
                </span>
                <PermissionLabel agent={agent} />
              </>
            )}
          </span>
        </div>
        {!terminal && (
          <button
            type="button"
            className="ghost icon-button compact speaker-toggle"
            aria-pressed={!speaking}
            aria-label={
              speaking ? `Mute ${agent.config.name}'s voice` : `Unmute ${agent.config.name}'s voice`
            }
            data-muted={speaking ? 'false' : 'true'}
            onClick={() => void window.crew.updateAgent(id, { voiceMuted: speaking })}
            {...tip(
              speaking
                ? `${shortName(name)} speaks short updates. Click to mute.`
                : `${shortName(name)} is muted. Click to unmute.`,
              { side: 'bottom' },
            )}
          >
            <Icon icon={speaking ? Volume2 : VolumeX} />
          </button>
        )}
        {!terminal && (
          <button
            type="button"
            className="ghost icon-button compact"
            aria-label="Agent settings"
            aria-expanded={settingsOpen}
            aria-controls={`settings-${id}`}
            onClick={() => setSettingsOpen(!settingsOpen)}
            {...tip('Agent settings', { side: 'bottom' })}
          >
            <Icon icon={SlidersHorizontal} />
          </button>
        )}
        <ExpandControl size={size} onChange={setChatSize} subject="chat" levels={3} />
        <button
          type="button"
          className="ghost icon-button compact"
          onClick={close}
          aria-label="Close chat"
          {...tip('Close chat', { side: 'bottom' })}
        >
          <Icon icon={X} />
        </button>
      </header>

      <div className="chat-status" data-state={agent.visual}>
        <StateBadge visual={agent.visual} size="sm" />
        <span className="chat-state">{stateText(agent.visual)}</span>
        {doing && (
          <span className="chat-doing" {...tip(agent.label, { side: 'bottom' })}>
            {shortStatus(agent.label)}
          </span>
        )}
        <span
          className="chat-turns"
          {...(tokens
            ? tip(
                [
                  formatCount(tokens.input + tokens.cacheWrite) + ' new',
                  formatCount(tokens.cacheRead) + ' cached',
                  formatCount(tokens.output) + ' out',
                  agent.contextWindow ? 'Context window ' + formatCount(agent.contextWindow) : '',
                ]
                  .filter(Boolean)
                  .join(' · '),
                { side: 'bottom' },
              )
            : {})}
        >
          {agent.turnCount} {agent.turnCount === 1 ? 'turn' : 'turns'}
        </span>
      </div>

      {!terminal && <HandoffBar agent={agent} />}

      {terminal ? (
        <div className="readonly-banner" role="note" data-testid="readonly-banner">
          {/* the header already carries the >_ badge; the banner only says what it means */}
          {readOnly}
          {agent.config.workspacePath && (
            <div className="muted small">
              <PathText path={agent.config.workspacePath} mode="middle" max={52} />
            </div>
          )}
          <ExternalSessionInfo agent={agent} />
        </div>
      ) : (
        <AgentSettings
          agent={agent}
          open={settingsOpen}
          onRemoved={close}
          sheetHost={sheetHost}
          characterSlot={
            pro ? undefined : (
              <div className="setting-block">
                <h3 className="setting-title">Character</h3>
                <div className="setting-actions">
                  <button
                    type="button"
                    className="secondary compact"
                    onClick={() => setPickerOpen(true)}
                  >
                    Change…
                  </button>
                  {ui.customRigs.has(id) && (
                    <button
                      type="button"
                      className="secondary compact"
                      onClick={() => void resetCharacter()}
                    >
                      Use default
                    </button>
                  )}
                </div>
                {characterError && <ErrorNote error={characterError} agent={name} />}
              </div>
            )
          }
        />
      )}

      <div className="chat-body" ref={setSheetHost}>
        <PlanChecklist todos={agent.todos} />
        <HelpersList agent={agent} />
        <SessionMonitor agent={agent} hideTodos hideModel />
        <div className="chat-list" ref={listRef} onScroll={onScroll} role="log" aria-live="polite">
          {agent.messages.length === 0 && agent.pendingApprovals.length === 0 && (
            <div className="chat-empty">
              <p>
                {terminal
                  ? 'Nothing yet. Prompts, tool use and replies from this session show here.'
                  : agent.config.adapter === 'mock'
                    ? 'Say “demo” to see every state.'
                    : `Ask ${shortName(name)} something.`}
              </p>
            </div>
          )}
          {agent.messages.map((m) => {
            // Every real message can be handed to another agent (not the app's own system notes).
            const canHandOff = m.role !== 'system' && !m.streaming && m.text.trim() !== '';
            const tag = workflowTagFor(workflowRuns, m.id);
            const turnOfThis = turnOfMessage(m.id);
            return (
              <div key={m.id} className={`msg msg-${m.role}`} data-msg-id={m.id}>
                {canHandOff && (
                  <div className="msg-tools">
                    <span
                      className="msg-grip"
                      role="img"
                      aria-label="Drag onto a character to hand this off"
                      {...tip('Drag onto a character to hand this off', { side: 'bottom' })}
                      draggable
                      onDragStart={(e) =>
                        startMessageDrag(
                          e.nativeEvent,
                          id,
                          m.text,
                          e.currentTarget.closest('.msg') ?? undefined,
                        )
                      }
                      onDragEnd={endMessageDrag}
                    >
                      <Icon icon={GripVertical} />
                    </span>
                    <button
                      type="button"
                      className="ghost compact msg-handoff"
                      aria-haspopup="menu"
                      aria-expanded={menuFor === m.id}
                      onClick={() => setMenuFor(menuFor === m.id ? null : m.id)}
                    >
                      Hand off…
                    </button>
                    {turnOfThis !== null && (
                      <button
                        type="button"
                        className="ghost compact msg-handoff msg-flow"
                        data-testid="msg-view-flow"
                        aria-label="View as flowchart"
                        onClick={() => openRunView({ agentId: id, turnId: turnOfThis })}
                        {...tip('See what it did, step by step')}
                      >
                        <Icon icon={GitBranch} />
                        <span className="msg-tool-label">View as flowchart</span>
                      </button>
                    )}
                    {m.role === 'assistant' && (
                      <SaveReplyButton
                        agentId={id}
                        target={{ messageId: m.id }}
                        className="ghost compact msg-handoff msg-flow"
                      />
                    )}
                    {menuFor === m.id && (
                      <ul className="handoff-menu" role="menu">
                        {others.length === 0 && (
                          <li className="muted small">Hire a second agent first.</li>
                        )}
                        {others.map((other) => (
                          <li key={other.config.id}>
                            <button
                              type="button"
                              role="menuitem"
                              className="ghost"
                              onClick={() => {
                                setMenuFor(null);
                                openHandoff({ fromId: id, toId: other.config.id, content: m.text });
                              }}
                            >
                              <span className="dot" style={{ background: other.config.color }} />
                              <span className="menu-name">{other.config.name}</span>
                              <span className="muted small menu-role">{other.config.role}</span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
                {tag && (
                  <div className="workflow-tag" data-testid="workflow-tag">
                    {tag}
                  </div>
                )}
                <div className="msg-text">
                  {m.role === 'user' ? <SplitMessage text={m.text} /> : m.text}
                  {m.streaming && <span className="caret" aria-hidden="true" />}
                </div>
              </div>
            );
          })}
          {waitingForReply && (
            <div className="msg msg-assistant msg-pending" aria-label={`${name} is working on it`}>
              <span className="skeleton" />
              <span className="skeleton skeleton-short" />
            </div>
          )}
          {agent.pendingApprovals.map((a) => (
            <ApprovalCard
              key={a.requestId}
              agentId={id}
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
        </div>
      </div>

      {terminal ? (
        continueMemory !== null ? null : (
          <footer className="chat-input chat-input-readonly" data-testid="readonly-next">
            <div className="readonly-next" role="note">
              <strong data-testid="readonly-where">{readOnly}.</strong>{' '}
              <span data-testid="readonly-reply">
                {replyElsewhereNote(agent.config.external?.entrypoint)}
              </span>
              <ContinueInCrewButton agent={agent} />
            </div>
          </footer>
        )
      ) : needsSetup ? (
        <SetupCardFor adapter={agent.config.adapter} state={appState} />
      ) : (
        <footer className="chat-input">
          {queueView && (queueView.items.length > 0 || queueView.config.paused) && (
            <QueueList
              agent={agent}
              view={queueView}
              others={sameRoom}
              onEditText={startEdit}
              onError={setError}
            />
          )}
          {queueView?.heldByClaude === true && (
            <HeldSendBanner agentId={id} onCancel={cancelHeldSend} />
          )}
          {error && <ErrorNote error={error} agent={name} />}
          <VoiceBar
            ui={voice.ui}
            onSendNow={voice.sendNow}
            onCancel={voice.cancelPreview}
            onEdit={voice.editPreview}
            onDismissError={voice.dismissError}
          />
          {editing && (
            <p className="q-editing" role="status">
              Editing a queued message. Enter saves it, Esc leaves it as it was.
            </p>
          )}
          {draft.notice && (
            <p className="composer-notice" role="status">
              <span>{draft.notice}</span>
              <button type="button" className="ghost compact" onClick={() => dismissNotice(id)}>
                Dismiss
              </button>
            </p>
          )}
          <div
            className="composer-box"
            data-over={dropping ? 'true' : undefined}
            data-sent={sent ? 'true' : undefined}
          >
            {!editing && <SlashMenu state={slash} id={`slash-${id}`} />}
            <DraftChips files={files} onRemove={(fileId) => removeFile(id, fileId)} />
            <AutoGrowTextarea
              ref={inputRef}
              within=".chat"
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={onKeyDown}
              onPaste={(e) => {
                // a picture on the clipboard (or a file copied in Explorer) becomes a chip; any
                // text pastes exactly as it is
                const pasted = filesFromPaste(e);
                if (pasted) {
                  e.preventDefault();
                  attach(pasted);
                }
              }}
              placeholder={placeholderFor(shortName(name), mode)}
              aria-label={mode === 'queue' ? `Queue a message for ${name}` : `Message ${name}`}
              aria-keyshortcuts={
                mode === 'queue' ? 'Enter Control+Enter Alt+Enter ArrowUp' : undefined
              }
              data-editing={editing ? 'true' : undefined}
              aria-autocomplete="list"
              aria-controls={slash.items && !editing ? `slash-${id}` : undefined}
              aria-activedescendant={
                slash.items && !editing
                  ? `slash-${id}-${slash.items[slash.active]?.name ?? ''}`
                  : undefined
              }
            />
            {optionsOpen && mode === 'queue' && (
              <div
                className="q-pop q-draft"
                role="group"
                aria-label="Options for the next queued message"
              >
                <QueueOptions
                  value={draftOptions}
                  onChange={setDraftOptions}
                  others={sameRoom}
                  queueDefault={queueView?.config.onFail ?? 'skip'}
                />
              </div>
            )}
            <div className="composer-bar" data-busy={agent.busy ? 'true' : undefined}>
              <AttachButton name={shortName(name)} compact onFiles={attach} />
              <button
                type="button"
                className="ghost icon-button compact mic-button"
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
              {mode === 'queue' && !editing && (
                <button
                  type="button"
                  className="ghost icon-button compact q-options-button"
                  aria-label="Options"
                  aria-expanded={optionsOpen}
                  data-set={isDefaultOptions(draftOptions) ? undefined : 'true'}
                  onClick={() => setOptionsOpen(!optionsOpen)}
                  {...tip(
                    isDefaultOptions(draftOptions)
                      ? 'Conditions, limits and a start time for this message'
                      : summaryOf(
                          draftOptions,
                          (x) => sameRoom.find((a) => a.config.id === x)?.config.name ?? null,
                          clockNow,
                        ).join(' · '),
                  )}
                >
                  <Icon icon={ListPlus} />
                </button>
              )}
              <span className="chat-input-spacer" />
              <ComposerPickers
                agent={agent}
                open={picker}
                onOpen={(next) => {
                  setPicker(next);
                  setConfirmAuto(false);
                }}
                confirmAuto={confirmAuto}
                onError={setError}
              />
              {editing && (
                <button type="button" className="ghost compact" onClick={cancelEdit}>
                  Cancel
                </button>
              )}
              {agent.busy && (
                <button
                  type="button"
                  className="danger compact composer-stop"
                  aria-label={`Stop ${name}`}
                  onClick={() => void window.crew.stopAgent(id)}
                  {...tip(`Stop ${shortName(name)}`)}
                >
                  <Icon icon={Square} size={14} />
                  <span className="composer-stop-label">Stop</span>
                </button>
              )}
              {agent.busy && !editing && (
                <button
                  type="button"
                  className="secondary compact"
                  onClick={() => void stopAndSendNow()}
                  disabled={!canSubmit(text, files.length) || staging}
                  {...tip(`Stop ${shortName(name)} and send this next`, {
                    kbd: shortcutLabel('CommandOrControl+Enter'),
                  })}
                >
                  Stop and send
                </button>
              )}
              <button
                type="button"
                className="compact composer-send"
                onClick={() => void send()}
                disabled={!canSubmit(text, files.length) || staging}
                {...tip(
                  editing
                    ? 'Save the change'
                    : mode === 'queue'
                      ? `Queue it: it goes when ${shortName(name)} is free`
                      : 'Send',
                  { kbd: 'Enter' },
                )}
              >
                {editing ? 'Save' : mode === 'queue' ? 'Queue' : 'Send'}
              </button>
            </div>
          </div>
          <p className="composer-hint" aria-hidden="true">
            <span>
              <kbd>Enter</kbd> {mode === 'queue' ? 'queues' : 'sends'}
            </span>
            <span>
              <kbd>Shift</kbd> <kbd>Enter</kbd> new line
            </span>
            <span>
              <kbd>/</kbd> commands
            </span>
            <span>Drop or paste files to attach</span>
          </p>
        </footer>
      )}

      <Presence show={pickerOpen} panel>
        {pickerOpen && (
          <Suspense fallback={null}>
            <CharacterPicker agentId={id} onClose={() => setPickerOpen(false)} />
          </Suspense>
        )}
      </Presence>
    </aside>
  );
}
