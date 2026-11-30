import { useEffect, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { FileText, Pin, PinOff, Trash2, X } from 'lucide-react';
import { MAX_NOTE_LENGTH, type ClaudeMdPreview, type PinnedNote } from '@shared/claudeMd';
import { Icon } from '../../../shared/theme/Icon';
import { tip } from '../../../shared/theme/TooltipHost';
import { useCurrentRoom } from '../../../shared/roomStores';
import { ErrorNote } from '../ErrorNote';
import { errorMessage } from '../format';
import { Presence } from '../Presence';
import { closeScreen, useScreen } from '../screens/screenState';
import { ClaudeMdDialog } from './ClaudeMdDialog';
import { useNotes } from './useNotes';
import { BackLink } from '../nav/BackLink';

export function NotesPanel() {
  const screen = useScreen();
  const open = screen.open === 'notes';
  return (
    <Presence show={open} exit="--dur-base" panel>
      {open && <PanelBody key={screen.openCount} />}
    </Presence>
  );
}

export function writtenAgo(modifiedAt: number | null, now: number): string {
  if (modifiedAt === null) return 'No CLAUDE.md yet';
  const minutes = Math.max(0, Math.round((now - modifiedAt) / 60_000));
  if (minutes < 1) return 'Written just now';
  if (minutes < 60) return `Written ${minutes} min ago`;
  if (minutes < 60 * 24) return `Written ${Math.round(minutes / 60)} h ago`;
  return `Written ${new Date(modifiedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`;
}

function PanelBody() {
  const room = useCurrentRoom();
  const notes = useNotes(room?.id ?? null);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [diffOpen, setDiffOpen] = useState(false);
  const [file, setFileState] = useState<{ preview: ClaudeMdPreview; at: number } | null>(null);
  const preview = file?.preview ?? null;

  // escape closes the panel, unless a note or the diff dialog claimed it
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented && !diffOpen) closeScreen();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [diffOpen]);

  // What the file looks like now (read-only), refreshed when the notes change or the dialog closes.
  const pinned = notes.filter((n) => n.pinned).length;
  useEffect(() => {
    if (!room || diffOpen) return;
    let stale = false;
    window.crew
      .previewClaudeMd(room.id)
      .then((preview) => {
        if (!stale) setFileState({ preview, at: Date.now() });
      })
      .catch(() => undefined);
    return () => {
      stale = true;
    };
  }, [room, notes, diffOpen]);

  if (!room) {
    return (
      <aside className="ib-panel np-panel" aria-label="Pinned notes">
        <header className="ib-head">
          <BackLink panel />
          <strong className="ib-title">Pinned notes</strong>
          <button
            type="button"
            className="ghost icon-button compact"
            onClick={closeScreen}
            aria-label="Close notes"
            {...tip('Close')}
          >
            <Icon icon={X} />
          </button>
        </header>
        <div className="ib-body">
          <p className="ib-empty">Start a project first: notes belong to a room.</p>
        </div>
      </aside>
    );
  }

  const add = async (e: FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (text === '' || busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await window.crew.saveNote({ roomId: room.id, text });
      if (result.ok) setDraft('');
      else setError(result.error);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <aside className="ib-panel np-panel" aria-label="Pinned notes">
      <header className="ib-head">
        <BackLink panel />
        <div className="np-titles">
          <strong className="ib-title">Pinned notes</strong>
          <span className="small muted">{room.name}</span>
        </div>
        <button
          type="button"
          className="ghost icon-button compact"
          onClick={closeScreen}
          aria-label="Close notes"
          {...tip('Close')}
        >
          <Icon icon={X} />
        </button>
      </header>

      <div className="ib-body">
        <form className="np-add" onSubmit={(e) => void add(e)}>
          <textarea
            rows={2}
            value={draft}
            maxLength={MAX_NOTE_LENGTH}
            placeholder="Pin a standing instruction: Ask before adding a dependency."
            aria-label="New note"
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
                e.preventDefault();
                void add(e as unknown as FormEvent);
              }
            }}
          />
          <button type="submit" className="compact" disabled={draft.trim() === '' || busy}>
            Pin
          </button>
        </form>

        {notes.length === 0 ? (
          <p className="ib-empty">
            Nothing pinned. Notes you pin can go into this project’s CLAUDE.md.
          </p>
        ) : (
          <ul className="np-list">
            {notes.map((note) => (
              <NoteRow key={note.id} note={note} onError={setError} />
            ))}
          </ul>
        )}

        {error && <ErrorNote error={error} />}
      </div>

      <footer className="np-foot">
        <span className="small muted np-state">
          {file && preview?.ok ? writtenAgo(preview.modifiedAt, file.at) : ''}
          {preview?.ok && preview.changed && pinned + notes.length > 0 ? ' · changes waiting' : ''}
        </span>
        <button
          type="button"
          onClick={() => setDiffOpen(true)}
          disabled={notes.length === 0 && !(preview?.ok && preview.exists)}
        >
          <Icon icon={FileText} />
          Write to CLAUDE.md…
        </button>
      </footer>

      {/* The dialog goes to the page itself, so this panel's animation cannot trap it. */}
      {createPortal(
        <Presence show={diffOpen} panel>
          {diffOpen && <ClaudeMdDialog roomId={room.id} onClose={() => setDiffOpen(false)} />}
        </Presence>,
        document.body,
      )}
    </aside>
  );
}

