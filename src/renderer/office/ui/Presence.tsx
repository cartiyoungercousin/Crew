import { useEffect, useState, type ReactNode } from 'react';
import { cssDuration } from '../../shared/theme/theme';
import { usePanelSounds } from './audio/useUiSounds';

interface Props {
  show: boolean;
  // The content. Pass a falsy value once `show` is false: the last real content stays for the exit.
  children?: ReactNode;
  exit?: '--dur-fast' | '--dur-base' | '--dur-slow';
  /** A panel or dialog: play the open and close sounds as `show` changes */
  panel?: boolean;
}

export function Presence({ show, children, exit = '--dur-base', panel = false }: Props) {
  usePanelSounds(show, panel);
  // The last real content, kept so the exit animation has something to play on
  const [kept, setKept] = useState<ReactNode>(show ? children : null);
  const [mounted, setMounted] = useState(show);
  if (show && children && children !== kept) setKept(children);
  if (show && !mounted) setMounted(true);

  useEffect(() => {
    if (show) return;
    const timer = window.setTimeout(() => setMounted(false), cssDuration(exit) + 20);
    return () => window.clearTimeout(timer);
  }, [show, exit]);

  if (!show && !mounted) return null;
  return (
    <div className="presence" data-closing={show ? undefined : 'true'}>
      {show ? children : kept}
    </div>
  );
}
