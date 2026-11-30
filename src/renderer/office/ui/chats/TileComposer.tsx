import { useCallback, useEffect, useState, type KeyboardEvent } from 'react';
import { Square } from 'lucide-react';
import type { AgentState } from '@shared/agent';
import { ComposerPickers } from '../chat/ComposerPickers';
import { SlashMenu, useSlashMenu } from '../chat/SlashMenu';
import { runSlash, type Picker } from '../chat/slashCommands';
import { shortName } from '../../../shared/copy';
import { useAgentQueue, waitingCount } from '../../../shared/queueStore';
import { Icon } from '../../../shared/theme/Icon';
import { tip } from '../../../shared/theme/TooltipHost';
import { AttachButton } from '../chat/AttachButton';
import { DraftChips } from '../chat/AttachmentChips';
import { AutoGrowTextarea } from '../chat/AutoGrowTextarea';
import { canSubmit, placeholderFor } from '../chat/composerModel';
import {
  addFiles,
  dismissNotice,
  endEditGone,
  removeFile,
  setDraftText,
  useDraft,
  useEditingId,
} from '../chat/composerStore';
import { sendDraft, type DraftMode } from '../chat/sendDraft';
import { filesFromPaste } from '../chat/useDropTarget';
import { useSentPulse } from '../chat/useSentPulse';
import { isLive } from '@shared/queue/types';
import { composerMode } from '../queue/queueText';
import { ErrorNote } from '../ErrorNote';

interface Props {
  agentId: string;
  name: string;
  busy: boolean;
  // The agent, for its model / effort / mode chips and slash commands (missing: the tile shows no
  // chips)
  agent?: AgentState;
  onFocused: () => void;
}

export function TileComposer({ agentId, name, busy, agent, onFocused }: Props) {
  const draft = useDraft(agentId);
  const queue = useAgentQueue(agentId);
  const mode = composerMode(busy, waitingCount(queue));
  const editingId = useEditingId(agentId);
  const editGone =
    editingId !== null &&
    queue !== null &&
    !queue.items.some((i) => i.id === editingId && isLive(i.status));
  useEffect(() => {
    if (editGone) endEditGone(agentId);
  }, [agentId, editGone]);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [sent, pulseSent] = useSentPulse();
  const attach = useCallback((picked: File[]) => void addFiles(agentId, picked), [agentId]);
  const ready = canSubmit(draft.text, draft.files.length) && !sending;

  const [picker, setPicker] = useState<Picker | null>(null);
  const [confirmAuto, setConfirmAuto] = useState(false);
  const setText = useCallback((next: string) => setDraftText(agentId, next), [agentId]);
  const slash = useSlashMenu(draft.text, agent?.config.adapter ?? 'mock', setText);

  const go = async (how: DraftMode, command?: string) => {
    if (!ready && command === undefined) return;
    setError(null);
    const words = (command ?? draft.text).trim();
    if (agent && words.startsWith('/')) {
      const outcome = await runSlash(agent, words);
      if (outcome.handled) {
        if (outcome.error) setError(outcome.error);
        if (outcome.open) {
          setPicker(outcome.open);
          setConfirmAuto(outcome.confirmAuto === true);
        }
        return;
      }
    }
    setSending(true);
    const failure = await sendDraft(agentId, how);
    setSending(false);
    if (failure !== null) setError(failure);
    else pulseSent();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    const menu = slash.onKey(e);
    if (typeof menu === 'object') {
      setDraftText(agentId, menu.run);
      void go(mode, menu.run);
      return;
    }
    if (menu) return;
    if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
    e.preventDefault();
    if (e.ctrlKey || e.altKey || e.metaKey) void go(mode === 'queue' ? 'stop-and-send' : 'send');
    else void go(mode);
  };

  return (
    <div className="tile-composer" onFocus={onFocused}>
      {error && <ErrorNote error={error} agent={name} />}
      {draft.notice && (
        <p className="composer-notice" role="status">
          <span>{draft.notice}</span>
          <button type="button" className="ghost compact" onClick={() => dismissNotice(agentId)}>
            Dismiss
          </button>
        </p>
      )}
      <div className="composer-box" data-sent={sent ? 'true' : undefined}>
        <SlashMenu state={slash} id={`tile-slash-${agentId}`} />
        <DraftChips files={draft.files} onRemove={(id) => removeFile(agentId, id)} />
        <AutoGrowTextarea
          within=".chat-tile"
          value={draft.text}
          onChange={(e) => setDraftText(agentId, e.target.value)}
          onKeyDown={onKeyDown}
          onPaste={(e) => {
            const pasted = filesFromPaste(e);
            if (pasted) {
              e.preventDefault();
              attach(pasted);
            }
          }}
          placeholder={placeholderFor(shortName(name), mode)}
          aria-label={mode === 'queue' ? `Queue a message for ${name}` : `Message ${name}`}
        />
        <div className="composer-bar" data-busy={busy ? 'true' : undefined}>
          <AttachButton name={shortName(name)} compact onFiles={attach} />
          <span className="chat-input-spacer" />
          {agent && (
            <ComposerPickers
              agent={agent}
              open={picker}
              onOpen={(next) => {
                setPicker(next);
                setConfirmAuto(false);
              }}
              confirmAuto={confirmAuto}
              onError={setError}
              compact
            />
          )}
          {busy && (
            <button
              type="button"
              className="danger compact composer-stop"
              aria-label={`Stop ${name}`}
              onClick={() => void window.crew.stopAgent(agentId)}
              {...tip(`Stop ${shortName(name)}`)}
            >
              <Icon icon={Square} size={14} />
              <span className="composer-stop-label">Stop</span>
            </button>
          )}
          <button
            type="button"
            className="compact composer-send"
            disabled={!ready}
            onClick={() => void go(mode)}
            {...tip(
              mode === 'queue' ? `Queue it: it goes when ${shortName(name)} is free` : 'Send',
              { kbd: 'Enter' },
            )}
          >
            {mode === 'queue' ? 'Queue' : 'Send'}
          </button>
        </div>
      </div>
    </div>
  );
}
