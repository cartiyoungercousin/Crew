import { useCallback, useEffect, useState } from 'react';
import type { RemoveWorktreeResult } from '@shared/git';
import {
  formatBytes,
  type CleanupReport,
  type OrphanWorktree,
  type StorageFolderKey,
  type StorageUsage,
} from '@shared/storage';
import { tip } from '../../shared/theme/TooltipHost';
import { ErrorNote } from './ErrorNote';
import { errorMessage } from './format';
import { Modal } from './Modal';
import { PathText } from './PathText';
import {
  DIRTY_WORKTREE_TEXT,
  DIRTY_WORKTREE_TITLE,
  STORAGE_NOTE,
  cleanupSummary,
  removeWorktreeCopy,
} from './storageText';
import './settingsSections.css';
import './storageSettings.css';

export function StorageSettings() {
  const [usage, setUsage] = useState<StorageUsage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cleaning, setCleaning] = useState(false);
  const [report, setReport] = useState<CleanupReport | null>(null);
  const [removing, setRemoving] = useState<OrphanWorktree | null>(null);

  const refresh = useCallback(async () => {
    try {
      setUsage(await window.crew.getStorageUsage());
      setError(null);
    } catch (e) {
      setError(errorMessage(e));
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    window.crew
      .getStorageUsage()
      .then((next) => {
        if (!cancelled) setUsage(next);
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(errorMessage(e));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const cleanUp = async () => {
    if (cleaning) return;
    setCleaning(true);
    setError(null);
    try {
      setReport(await window.crew.cleanUpStorage());
      await refresh();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setCleaning(false);
    }
  };

  const openFolder = async (which: StorageFolderKey) => {
    try {
      const result = await window.crew.openStorageFolder(which);
      if (!result.ok) setError(result.error);
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const largest = usage ? Math.max(1, ...usage.parts.map((p) => p.bytes)) : 1;
  const kept = usage?.orphanWorkspaces.filter((w) => !w.removable) ?? [];

  return (
    <section className="setting-block" data-testid="storage-section">
      <h3 className="setting-title">Storage</h3>
      <div className="setting-row storage-total">
        <span className="setting-label">Crew uses</span>
        <strong data-testid="storage-total">
          {usage ? formatBytes(usage.totalBytes) : 'Measuring…'}
        </strong>
      </div>
      {usage && (
        <ul className="storage-parts" aria-label="What takes the room">
          {usage.parts.map((part) => (
            <li key={part.id} className="storage-part" data-testid={`storage-part-${part.id}`}>
              <span className="storage-part-label">{part.label}</span>
              <span className="storage-bar" aria-hidden="true">
                <span
                  className="storage-bar-fill"
                  style={{ width: `${Math.round((part.bytes / largest) * 100)}%` }}
                />
              </span>
              <span className="storage-part-size">{formatBytes(part.bytes)}</span>
            </li>
          ))}
        </ul>
      )}
      <div className="workspace-line storage-actions">
        <button
          type="button"
          className="secondary compact"
          data-testid="storage-clean"
          disabled={cleaning || !usage}
          onClick={() => void cleanUp()}
          {...tip(
            'Compacts the undo history, removes the undo history of folders that are gone, and removes empty leftover agent folders. Nothing you work on is touched.',
            { side: 'left' },
          )}
        >
          {cleaning ? 'Cleaning up…' : 'Clean up now'}
        </button>
        <button
          type="button"
          className="secondary compact"
          data-testid="storage-open"
          onClick={() => void openFolder('userData')}
        >
          Open folder
        </button>
      </div>
      {report && (
        <p className="muted small" role="status" data-testid="storage-report">
          {cleanupSummary(report)}
        </p>
      )}
      {usage && usage.orphanShadows.count > 0 && (
        <p className="muted small">
          {usage.orphanShadows.count} undo{' '}
          {usage.orphanShadows.count === 1 ? 'history belongs' : 'histories belong'} to folders that
          are gone ({formatBytes(usage.orphanShadows.bytes)}). Clean up now removes{' '}
          {usage.orphanShadows.count === 1 ? 'it' : 'them'}.
        </p>
      )}
      {kept.length > 0 && (
        <div className="storage-list" data-testid="storage-kept">
          <p className="muted small">
            Agent folders that nothing uses any more but hold files, so Crew leaves them alone:
          </p>
          {kept.map((w) => (
            <div key={w.path} className="storage-item">
              <PathText path={w.path} mode="middle" max={40} />
              <span className="muted small">
                {formatBytes(w.bytes)}. {w.reason}
              </span>
            </div>
          ))}
        </div>
      )}
      {usage && usage.orphanWorktrees.length > 0 && (
        <div className="storage-list" data-testid="storage-worktrees">
          <p className="muted small">
            Folders of agents that were removed. They can be removed, one at a time:
          </p>
          {usage.orphanWorktrees.map((w) => (
            <div key={w.path} className="storage-item storage-worktree">
              <div className="storage-item-text">
                <PathText path={w.path} mode="middle" max={40} />
                <span className="muted small">
                  {formatBytes(w.bytes)}
                  {w.branch ? `, branch ${w.branch}` : ''}
                  {w.locked ? ', locked by git' : ''}
                </span>
              </div>
              <button
                type="button"
                className="secondary compact"
                data-testid="storage-remove-worktree"
                disabled={w.locked}
                onClick={() => setRemoving(w)}
              >
                Remove
              </button>
            </div>
          ))}
        </div>
      )}
      <p className="muted small">{STORAGE_NOTE}</p>
      {error && <ErrorNote error={error} />}
      {removing && (
        <RemoveWorktreeDialog
          entry={removing}
          onClose={() => setRemoving(null)}
          onRemoved={() => {
            setRemoving(null);
            void refresh();
          }}
        />
      )}
    </section>
  );
}

type Stage = 'confirm' | 'dirty';

function RemoveWorktreeDialog({
  entry,
  onClose,
  onRemoved,
}: {
  entry: OrphanWorktree;
  onClose: () => void;
  onRemoved: () => void;
}) {
  const [stage, setStage] = useState<Stage>('confirm');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const copy = removeWorktreeCopy(entry);

  const submitRemove = async (force: boolean) => {
    if (busy) return;
    setBusy(true);
    setProblem(null);
    try {
      const result: RemoveWorktreeResult = await window.crew.removeWorktree({
        path: entry.path,
        ...(force ? { force: true } : {}),
      });
      if (result.ok) {
        onRemoved();
      } else if (result.code === 'dirty' && !force) {
        setStage('dirty');
      } else {
        setProblem(result.error);
        setStage('confirm');
      }
    } catch (e) {
      setProblem(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const footer =
    stage === 'dirty' ? (
      <>
        <button
          type="button"
          className="secondary"
          autoFocus
          disabled={busy}
          onClick={() => setStage('confirm')}
        >
          Keep it
        </button>
        <button
          type="button"
          className="danger"
          disabled={busy}
          onClick={() => void submitRemove(true)}
        >
          {busy ? 'Removing…' : 'Throw away and remove'}
        </button>
      </>
    ) : (
      <>
        <button type="button" className="secondary" onClick={onClose} disabled={busy}>
          Cancel
        </button>
        <button
          type="button"
          className="danger"
          disabled={busy}
          onClick={() => void submitRemove(false)}
        >
          {busy ? 'Removing…' : 'Remove folder'}
        </button>
      </>
    );

  return (
    <Modal
      title={stage === 'dirty' ? DIRTY_WORKTREE_TITLE : copy.title}
      onClose={stage === 'dirty' ? () => setStage('confirm') : onClose}
      busy={busy}
      className="worktree-dialog"
      footer={footer}
    >
      {stage === 'dirty' ? (
        <>
          <p>{DIRTY_WORKTREE_TEXT}</p>
          <PathText path={entry.path} mode="full" />
        </>
      ) : (
        <>
          <p>{copy.body}</p>
          <PathText path={entry.path} mode="full" />
          <p className="muted small">{copy.detail}</p>
        </>
      )}
      {problem && <ErrorNote error={problem} />}
    </Modal>
  );
}
