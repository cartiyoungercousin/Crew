import type { Scheduler } from '../agents/Scheduler';
import {
  type GhStatus,
  type GithubFact,
  type GithubIssueInfo,
  type GithubProject,
  type GithubResult,
  type GithubState,
  type RepoSlug,
  stderrTail,
} from '@shared/github';
import { logError } from '../log';
import type { IntakeOps } from '../tasks/tasks';
import { checkGh, looksSignedOut } from './ghStatus';
import { lastLine, type CommandRunner } from './ghRunner';
import { issueListArgs, metaFromIssue, parseIssueList, planSync } from './issueCards';
import type { KnownCard } from './issueCards';
import { POLL_INTERVAL_MS, PollSchedule } from './pollSchedule';
import { detectGithubRemote } from './remote';
import type { GithubStore } from './store';

export interface RoomRef {
  id: string;
  name: string;
  folder: string;
}

export interface IntakeTasks {
  applyIntake(work: (ops: IntakeOps) => void): void;
  refresh(): void;
}

export interface GithubIntakeOptions {
  runner: CommandRunner;
  store: GithubStore;
  rooms: () => readonly RoomRef[];
  tasks: IntakeTasks;
  scheduler: Scheduler;
  now: () => number;
  cwd: string;
  onChanged: (state: GithubState) => void;
  fake?: boolean;
  intervalMs?: number;
  initialDelayMs?: number;
}

interface SyncNote {
  at: number | null;
  error: string | null;
}

const NEEDS_GH = 'Needs the GitHub CLI (gh).';
const MAX_PROJECTS = 50;

export class GithubIntake {
  private gh: GhStatus = { state: 'checking' };
  private readonly remotes = new Map<string, { folder: string; repo: RepoSlug | null }>();
  private readonly notes = new Map<RepoSlug, SyncNote>();
  private readonly inflight = new Set<RepoSlug>();
  private readonly schedule: PollSchedule;
  private readonly listeners = new Set<(fact: GithubFact) => void>();
  private readonly interval: number;
  private timer: unknown = null;
  private checking: Promise<void> | null = null;
  private paused = false;
  private missedWhilePaused = false;
  private disposed = false;

  constructor(private readonly options: GithubIntakeOptions) {
    this.interval = options.intervalMs ?? POLL_INTERVAL_MS;
    this.schedule = new PollSchedule(this.interval);
  }

  // Check gh once and arm the 5-minute timer. Polls nothing until a project has intake on.
  start(): void {
    void this.check();
    this.arm(this.options.initialDelayMs ?? 15_000);
  }

  dispose(): void {
    this.disposed = true;
    if (this.timer !== null) this.options.scheduler.clearTimeout(this.timer);
    this.timer = null;
    this.listeners.clear();
  }

  setPaused(paused: boolean): void {
    if (this.paused === paused) return;
    this.paused = paused;
    if (!paused && this.missedWhilePaused) {
      this.missedWhilePaused = false;
      void this.tick();
    }
  }

