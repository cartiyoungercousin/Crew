import { useEffect, useRef, useState } from 'react';
import { Copy, CopyCheck } from 'lucide-react';
import { middleEllipsis, shortWorkspace } from '@shared/paths';
import { copyText } from '../../shared/copyText';
import { Icon } from '../../shared/theme/Icon';
import { tip } from '../../shared/theme/TooltipHost';

interface Props {
  path: string;
  mode?: 'short' | 'middle' | 'full';
  max?: number;
  /** show a Copy button (copies the FULL text) */
  copy?: boolean;
  copyLabel?: string;
  className?: string;
}

const COPIED_MS = 1400;

export function PathText({
  path,
  mode = 'short',
  max = 44,
  copy = false,
  copyLabel = 'Copy the full path',
  className,
}: Props) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
    },
    [],
  );

  const shown =
    mode === 'short' ? shortWorkspace(path) : mode === 'middle' ? middleEllipsis(path, max) : path;

  const doCopy = () => {
    void copyText(path)
      .then((ok) => {
        if (!ok) return;
        setCopied(true);
        if (timer.current !== null) window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => setCopied(false), COPIED_MS);
      })
      .catch(() => undefined);
  };

  return (
    <span className={`path-text path-text-${mode}${className ? ` ${className}` : ''}`}>
      <code className="path-text-value" {...(mode === 'full' ? {} : tip(path))}>
        {shown}
      </code>
      {copy && (
        <button
          type="button"
          className="ghost compact icon-button path-copy"
          onClick={doCopy}
          aria-label={copied ? 'Copied' : copyLabel}
          {...tip(copied ? 'Copied' : copyLabel)}
        >
          <Icon icon={copied ? CopyCheck : Copy} />
        </button>
      )}
    </span>
  );
}
