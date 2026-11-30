import { useEffect, useState } from 'react';
import { Check, FileStack } from 'lucide-react';
import { Icon } from '../../../shared/theme/Icon';
import { tip } from '../../../shared/theme/TooltipHost';
import { failureText, saveReplyMessage, saveReplyOfTurn } from './deliverableActions';
import { openDeliverables } from './deliverablesState';

type Target = { messageId: string } | { turnId: string };

export function SaveReplyButton({
  agentId,
  target,
  className,
}: {
  agentId: string;
  target: Target;
  className?: string;
}) {
  const [state, setState] = useState<{
    phase: 'idle' | 'saved' | 'failed';
    id?: string;
    text?: string;
  }>({
    phase: 'idle',
  });
  useEffect(() => {
    if (state.phase === 'idle') return;
    const timer = window.setTimeout(() => setState({ phase: 'idle' }), 4200);
    return () => window.clearTimeout(timer);
  }, [state]);

  const save = async () => {
    const result = await (
      'messageId' in target
        ? saveReplyMessage(agentId, target.messageId)
        : saveReplyOfTurn(agentId, target.turnId)
    ).catch(() => ({ ok: false as const, error: 'Crew could not save the reply.' }));
    const failed = failureText(result);
    if (failed) setState({ phase: 'failed', text: failed });
    else setState({ phase: 'saved', ...(result.ok && result.item ? { id: result.item.id } : {}) });
  };

  if (state.phase === 'saved') {
    return (
      <button
        type="button"
        className={className ?? 'ghost compact'}
        data-testid="save-reply-saved"
        aria-label="Saved. Open it in Deliverables"
        onClick={() => openDeliverables(state.id ? { itemId: state.id } : {})}
        {...tip('Saved in Deliverables. Open it.')}
      >
        <Icon icon={Check} />
        <span className="msg-tool-label">Saved</span>
      </button>
    );
  }
  return (
    <button
      type="button"
      className={className ?? 'ghost compact'}
      data-testid="save-reply"
      data-failed={state.phase === 'failed' ? 'true' : undefined}
      aria-label={state.phase === 'failed' ? 'Could not save' : 'Save as deliverable'}
      onClick={() => void save()}
      {...tip(
        state.phase === 'failed'
          ? (state.text ?? 'Could not save')
          : 'Keep this reply in Deliverables as a Markdown file',
      )}
    >
      <Icon icon={FileStack} />
      <span className="msg-tool-label">
        {state.phase === 'failed' ? 'Could not save' : 'Save as deliverable'}
      </span>
    </button>
  );
}