  onFact(listener: (fact: GithubFact) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  getState(): GithubState {
    const rooms = this.options.rooms().slice(0, MAX_PROJECTS);
    // A project we have not looked at yet: find its remote (local git only), then tell the windows
    if (rooms.some((r) => this.remotes.get(r.id)?.folder !== r.folder)) void this.refreshRemotes();
    return {
      gh: this.gh,
      fake: this.options.fake === true,
      syncing: this.inflight.size > 0,
      projects: rooms.map((room): GithubProject => {
        const repo = this.remotes.get(room.id)?.repo ?? null;
        const note = repo ? this.notes.get(repo) : undefined;
        return {
          roomId: room.id,
          name: room.name,
          folder: room.folder,
          repo,
          intake: repo !== null && this.options.store.intakeOn(room.id),
          lastSyncAt: note?.at ?? null,
          lastError: note?.error ?? null,
          openCards: repo
            ? this.options.store.cardsOf(repo).filter((c) => !c.meta.closed).length
            : 0,
        };
      }),
    };
  }

  private emit(): void {
    if (!this.disposed) this.options.onChanged(this.getState());
  }

  /** `gh --version`, `gh auth status`, and each project's origin. Local except gh's own check. */
  check(): Promise<void> {
    this.checking ??= (async () => {
      this.gh = { state: 'checking' };
      this.remotes.clear();
      this.emit();
      try {
        this.gh = await checkGh(this.options.runner, this.options.cwd);
      } catch (error) {
        logError('gh check failed:', error);
        this.gh = { state: 'missing' };
      }
      await this.refreshRemotes();
      this.emit();
    })().finally(() => {
      this.checking = null;
    });
    return this.checking;
  }

  /** The user pressed "Check again": check, and if gh is ready bring the cards up to date */
  async recheck(): Promise<void> {
    await this.check();
    if (this.gh.state === 'ready' && this.targets().length > 0) await this.refresh();
  }

  private refreshing: Promise<void> | null = null;

  private refreshRemotes(): Promise<void> {
    this.refreshing ??= (async () => {
      for (const room of this.options.rooms().slice(0, MAX_PROJECTS)) {
        if (this.disposed) return;
        if (this.remotes.get(room.id)?.folder === room.folder) continue;
        let repo: RepoSlug | null = null;
        try {
          const found = await detectGithubRemote(this.options.runner, room.folder);
          repo = found.ok ? found.repo : null;
        } catch (error) {
          logError('could not read the project remote:', error);
        }
        this.remotes.set(room.id, { folder: room.folder, repo });
      }
      this.emit();
    })().finally(() => {
      this.refreshing = null;
    });
    return this.refreshing;
  }

  // Intake on or off for one project. Needs a github.com remote and a ready gh. Off by default.
  async setIntake(roomId: string, on: boolean): Promise<GithubResult> {
    const room = this.options.rooms().find((r) => r.id === roomId);
    if (!room) return { ok: false, error: 'That project is gone.' };
    if (!on) {
      this.options.store.setIntake(roomId, false);
      this.emit();
      return { ok: true };
    }
    if (this.gh.state !== 'ready') return { ok: false, error: NEEDS_GH };
    await this.refreshRemotes();
    const repo = this.remotes.get(roomId)?.repo ?? null;
    if (!repo) return { ok: false, error: 'This project has no github.com remote.' };
    this.options.store.setIntake(roomId, true);
    this.emit();
    void this.syncRepo(repo, room.folder);
    return { ok: true };
  }

  async refresh(): Promise<GithubResult> {
    if (this.gh.state !== 'ready') return { ok: false, error: NEEDS_GH };
    const targets = this.targets();
    if (targets.length === 0)
      return { ok: false, error: 'Turn on issue intake for a project first.' };
    await Promise.all(targets.map((t) => this.syncRepo(t.repo, t.folder)));
    return { ok: true };
  }

  private targets(): { repo: RepoSlug; folder: string }[] {
    const out = new Map<RepoSlug, string>();
    for (const room of this.options.rooms().slice(0, MAX_PROJECTS)) {
      const repo = this.remotes.get(room.id)?.repo ?? null;
      if (repo && this.options.store.intakeOn(room.id) && !out.has(repo)) {
        out.set(repo, room.folder);
      }
    }
    return [...out].map(([repo, folder]) => ({ repo, folder }));
  }

  private arm(delay: number): void {
    if (this.disposed) return;
    this.timer = this.options.scheduler.setTimeout(() => {
      this.timer = null;
      void this.tick().finally(() => this.arm(this.interval));
    }, delay);
  }

  // The timer fired.
  private async tick(): Promise<void> {
    if (this.disposed) return;
    if (this.paused) {
      this.missedWhilePaused = true;
      return;
    }
    if (this.gh.state !== 'ready') return;
    const now = this.options.now();
    await Promise.all(
      this.targets()
        .filter((t) => this.schedule.due(t.repo, now))
        .map((t) => this.syncRepo(t.repo, t.folder)),
    );
  }

  async syncRepo(repo: RepoSlug, folder: string): Promise<void> {
    if (this.inflight.has(repo) || this.disposed) return;
    this.inflight.add(repo);
    this.emit();
    try {
      const result = await this.options.runner.run('gh', issueListArgs(repo), {
        cwd: folder,
        timeoutMs: 60_000,
        maxBytes: 8 * 1024 * 1024,
      });
      if (this.disposed) return;
      if (result.code !== 0) {
        this.failed(repo, this.explain(result.missing, result.timedOut, result.stderr));
        return;
      }
      const issues = parseIssueList(result.stdout);
      if (issues === null) {
        this.failed(repo, 'GitHub sent an answer Crew could not read.');
        return;
      }
      this.apply(repo, issues);
      this.schedule.succeeded(repo, this.options.now());
      this.notes.set(repo, { at: this.options.now(), error: null });
    } catch (error) {
      logError('GitHub issue sync failed:', error);
      this.failed(repo, 'Could not check GitHub just now.');
    } finally {
      this.inflight.delete(repo);
      this.emit();
    }
  }

  private explain(missing: boolean, timedOut: boolean, stderr: string): string {
    if (missing) {
      this.gh = { state: 'missing' };
      return NEEDS_GH;
    }
    if (looksSignedOut(stderr)) {
      const version =
        this.gh.state === 'ready' || this.gh.state === 'signed-out' ? this.gh.version : '';
      this.gh = { state: 'signed-out', version };
      return 'gh is not signed in. Run gh auth login in a terminal, then check again.';
    }
    if (timedOut) return 'GitHub did not answer in time.';
    return lastLine(stderrTail(stderr, 3)) || 'gh could not list the issues.';
  }

  private failed(repo: RepoSlug, error: string): void {
    this.schedule.failed(repo, this.options.now());
    this.notes.set(repo, { at: this.notes.get(repo)?.at ?? null, error });
  }

  private apply(repo: RepoSlug, issues: readonly GithubIssueInfo[]): void {
    const { store } = this.options;
    const facts: GithubFact[] = [];
    let metaOnly = false;
    this.options.tasks.applyIntake((ops) => {
      const known = new Map<number, KnownCard>();
      for (const { taskId, meta } of store.cardsOf(repo)) {
        const task = ops.get(taskId);
        known.set(meta.number, {
          taskId,
          meta,
          task: task ? { status: task.status, title: task.title, body: task.body } : null,
        });
      }
      const plan = planSync({
        repo,
        issues,
        known,
        dismissed: store.dismissedNumbers(repo),
        capacity: ops.room(),
      });
      store.batch(() => {
        for (const { issue } of plan.creates) {
          const task = ops.add(issue.title, issue.body);
          if (task) store.putCard(task.id, metaFromIssue(repo, issue));
        }
        for (const update of plan.updates) {
          if (update.text) ops.edit(update.taskId, update.text.title, update.text.body);
          else metaOnly = true;
          store.putCard(update.taskId, update.meta);
        }
        for (const close of plan.closes) {
          store.putCard(close.taskId, close.meta);
          metaOnly = true;
        }
      });
      facts.push(...plan.facts);
    });
    // A card's labels or "closed" mark changed without its row changing: tell the windows.
    if (metaOnly) this.options.tasks.refresh();
    for (const fact of facts) {
      for (const listener of this.listeners) {
        try {
          listener(fact);
        } catch (error) {
          logError('a GitHub fact listener failed:', error);
        }
      }
    }
  }
}
