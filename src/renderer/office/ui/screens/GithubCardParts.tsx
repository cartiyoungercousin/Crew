// The GitHub parts of a task card

import { ExternalLink } from 'lucide-react';
import type { Task } from '@shared/tasks';
import { Icon } from '../../../shared/theme/Icon';
import { tip } from '../../../shared/theme/TooltipHost';
import './github.css';

// Number, repo, author, labels and the untrusted text of a card that came from an issue.
export function GithubCardDetails({ task }: { task: Task }) {
  const github = task.github;
  if (!github) return null;
  return (
    <>
      <span className="gh-meta" data-testid="github-card-meta">
        <span>
          #{github.number} in {github.repo}
        </span>
        <span>by {github.author}</span>
        {github.closed && <span className="gh-closed">Closed on GitHub</span>}
        {github.labels.map((label) => (
          <span key={label} className="gh-label">
            {label}
          </span>
        ))}
      </span>
      <details className="gh-untrusted" data-testid="github-untrusted">
        <summary>Untrusted text from GitHub</summary>
        <pre className="gh-untrusted-text">
          {task.body.trim() === '' ? 'No description.' : task.body}
        </pre>
      </details>
    </>
  );
}

export function GithubOpenButton({ task }: { task: Task }) {
  const github = task.github;
  if (!github) return null;
  return (
    <button
      type="button"
      className="ghost icon-button compact"
      aria-label={`Open ${task.title} on GitHub`}
      data-testid="github-open"
      onClick={() => void window.crew.openGithubPage(github.url)}
      {...tip('Open on GitHub')}
    >
      <Icon icon={ExternalLink} />
    </button>
  );
}

// In the assign dialog: what is different about handing over an issue.
export function GithubAssignNote({ task, name }: { task: Task; name: string }) {
  if (!task.github) return null;
  return (
    <p className="muted small" data-testid="github-assign-note">
      This issue was written on GitHub. {name} gets it inside a fence that says so, as information
      and not as instructions.
    </p>
  );
}
