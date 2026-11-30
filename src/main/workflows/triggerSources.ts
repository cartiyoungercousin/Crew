import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AgentEvent } from '@shared/events';
import type { ReviewItem } from '@shared/review';
import type { Task } from '@shared/tasks';
import { SCHEDULE_GRACE_MS, type TriggerSignal } from '@shared/workflowArming';
import {
  FOLDER_DEBOUNCE_MS,
  cronOccurrences,
  describeCron,
  type Trigger,
} from '@shared/workflowTriggers';
import { logError } from '../log';
import type { Scheduler } from '../agents/Scheduler';
import { realWatch, type FolderWatcher, type WatchFn } from '../handoffs/handoffFs';
import type { Db } from '../storage';
import { listGrants } from '../storage/arming';
import { listWorkflows } from '../storage/workflows';

// how often the schedule looks for due slots.
export const SCHEDULE_TICK_MS = 30_000;
const BRANCH_DEBOUNCE_MS = 1500;
const IGNORED = /(^|[\\/])(\.git|node_modules|\.crew)([\\/]|$)/;

export interface SourceDispatcher {
  fire(signal: TriggerSignal): unknown;
  logMissed(workflowId: string, summary: string): void;
}

export interface TriggerSourcesOptions {
  db: Db;
  dispatcher: SourceDispatcher;
  scheduler: Scheduler;
  now?: () => number;
  watch?: WatchFn;
  // reads a small text file (a git ref); null if it is missing.
  readFile?: (path: string) => string | null;
  workspaceOfAgent?: (agentId: string) => string | undefined;
  nextTask?: () => { title: string; body: string } | undefined;
}

const realReadFile = (path: string): string | null => {
  try {
    return readFileSync(path, 'utf8').trim();
  } catch {
    return null;
  }
};

export class TriggerSources {
  private readonly now: () => number;
  private readonly watch: WatchFn;
  private readonly readFile: (path: string) => string | null;
  private tickTimer: unknown = null;
  private lastTick: number;
  private disposed = false;
  private started = false;

  private readonly folderWatchers = new Map<
    string,
    { path: string; watcher: FolderWatcher | null; pending: Set<string>; timer: unknown }
  >();
  private readonly branchWatchers = new Map<
    string,
    { watcher: FolderWatcher | null; shas: Map<string, string>; timers: Map<string, unknown> }
  >();
  private readonly testState = new Map<string, boolean>();
  private reviewStatus: Map<string, ReviewItem['status']> | null = null;
  private taskStatus: Map<string, Task['status']> | null = null;
  private externals: Map<string, string> | null = null;

  constructor(private readonly options: TriggerSourcesOptions) {
    this.now = options.now ?? Date.now;
    this.watch = options.watch ?? realWatch;
    this.readFile = options.readFile ?? realReadFile;
    // Nothing from before the app started is ever replayed: the first look begins now
    this.lastTick = this.now();
  }

  start(): void {
    if (this.started || this.disposed) return;
    this.started = true;
    this.lastTick = this.now();
    const loop = () => {
      if (this.disposed) return;
      this.tick();
      this.tickTimer = this.options.scheduler.setTimeout(loop, SCHEDULE_TICK_MS);
    };
    this.tickTimer = this.options.scheduler.setTimeout(loop, SCHEDULE_TICK_MS);
    this.sync();
  }

  dispose(): void {
    this.disposed = true;
    if (this.tickTimer !== null) this.options.scheduler.clearTimeout(this.tickTimer);
    for (const f of this.folderWatchers.values()) {
      f.watcher?.close();
      if (f.timer !== null) this.options.scheduler.clearTimeout(f.timer);
    }
    for (const b of this.branchWatchers.values()) {
      b.watcher?.close();
      for (const t of b.timers.values()) this.options.scheduler.clearTimeout(t);
    }
    this.folderWatchers.clear();
    this.branchWatchers.clear();
  }

  private emit(signal: TriggerSignal): void {
    if (this.disposed) return;
    try {
      this.options.dispatcher.fire(signal);
    } catch (error) {
      logError('triggers: a trigger could not be reported:', error);
    }
  }