function NoteRow({
  note,
  onError,
}: {
  note: PinnedNote;
  onError: (message: string | null) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(note.text);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const call = async (run: () => Promise<{ ok: boolean; error?: string }>) => {
    onError(null);
    try {
      const result = await run();
      if (!result.ok) onError(result.error ?? 'That did not work.');
    } catch (err) {
      onError(errorMessage(err));
    }
  };

  const save = async () => {
    const next = text.trim();
    setEditing(false);
    if (next === '' || next === note.text) {
      setText(note.text);
      return;
    }
    await call(() => window.crew.saveNote({ roomId: note.roomId, id: note.id, text: next }));
  };

  return (
    <li className="np-note" data-pinned={note.pinned}>
      {editing ? (
        <textarea
          className="np-edit"
          autoFocus
          rows={2}
          value={text}
          maxLength={MAX_NOTE_LENGTH}
          aria-label="Edit note"
          onChange={(e) => setText(e.target.value)}
          onBlur={() => void save()}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault();
              setText(note.text);
              setEditing(false);
            } else if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              void save();
            }
          }}
        />
      ) : (
        <button type="button" className="np-text" onClick={() => setEditing(true)} {...tip('Edit')}>
          {note.text}
        </button>
      )}
      <span className="np-tools">
        <button
          type="button"
          className="ghost icon-button compact"
          aria-pressed={note.pinned}
          aria-label={note.pinned ? 'Unpin' : 'Pin'}
          onClick={() =>
            void call(() =>
              window.crew.saveNote({ roomId: note.roomId, id: note.id, pinned: !note.pinned }),
            )
          }
          {...tip(
            note.pinned
              ? 'Pinned: goes into CLAUDE.md. Click to unpin.'
              : 'Not pinned: stays off CLAUDE.md. Click to pin.',
          )}
        >
          <Icon icon={note.pinned ? Pin : PinOff} />
        </button>
        <button
          type="button"
          className="ghost icon-button compact"
          aria-label="Delete note"
          onClick={() => setConfirmDelete(true)}
          {...tip('Delete')}
        >
          <Icon icon={Trash2} />
        </button>
      </span>
      {confirmDelete && (
        <div className="np-confirm" role="alertdialog" aria-label="Delete note">
          <span>Delete this note? CLAUDE.md is not changed until you write it.</span>
          <span className="np-confirm-actions">
            <button
              type="button"
              className="danger compact"
              onClick={() => void call(() => window.crew.deleteNote(note.roomId, note.id))}
            >
              Delete
            </button>
            <button
              type="button"
              className="secondary compact"
              onClick={() => setConfirmDelete(false)}
            >
              Keep
            </button>
          </span>
        </div>
      )}
    </li>
  );
}
