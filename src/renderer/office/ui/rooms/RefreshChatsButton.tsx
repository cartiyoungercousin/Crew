import { RefreshCw } from 'lucide-react';
import { Icon } from '../../../shared/theme/Icon';
import { tip } from '../../../shared/theme/TooltipHost';
import { refreshChats, refreshText, useRefreshState } from './refreshChats';

interface Props {
  /** "icon": a quiet icon in the room strip. "text": a small labelled button (the Rooms panel) */
  variant?: 'icon' | 'text';
}

export function RefreshChatsButton({ variant = 'icon' }: Props) {
  const state = useRefreshState();
  const text = refreshText(state);
  return (
    <button
      type="button"
      className={variant === 'icon' ? 'rt-tab rt-refresh' : 'secondary compact rt-refresh-text'}
      data-state={state}
      data-testid="refresh-chats"
      aria-label={refreshText('idle')}
      disabled={state === 'looking'}
      onClick={() => void refreshChats()}
      {...tip(`${refreshText('idle')}: checks this computer for chats that just started`, {
        side: 'bottom',
      })}
    >
      <Icon icon={RefreshCw} />
      {variant === 'text' ? (
        <span>{state === 'idle' ? refreshText('idle') : text}</span>
      ) : (
        state !== 'idle' && (
          <span className="rt-refresh-note" role="status">
            {text}
          </span>
        )
      )}
    </button>
  );
}
