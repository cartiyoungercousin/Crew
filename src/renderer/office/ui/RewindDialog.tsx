import { useMemo, useRef, useState } from 'react';
import { TriangleAlert } from 'lucide-react';
import type { RewindPreview } from '@shared/git';
import { Icon } from '../../shared/theme/Icon';
import { tip } from '../../shared/theme/TooltipHost';
import { useAgent } from '../../shared/useAgents';
import { ErrorNote } from './ErrorNote';
import { errorMessage } from './format';
import { agoText } from './guardText';
import { Modal } from './Modal';
import { useNow } from './screens/useNow';
import {
  REWIND_HELP,
  SAFETY_LINE,
  fileCountText,
  previewGroups,
  previewIsEmpty,
  previewSummary,
  restorePoints,
  resultSummary,
  type RestorePoint,
} from './rewindText';
import { useSnapshots } from './useSnapshots';

interface Props {
  agentId: string;
  onClose: () => void;
}

export function RewindDialog({ agentId, onClose }: Props) {
  const agent = useAgent(agentId);
  const now = useNow();
  const snapshots = useSnapshots(agentId, true);
  const points = useMemo(
    () => restorePoints(snapshots, agent?.messages ?? []),
    [snapshots, agent?.messages],
  );
  const [picked, setPicked] = useState<RestorePoint | null>(null);
  const [preview, setPreview] = useState<RewindPreview | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<RewindPreview | null>(null);
  const requestRef = useRef(0);

  const name = agent?.config.name ?? 'this agent';
  const working = agent?.busy ?? false;

  const choose = async (point: RestorePoint) => {
    const mine = ++requestRef.current;
    setPicked(point);
    setPreview(null);
    setError(null);
    setLoading(true);
    try {
      const result = await window.crew.previewRewind(agentId, point.turnId);
      if (mine !== requestRef.current) return;
      if (result.ok)
        setPreview({ changed: result.changed, added: result.added, removed: result.removed });
      else setError(result.error);
    } catch (e) {
      if (mine === requestRef.current) setError(errorMessage(e));
    } finally {
      if (mine === requestRef.current) setLoading(false);
    }
  };

  const back = () => {
    requestRef.current++;
    setPicked(null);
    setPreview(null);
    setError(null);
    setLoading(false);
  };

  // The ONLY call to window.crew.rewind
  const confirmRewind = async () => {
    if (!picked || !preview || busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await window.crew.rewind(agentId, picked.turnId);
      if (result.ok)
        setDone({ changed: result.changed, added: result.added, removed: result.removed });
      else setError(result.error);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const empty = preview !== null && previewIsEmpty(preview);
  const blocked = working
    ? `${name} is working. Stop the turn first.`
    : empty
      ? 'Nothing would change.'
      : '';

  const footer = done ? (
    <button type="button" className="secondary" onClick={onClose}>
      Close
    </button>
  ) : (
    <>
      <button type="button" className="secondary" onClick={onClose} disabled={busy}>
        {picked ? 'Cancel' : 'Close'}
      </button>
      {picked && (
        <span {...tip(blocked)}>
          <button
            type="button"
            className="danger"
            disabled={busy || loading || preview === null || blocked !== ''}
            onClick={() => void confirmRewind()}
          >
            {busy ? 'Rewinding…' : 'Rewind'}
          </button>
        </span>
      )}
    </>
  );

  return (
    <Modal
      title={`Rewind ${name}`}
      subtitle={<span {...tip(REWIND_HELP)}>Go back to just before a message.</span>}
      onClose={onClose}
      busy={busy}
      wide
      className="rewind-dialog"
      footer={footer}
    >
      {done ? (
        <div className="rewind-done" role="status">
          <p>{resultSummary(done)}</p>
          <p className="muted small">
            A safety copy of how things were was saved. To undo this, open Rewind again and pick it.
          </p>
        </div>
      ) : picked === null ? (
        <PointList points={points} now={now} onPick={(p) => void choose(p)} />
      ) : (
        <div className="rewind-preview">
          <div className="rewind-picked">
            <span className="rewind-picked-title" {...tip(picked.title)}>
              {picked.title}
            </span>
            <span className="faint small">{agoText(picked.createdAt, now)}</span>
            <button type="button" className="ghost compact" disabled={busy} onClick={back}>
              Choose another
            </button>
          </div>
          {loading && <p className="muted small">Comparing your folder…</p>}
          {preview && (
            <>
              <p className="rewind-summary" aria-live="polite">
                {previewSummary(preview)}
              </p>
              {previewGroups(preview).map((group) => (
                <section key={group.kind} className="rewind-group">
                  <h3 className="rewind-group-title">
                    {group.heading} <span className="faint">({group.count})</span>
                  </h3>
                  <ul className="rewind-files">
                    {group.names.map((file) => (
                      <li key={file}>
                        <code {...tip(file)}>{file}</code>
                      </li>
                    ))}
                    {group.more > 0 && (
                      <li className="faint small">and {fileCountText(group.more)} more</li>
                    )}
                  </ul>
                </section>
              ))}
              {!empty && <p className="muted small">{SAFETY_LINE}</p>}
            </>
          )}
        </div>
      )}
      {error && <ErrorNote error={error} {...(agent ? { agent: agent.config.name } : {})} />}
    </Modal>
  );
}

function PointList({
  points,
  now,
  onPick,
}: {
  points: readonly RestorePoint[];
  now: number;
  onPick: (point: RestorePoint) => void;
}) {
  if (points.length === 0) {
    return <p className="muted small">No restore points yet. One is saved before each message.</p>;
  }
  return (
    <ul className="rewind-points">
      {points.map((point) => (
        <li key={point.turnId}>
          <button type="button" className="rewind-point" onClick={() => onPick(point)}>
            <span className="rewind-point-title">{point.title}</span>
            <span className="rewind-point-meta faint small">
              {agoText(point.createdAt, now)} · {fileCountText(point.fileCount)}
            </span>
            {point.warning && (
              <span className="rewind-point-warning small" {...tip(point.warning)}>
                <Icon icon={TriangleAlert} />
                Partial copy
              </span>
            )}
          </button>
        </li>
      ))}
    </ul>
  );
}