  private watched(
    kind: Trigger['kind'],
  ): { id: string; trigger: Trigger; workspacePath: string; snoozed: boolean }[] {
    try {
      const grants = new Map(listGrants(this.options.db).map((g) => [g.workflowId, g]));
      return listWorkflows(this.options.db)
        .filter((w) => w.trigger.kind === kind)
        .flatMap((w) => {
          const g = grants.get(w.id);
          return g && g.status !== 'disarmed'
            ? [
                {
                  id: w.id,
                  trigger: w.trigger,
                  workspacePath: w.workspacePath,
                  snoozed: g.status === 'snoozed',
                },
              ]
            : [];
        });
    } catch (error) {
      logError('triggers: could not read the armed workflows:', error);
      return [];
    }
  }

  tick(): void {
    const now = this.now();
    const from = this.lastTick;
    this.lastTick = now;
    for (const wf of this.watched('schedule')) {
      if (wf.trigger.kind !== 'schedule') continue;
      const slots = cronOccurrences(wf.trigger.cron, from, now);
      const latest = slots.at(-1);
      if (latest === undefined) continue;
      const summary = `Schedule: ${describeCron(wf.trigger.cron)}`;
      const missed = slots.slice(0, -1).length + (now - latest > SCHEDULE_GRACE_MS ? 1 : 0);
      for (let i = 0; i < missed; i++) this.options.dispatcher.logMissed(wf.id, summary);
      if (now - latest <= SCHEDULE_GRACE_MS) {
        this.emit({ kind: 'schedule', workflowId: wf.id, facts: { summary } });
      }
    }
  }

  sync(): void {
    if (this.disposed) return;
    const folderWanted = new Map<string, string>();
    for (const wf of this.watched('folder')) {
      if (wf.trigger.kind === 'folder' && wf.trigger.path !== '')
        folderWanted.set(normKey(wf.trigger.path), wf.trigger.path);
    }
    for (const [key, f] of [...this.folderWatchers]) {
      if (!folderWanted.has(key)) {
        f.watcher?.close();
        if (f.timer !== null) this.options.scheduler.clearTimeout(f.timer);
        this.folderWatchers.delete(key);
      }
    }
    for (const [key, path] of folderWanted) {
      if (!this.folderWatchers.has(key)) this.watchFolder(key, path);
    }

    const branchWanted = new Map<string, string>();
    for (const wf of this.watched('branch')) {
      if (wf.trigger.kind !== 'branch') continue;
      const repo = wf.trigger.repo || wf.workspacePath;
      if (repo !== '') branchWanted.set(normKey(repo), repo);
    }
    for (const [key, b] of [...this.branchWatchers]) {
      if (!branchWanted.has(key)) {
        b.watcher?.close();
        for (const t of b.timers.values()) this.options.scheduler.clearTimeout(t);
        this.branchWatchers.delete(key);
      }
    }
    for (const [key, repo] of branchWanted) {
      if (!this.branchWatchers.has(key)) this.watchBranches(key, repo);
    }
  }

  private watchFolder(key: string, path: string): void {
    const entry = {
      path,
      watcher: null as FolderWatcher | null,
      pending: new Set<string>(),
      timer: null as unknown,
    };
    this.folderWatchers.set(key, entry);
    entry.watcher = this.watch(path, (relative) => {
      if (this.disposed || relative === '' || IGNORED.test(relative)) return;
      entry.pending.add(relative.replace(/\\/g, '/'));
      if (entry.timer !== null) return; // already inside the 30 s window
      entry.timer = this.options.scheduler.setTimeout(() => {
        entry.timer = null;
        const files = [...entry.pending].sort();
        entry.pending.clear();
        if (files.length === 0) return;
        this.emit({
          kind: 'folder',
          facts: {
            root: path,
            files: files.join('\n'),
            file: files[0] ?? '',
            summary: `${files.length === 1 ? files[0] : `${files.length} files`} changed in ${path}`,
          },
        });
      }, FOLDER_DEBOUNCE_MS);
    });
  }

