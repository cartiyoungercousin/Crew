import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Pencil } from 'lucide-react';
import { Icon } from '../../shared/theme/Icon';
import { tip } from '../../shared/theme/TooltipHost';
import { usePlayUi } from './audio/AudioUiContext';

/** What saving a field answers: ok (maybe with a soft warning), or an error to show */
export type InlineSaveResult = { ok: true; warning?: string } | { ok: false; error: string };

interface Props {
  // The saved text.
  value: string;
  label: string;
  maxLength: number;
  allowEmpty?: boolean;
  placeholder?: string;
  /** Persist the new text. Resolve ok to confirm (a soft animation and a press sound). */
  onSave: (next: string) => Promise<InlineSaveResult>;
  className?: string;
  /** A non-zero number that changes (a context-menu "Rename...") starts editing from outside */
  startSignal?: number;
  /** Called once the edit opened because of `startSignal` (the request can be forgotten) */
  onStarted?: () => void;
}

export function InlineEdit({
  value,
  label,
  maxLength,
  allowEmpty = false,
  placeholder = '',
  onSave,
  className,
  startSignal = 0,
  onStarted,
}: Props) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const [note, setNote] = useState<{ tone: 'warn' | 'error'; text: string } | null>(null);
  const [saved, setSaved] = useState(0);
  const busy = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  const playUi = usePlayUi();
  // Started from outside: adjusted while rendering (not in an effect) so the field opens in the
  // same pass.
  const [seenSignal, setSeenSignal] = useState(0);
  if (startSignal !== 0 && startSignal !== seenSignal) {
    setSeenSignal(startSignal);
    setDraft(value);
    setNote(null);
    setEditing(true);
  }
  useEffect(() => {
    if (startSignal !== 0 && startSignal === seenSignal) onStarted?.();
  }, [startSignal, seenSignal, onStarted]);

  const begin = () => {
    setDraft(value);
    setNote(null);
    setEditing(true);
  };

  useEffect(() => {
    if (editing) input.current?.select();
  }, [editing]);

  useEffect(() => {
    if (!note || note.tone === 'error') return;
    const timer = window.setTimeout(() => setNote(null), 4500);
    return () => window.clearTimeout(timer);
  }, [note]);

  const finish = async (commit: boolean) => {
    if (busy.current) return;
    const next = draft.trim();
    if (!commit || next === value || (next === '' && !allowEmpty)) {
      setEditing(false);
      return;
    }
    busy.current = true;
    try {
      const result = await onSave(next);
      if (result.ok) {
        setEditing(false);
        setSaved((n) => n + 1);
        playUi('press');
        setNote(result.warning ? { tone: 'warn', text: result.warning } : null);
      } else {
        setNote({ tone: 'error', text: result.error });
      }
    } catch (error) {
      setNote({ tone: 'error', text: error instanceof Error ? error.message : 'Could not save.' });
    } finally {
      busy.current = false;
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void finish(true);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation(); // the chat or dialog behind must not close with it
      void finish(false);
    }
  };

  return (
    <span className={`inline-edit${className ? ` ${className}` : ''}`} data-editing={editing}>
      {editing ? (
        <input
          ref={input}
          type="text"
          className="inline-edit-input"
          value={draft}
          maxLength={maxLength}
          aria-label={`Edit ${label}`}
          placeholder={placeholder}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={onKeyDown}
          onBlur={() => void finish(true)}
        />
      ) : (
        <button
          type="button"
          key={saved}
          className="inline-edit-text"
          data-saved={saved > 0 ? saved : undefined}
          data-empty={value === '' ? 'true' : undefined}
          onClick={begin}
          aria-label={`Edit ${label}: ${value || 'empty'}`}
          {...tip(`Rename (${label})`, { side: 'bottom' })}
        >
          <span className="inline-edit-value">{value || placeholder}</span>
          <Icon icon={Pencil} className="inline-edit-pencil" />
        </button>
      )}
      {note && (
        <span className="inline-note" data-tone={note.tone} role="status">
          {note.text}
        </span>
      )}
    </span>
  );
}
