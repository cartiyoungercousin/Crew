import { useEffect, useRef, type KeyboardEvent } from 'react';
import { CornerDownLeft, Plus } from 'lucide-react';
import { ONE_BOX_MAX, cleanSentence } from '@shared/oneBox';
import { Icon } from '../../../shared/theme/Icon';

interface Props {
  value: string;
  onChange: (value: string) => void;
  onSubmit: (sentence: string) => void;
  variant?: 'hero' | 'compact';
  autoFocus?: boolean;
  onKeyDown?: (e: KeyboardEvent<HTMLInputElement>) => void;
  id?: string;
}

export function OneBoxInput({
  value,
  onChange,
  onSubmit,
  variant = 'compact',
  autoFocus = false,
  onKeyDown,
  id,
}: Props) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (autoFocus) ref.current?.focus();
  }, [autoFocus]);

  const ready = cleanSentence(value) !== null;

  const keyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    // the user of the box first (the start panel walks its list with the arrows and opens a room
    // with Enter)
    onKeyDown?.(e);
    if (e.defaultPrevented) return;
    if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
      // the lobby's own Enter (go to the highlighted room) must not also fire
      e.stopPropagation();
      const sentence = cleanSentence(value);
      if (sentence !== null) {
        e.preventDefault();
        onSubmit(sentence);
      }
    }
  };

  return (
    <label className="ob-box" data-variant={variant} data-ready={ready}>
      <span className="ob-box-icon" aria-hidden="true">
        <Icon icon={Plus} size={variant === 'hero' ? 'md' : 'sm'} />
      </span>
      <input
        ref={ref}
        id={id}
        className="ob-box-input"
        type="text"
        value={value}
        maxLength={ONE_BOX_MAX}
        placeholder="What do you want to build?"
        aria-label="What do you want to build?"
        autoComplete="off"
        spellCheck
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={keyDown}
      />
      <kbd className="ob-box-key" aria-hidden="true">
        <Icon icon={CornerDownLeft} size={12} />
      </kbd>
    </label>
  );
}