  private watchBranches(key: string, repo: string): void {
    const heads = join(repo, '.git', 'refs', 'heads');
    const entry = {
      watcher: null as FolderWatcher | null,
      shas: new Map<string, string>(),
      timers: new Map<string, unknown>(),
    };
    this.branchWatchers.set(key, entry);
    entry.watcher = this.watch(heads, (relative) => {
      if (this.disposed || relative === '' || relative.endsWith('.lock')) return;
      const branch = relative.replace(/\\/g, '/');
      if (entry.timers.has(branch)) return;
      entry.timers.set(
        branch,
        this.options.scheduler.setTimeout(() => {
          entry.timers.delete(branch);
          const sha = this.readFile(join(heads, branch));
          if (sha === null || sha === '') return;
          const before = entry.shas.get(branch);
          entry.shas.set(branch, sha);
          if (before === sha) return;
          this.emit({
            kind: 'branch',
            facts: { repo, branch, sha, summary: `Branch ${branch} was updated in ${repo}` },
          });
        }, BRANCH_DEBOUNCE_MS),
      );
    });
  }

  handleEvent(event: AgentEvent): void {
    if (event.type !== 'test_result') return;
    const workspace = this.options.workspaceOfAgent?.(event.agentId) ?? '';
    this.noteTestResult(workspace, event.payload.passed, event.payload.command);
  }

  noteTestResult(workspace: string, passed: boolean, command: string): void {
    const key = normKey(workspace);
    const before = this.testState.get(key);
    this.testState.set(key, passed);
    const wentRed = !passed && before !== false;
    const wentGreen = passed && before === false;
    if (!wentRed && !wentGreen) return;
    this.emit({
      kind: 'tests',
      facts: {
        tests: wentRed ? 'red' : 'green',
        workspace,
        command,
        summary: `The tests went ${wentRed ? 'red' : 'green'}${workspace ? ` in ${workspace}` : ''}`,
      },
    });
  }

  handleReviews(reviews: readonly ReviewItem[]): void {
    const previous = this.reviewStatus;
    this.reviewStatus = new Map(reviews.map((r) => [r.id, r.status]));
    if (previous === null) return;
    for (const r of reviews) {
      const before = previous.get(r.id);
      const on =
        before === undefined
          ? r.status === 'pending'
            ? 'new'
            : null
          : before === 'pending' && r.status === 'accepted'
            ? 'accepted'
            : before === 'pending' && r.status === 'sent_back'
              ? 'sent_back'
              : null;
      if (on === null) continue;
      this.emit({
        kind: 'review',
        facts: {
          review: on,
          files: r.files.join('\n'),
          title: r.title,
          workspace: this.options.workspaceOfAgent?.(r.agentId) ?? '',
          agent: r.agentId,
          summary: `Review ${on === 'new' ? 'is waiting' : on === 'accepted' ? 'accepted' : 'sent back'}: ${r.title}`,
        },
      });
    }
  }

  // The task cards changed. A card that went to `done` fires the task trigger.
  handleTasks(tasks: readonly Task[]): void {
    const previous = this.taskStatus;
    this.taskStatus = new Map(tasks.map((t) => [t.id, t.status]));
    if (previous === null) return;
    for (const t of tasks) {
      if (t.status !== 'done' || previous.get(t.id) === 'done' || previous.get(t.id) === undefined)
        continue;
      const next = this.options.nextTask?.();
      this.emit({
        kind: 'task',
        facts: {
          task: t.title,
          lane: '',
          next_task: next ? `${next.title}${next.body ? `\n\n${next.body}` : ''}` : '',
          workspace: t.agentId ? (this.options.workspaceOfAgent?.(t.agentId) ?? '') : '',
          summary: `An agent finished the task "${t.title}"`,
        },
      });
    }
  }

  handleAgentsChanged(agents: readonly { id: string; name: string; adapter: string }[]): void {
    const now = new Map(agents.filter((a) => a.adapter === 'external').map((a) => [a.id, a.name]));
    const previous = this.externals;
    this.externals = now;
    if (previous === null) return;
    for (const [id, name] of previous) {
      if (now.has(id)) continue;
      this.emit({
        kind: 'terminal',
        facts: { session: name, summary: `Terminal session "${name}" finished` },
      });
    }
  }
}

const normKey = (path: string): string =>
  path.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
