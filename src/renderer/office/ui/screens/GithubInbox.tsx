// The "Issues" slot in the task inbox: cards that came from GitHub issues, and a Refresh

import { useState } from 'react';
import type { Task } from '@shared/tasks';
import { tip } from '../../../shared/theme/TooltipHost';
import { useGithub } from '../../../shared/githubStore';
import { errorMessage } from '../format';
import { ActionNote } from './ActionNote';
import { TaskCard } from './TaskCard';
import './github.css';

const timeText = (at: number | null): string | null =>
  at === null ? null : new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

// The Issues group: open issue cards from the projects whose user turned intake on, and a Refresh.
export function GithubSlot({ cards }: { cards: readonly Task[] }) {
  const github = useGithub();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const enabled = github.projects.filter((p) => p.intake);
  const lastSync = Math.max(0, ...enabled.map((p) => p.lastSyncAt ?? 0)) || null;
  const failing = enabled.find((p) => p.lastError !== null);
  const canOffer = github.gh.state === 'ready' && github.projects.some((p) => p.repo !== null);

  if (enabled.length === 0 && cards.length === 0) {
    // A quiet pointer, only when it can work: gh is there and a project has a GitHub remote.
    return canOffer ? (
      <p className="ib-hint" data-testid="github-slot-offer">
        Bring in GitHub issues: turn it on for a project in Settings, GitHub.
      </p>
    ) : null;
  }

  const refresh = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await window.crew.refreshGithubIssues();
      if (!result.ok) setError(result.error);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="ib-group" aria-label="Issues from GitHub" data-testid="github-slot">
      <div className="gh-slot-head">
        <h3 className="ib-group-head">
          <span>Issues</span>
          <span className="ib-count">{cards.length}</span>
        </h3>
        {timeText(lastSync) && <span className="gh-slot-note">Checked {timeText(lastSync)}</span>}
        {enabled.length > 0 && (
          <button
            type="button"
            className="ghost compact"
            data-testid="github-refresh"
            onClick={() => void refresh()}
            disabled={busy || github.syncing}
            {...tip('Ask GitHub for the open issues now')}
          >
            {busy || github.syncing ? 'Refreshing…' : 'Refresh'}
          </button>
        )}
      </div>
      {failing?.lastError && <p className="ib-hint">{failing.lastError}</p>}
      {error && <ActionNote text={error} />}
      {cards.length === 0 ? (
        <p className="ib-hint">No open issues.</p>
      ) : (
        <ul className="ib-list">
          {cards.map((task) => (
            <TaskCard key={task.id} task={task} agent={null} />
          ))}
        </ul>
      )}
    </section>
  );
}
