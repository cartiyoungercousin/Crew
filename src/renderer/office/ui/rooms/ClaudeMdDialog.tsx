import { useEffect, useState } from 'react';
import type { ClaudeMdPreview } from '@shared/claudeMd';
import { ErrorNote } from '../ErrorNote';
import { errorMessage } from '../format';
import { Modal } from '../Modal';
import { PathText } from '../PathText';

export function ClaudeMdDialog({ roomId, onClose }: { roomId: string; onClose: () => void }) {
  const [preview, setPreview] = useState<ClaudeMdPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);

  const load = () => {
    window.crew
      .previewClaudeMd(roomId)
      .then(setPreview)
      .catch((e) => setError(errorMessage(e)));
  };
  useEffect(load, [roomId]);

  const write = async () => {
    if (!preview || !preview.ok || !preview.changed || busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await window.crew.writeClaudeMd(roomId, preview.fingerprint);
      if (result.ok) {
        setDone(result.wrote ? 'CLAUDE.md written.' : 'Nothing needed writing.');
        window.setTimeout(onClose, 900);
      } else {
        setError(result.error);
        load(); // show what it looks like now
      }
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const ready = preview?.ok === true && preview.changed && done === null;

  return (
    <Modal
      title="Write to CLAUDE.md"
      subtitle="Only the Crew block changes. Your own text stays as it is."
      onClose={onClose}
      busy={busy}
      wide
      className="claude-md"
      footer={
        <>
          <button type="button" className="secondary" onClick={onClose} disabled={busy}>
            {done ? 'Close' : 'Cancel'}
          </button>
          <button type="button" onClick={() => void write()} disabled={!ready || busy}>
            {busy ? 'Writing…' : 'Write CLAUDE.md'}
          </button>
        </>
      }
    >
      {!preview && !error && <p className="muted small">Reading CLAUDE.md…</p>}
      {preview && !preview.ok && <ErrorNote error={preview.error} />}
      {preview?.ok && (
        <>
          <div className="cm-file">
            <PathText path={preview.path} mode="middle" max={72} copy />
          </div>
          <p className="cm-summary">{preview.summary}</p>
          {preview.diff.length > 0 && (
            <pre className="cm-diff" aria-label="The change">
              {preview.diff.map((line, i) => (
                <span key={i} className="cm-line" data-kind={line.kind}>
                  <span className="cm-mark" aria-hidden="true">
                    {line.kind === 'add' ? '+' : line.kind === 'del' ? '−' : ' '}
                  </span>
                  <span className="cm-text">{line.text === '' ? ' ' : line.text}</span>
                </span>
              ))}
            </pre>
          )}
          {!preview.changed && <p className="muted small">There is nothing to write.</p>}
        </>
      )}
      {done && <p className="cm-done">{done}</p>}
      {error && <ErrorNote error={error} />}
    </Modal>
  );
}
