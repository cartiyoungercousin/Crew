import {
  useEffect,
  useSyncExternalStore,
  type CSSProperties,
  type PointerEventHandler,
} from 'react';
import { useAgents } from '../../shared/useAgents';

// The portrait drawer renders a character with WebGL, so it belongs to the 3D office alone.
type Portraits = typeof import('../character/characterPortrait');
let portraits: Portraits | null = null;
const waiting = new Set<() => void>();
const wake = (): void => {
  for (const listener of waiting) listener();
};
if (typeof document !== 'undefined' && document.documentElement.dataset['mode'] !== 'pro') {
  void import('../character/characterPortrait').then((loaded) => {
    portraits = loaded;
    loaded.subscribePortraits(wake);
    wake();
  });
}
const subscribePortraits = (listener: () => void): (() => void) => {
  waiting.add(listener);
  return () => void waiting.delete(listener);
};
const portraitUrl = (characterId: string | null | undefined): string | null =>
  portraits?.portraitUrl(characterId) ?? null;

export function redrawPortrait(characterId: string): void {
  portraits?.forgetPortrait(characterId);
  void portraits?.requestPortrait(characterId);
}

export function useCharacterPortrait(characterId: string | null): string | null {
  const url = useSyncExternalStore(subscribePortraits, () => portraitUrl(characterId));
  const ready = useSyncExternalStore(subscribePortraits, () => portraits !== null);
  useEffect(() => {
    if (!characterId || !portraits) return;
    const p = portraits;
    if (p.portraitUrl(characterId)) {
      // a kept picture: drawn again only if the character's definition changed since (never on a
      // timer)
      p.verifyPortrait(characterId);
      return;
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    let rounds = 0;
    const ask = (): void => {
      void p.requestPortrait(characterId).then((drawn) => {
        // a few more tries after the cool-down, then it is a character that cannot be drawn
        if (!drawn && p.portraitFailed(characterId) && ++rounds <= 3)
          timer = setTimeout(ask, p.FAILURE_COOLDOWN_MS + 250);
      });
    };
    ask();
    return () => clearTimeout(timer);
  }, [characterId, ready]);
  return url;
}

export function AgentFace({
  characterId,
  name,
}: {
  characterId: string | null | undefined;
  name: string;
}) {
  const url = useCharacterPortrait(characterId ?? null);
  return url ? (
    <img className="agent-face" src={url} alt="" draggable={false} />
  ) : (
    <>{name.trim().charAt(0).toUpperCase() || '?'}</>
  );
}

interface Props {
  agentId: string;
  /** CSS pixels */
  size?: number;
  // Shows the name next to the face (the tray).
  label?: boolean;
  className?: string;
  /** Makes it a draggable sticker (the board starts a drag on press) */
  onPointerDown?: PointerEventHandler<HTMLElement>;
  title?: string;
}

export function AgentSticker({
  agentId,
  size = 36,
  label = false,
  className,
  onPointerDown,
  title,
}: Props) {
  const agents = useAgents();
  const agent = agents.find((a) => a.config.id === agentId);
  const characterId = agent?.config.characterId ?? null;
  const url = useCharacterPortrait(characterId);

  const accent = agent?.config.color ?? 'var(--c-text-3)';
  const name = agent?.config.name ?? 'Removed agent';
  const style = { '--sticker': `${size}px`, '--rim': accent } as CSSProperties;
  const face = (
    <span className="wfb-sticker-face" aria-hidden="true">
      {url ? (
        <img src={url} alt="" draggable={false} />
      ) : (
        <span className="wfb-sticker-initial">{name.trim().charAt(0).toUpperCase() || '?'}</span>
      )}
    </span>
  );
  return (
    <span
      className={`wfb-sticker${label ? ' wfb-sticker-labelled' : ''}${className ? ` ${className}` : ''}`}
      style={style}
      data-agent-id={agentId}
      data-missing={agent ? undefined : 'true'}
      title={title}
      onPointerDown={onPointerDown}
    >
      {face}
      {label && <span className="wfb-sticker-name">{name}</span>}
    </span>
  );
}
