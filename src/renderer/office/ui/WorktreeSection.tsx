import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { CircleAlert } from 'lucide-react';
import type { AgentState } from '@shared/agent';
import type { RemoveWorktreeRequest, WorktreeInfo } from '@shared/git';
import { comparablePath } from '@shared/paths';
import { Icon } from '../../shared/theme/Icon';
import { tip } from '../../shared/theme/TooltipHost';
import { errorMessage } from './format';
import { Modal } from './Modal';
import { PathText } from './PathText';
import { Presence } from './Presence';
import { Tip } from './Tip';
import {
  DIRTY_TEXT,
  DIRTY_TITLE,
  findWorktree,
  removeBlockedReason,
  removeCopy,
  removeOutcomeText,
} from './worktreeText';

export function WorktreeSection({ agent, open }: { agent: AgentState; open: boolean }) {
  const repo = agent.config.worktreeOf;
  if (!repo) return null;
  return <OwnBranch agent={agent} repo={repo} open={open} />;
}

function useWorktrees(repo: string, active: boolean): readonly WorktreeInfo[] | null {
  const [list, setList] = useState<readonly WorktreeInfo[] | null>(null);
  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    let gotBroadcast = false;
    const key = comparablePath(repo);
    const off = window.crew.onWorktreesChanged((change) => {
      if (cancelled || comparablePath(change.repoRoot) !== key) return;
      gotBroadcast = true;
      setList(change.worktrees);
    });
    window.crew
      .listWorktrees(repo)
      .then((worktrees) => {
        if (!cancelled && !gotBroadcast) setList(worktrees);
      })
      .catch(() => {
        if (!cancelled && !gotBroadcast) setList([]);
      });
    return () => {
      cancelled = true;
      off();
    };
  }, [repo, active]);
  return list;
}

function OwnBranch({ agent, repo, open }: { agent: AgentState; repo: string; open: boolean }) {
  const worktrees = useWorktrees(repo, open);
  const [removing, setRemoving] = useState(false);
  const entry = worktrees ? findWorktree(worktrees, agent.config.workspacePath) : null;
  const branch = entry?.branch ?? null;
  const base = agent.config.baseBranch;
  const gone = worktrees !== null && entry === null;
  const why = removeBlockedReason({
    busy: agent.busy,
    found: entry !== null,
    crewManaged: entry?.crewManaged ?? false,
    locked: entry?.locked ?? false,
  });

  return (
    <div className="setting-block" data-testid="own-branch">
      <h3 className="setting-title">Own branch</h3>
      {branch !== null && (
        <div className="setting-row">
          <span className="setting-label">Branch</span>
          <code className="worktree-branch" {...tip(branch)}>
            {branch}
          </code>
        </div>
      )}
      {base !== undefined && (
        <div className="setting-row">
          <span className="setting-label">Started from</span>
          <code className="worktree-branch" {...tip(base)}>
            {base}
          </code>
        </div>
      )}
      {gone && (
        <p className="faint small">
          This folder is no longer in the repository. Choose a new project folder above.
        </p>
      )}
      <div className="setting-actions">
        <Tip text={why ?? 'Delete this agent’s own folder. Its branch can stay.'}>
          <button
            type="button"
            className="ghost compact"
            disabled={why !== null || entry === null}
            onClick={() => setRemoving(true)}
          >
            Remove worktree…
          </button>
        </Tip>
      </div>
      {createPortal(
        <Presence show={removing && entry !== null} panel>
          {removing && entry !== null && (
            <RemoveDialog agent={agent} entry={entry} onClose={() => setRemoving(false)} />
          )}
        </Presence>,
        document.body,
      )}
    </div>
  );
}

type Stage = 'confirm' | 'dirty' | 'done';

function RemoveDialog({
  agent,
  entry,
  onClose,
}: {
  agent: AgentState;
  entry: WorktreeInfo;
  onClose: () => void;
}) {
  const name = agent.config.name;
  const [stage, setStage] = useState<Stage>('confirm');
  const [deleteBranch, setDeleteBranch] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<string | null>(null);

  const copy = removeCopy({
    agentName: name,
    path: entry.path,
    branch: entry.branch,
    deleteBranch,
  });

  // The ONLY call to window.crew.removeWorktree.
  const submitRemove = async (force: boolean) => {
    if (busy || agent.busy) return;
    setBusy(true);
    setProblem(null);
    const request: RemoveWorktreeRequest = {
      path: entry.path,
      ...(force ? { force: true } : {}),
      ...(deleteBranch && entry.branch !== null ? { deleteBranch: true } : {}),
    };
    try {
      const result = await window.crew.removeWorktree(request);
      if (result.ok) {
        setOutcome(removeOutcomeText(result));
        setStage('done');
      } else if (result.code === 'dirty' && !force) {
        setStage('dirty'); // a second, separate confirm before anything is thrown away
      } else {
        setProblem(removeOutcomeText(result));
        setStage('confirm');
      }
    } catch (e) {
      setProblem(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const footer =
    stage === 'done' ? (
      <button type="button" className="secondary" onClick={onClose}>
        Close
      </button>
    ) : stage === 'dirty' ? (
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
          disabled={busy || agent.busy}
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
        <span {...tip(agent.busy ? `${name} is working. Stop the turn first.` : '')}>
          <button
            type="button"
            className="danger"
            disabled={busy || agent.busy}
            onClick={() => void submitRemove(false)}
          >
            {busy ? 'Removing…' : 'Remove folder'}
          </button>
        </span>
      </>
    );

  return (
    <Modal
      title={stage === 'dirty' ? DIRTY_TITLE : copy.title}
      onClose={stage === 'dirty' ? () => setStage('confirm') : onClose}
      busy={busy}
      className="worktree-dialog"
      footer={footer}
    >
      {stage === 'done' ? (
        <p role="status">{outcome}</p>
      ) : stage === 'dirty' ? (
        <>
          <p>{DIRTY_TEXT}</p>
          <PathText path={entry.path} mode="full" />
        </>
      ) : (
        <>
          <p>{copy.folder}</p>
          <PathText path={entry.path} mode="full" />
          <p className="muted small">{copy.agent}</p>
          {entry.branch !== null && (
            <label
              className="switch-row"
              {...tip('Only a branch that is fully merged is deleted.')}
            >
              <span>
                <strong>Also delete the branch</strong>
              </span>
              <input
                type="checkbox"
                className="switch"
                role="switch"
                checked={deleteBranch}
                onChange={(e) => setDeleteBranch(e.target.checked)}
              />
            </label>
          )}
          <p className="muted small">{copy.branch}</p>
        </>
      )}
      {problem && (
        <div className="error-note" role="alert">
          <Icon icon={CircleAlert} size="md" />
          <span className="error-note-text">{problem}</span>
        </div>
      )}
    </Modal>
  );
}
