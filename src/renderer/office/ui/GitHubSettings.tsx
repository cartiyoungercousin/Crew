import { useState } from 'react';
import { GH_INSTALL_URL, type GhStatus, type GithubProject } from '@shared/github';
import { useGithub } from '../../shared/githubStore';
import { tip } from '../../shared/theme/TooltipHost';
import { errorMessage } from './format';
import { ActionNote } from './screens/ActionNote';
import './screens/github.css';

const clock = (at: number): string =>
  new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

function StatusLine({ gh }: { gh: GhStatus }) {
  if (gh.state === 'checking') return <span>Checking…</span>;
  if (gh.state === 'missing') {
    return (
      <span data-testid="github-needs-gh">
        Needs the GitHub CLI (gh).{' '}
        <button
          type="button"
          className="gh-link"
          onClick={() => void window.crew.openGithubPage(GH_INSTALL_URL)}
          {...tip('Open the GitHub CLI download page in your browser')}
        >
          cli.github.com
        </button>
      </span>
    );
  }
  if (gh.state === 'signed-out') {
    return (
      <span>gh {gh.version} is installed but not signed in. Run gh auth login in a terminal.</span>
    );
  }
  return (
    <span>
      gh {gh.version}
      {gh.account ? `, signed in as ${gh.account}` : ', signed in'}
    </span>
  );
}

export function GitHubSettings() {
  const github = useGithub();
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ready = github.gh.state === 'ready';
  const withRemote = github.projects.filter((p) => p.repo !== null);

  const recheck = async () => {
    if (checking) return;
    setChecking(true);
    setError(null);
    try {
      await window.crew.recheckGithub();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setChecking(false);
    }
  };

  const toggle = async (project: GithubProject, on: boolean) => {
    setError(null);
    try {
      const result = await window.crew.setGithubIntake(project.roomId, on);
      if (!result.ok) setError(result.error);
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  return (
    <section className="setting-block" data-testid="github-section">
      <h3 className="setting-title">GitHub</h3>
      <p className="setting-help">Crew asks the GitHub CLI; your login stays with it.</p>

      <div className="setting-row">
        <span className="setting-label">GitHub CLI</span>
        <div className="gh-status-line" data-testid="github-status" data-state={github.gh.state}>
          <StatusLine gh={github.gh} />
          <button
            type="button"
            className="secondary compact"
            data-testid="github-check-again"
            onClick={() => void recheck()}
            disabled={checking || github.gh.state === 'checking'}
          >
            {checking ? 'Checking…' : 'Check again'}
          </button>
        </div>
      </div>
      {github.fake && (
        <p className="setting-help">
          Dev build: a built-in stand-in answers for gh (CREW_DEV_FAKE_GH).
        </p>
      )}

      <p className="setting-help">
        Issue intake asks GitHub for a project&rsquo;s open issues every 5 minutes while Crew is
        open, and shows them as cards in the task inbox. It is off until you turn it on.
      </p>
      {withRemote.length === 0 ? (
        <p className="setting-help" data-testid="github-no-projects">
          No project here has a github.com remote.
        </p>
      ) : (
        withRemote.map((project) => (
          <label
            key={project.roomId}
            className="switch-row"
            data-testid="github-intake-row"
            {...(ready ? {} : tip('Needs the GitHub CLI (gh)', { side: 'left' }))}
          >
            <span>
              <strong>{project.name}</strong>
              <span className="gh-project-sub">
                {project.repo}
                {project.intake && project.lastError
                  ? ` · ${project.lastError}`
                  : project.intake && project.lastSyncAt !== null
                    ? ` · checked ${clock(project.lastSyncAt)}, ${project.openCards} open`
                    : ''}
              </span>
            </span>
            <input
              type="checkbox"
              className="switch"
              role="switch"
              data-testid="github-intake-switch"
              aria-label={`Bring in GitHub issues for ${project.name}`}
              checked={project.intake}
              disabled={!ready && !project.intake}
              onChange={(e) => void toggle(project, e.target.checked)}
            />
          </label>
        ))
      )}
      {error && <ActionNote text={error} />}
    </section>
  );
}
