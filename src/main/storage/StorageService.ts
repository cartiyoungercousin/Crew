import { lstat, readdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type { WorktreeInfo } from '@shared/git';
import type {
  CleanupReport,
  OrphanWorkspace,
  OrphanWorktree,
  StoragePart,
  StorageUsage,
} from '@shared/storage';
import { isClean, runGit } from '../git/git';
import { listWorktrees } from '../git/worktrees';
import { pathKey } from '../handoffs/fileTracker';
import { logError } from '../log';
import {
  SHADOW_NAME,
  dirSizeBytes,
  hasNoFiles,
  isStrictlyInside,
  measureUserData,
  pathsOverlap,
  removeChildFolder,
} from './diskUsage';

export interface StorageAgentView {
  id: string;
  workspacePath: string;
  worktreeOf?: string | null;
}

export interface StorageServiceOptions {
  userData: string;
  shadowRoot: string;
  workspaceRoot: string;
  agents: () => StorageAgentView[];
  roomFolders: () => string[];
  shadowHash: (workspacePath: string) => string;
  /** Reclaim the space of one workspace's shadow repository (SnapshotService.collectGarbage) */
  collectShadow?: (
    workspacePath: string,
    options: { force: boolean },
  ) => Promise<'done' | 'skipped-recent' | 'skipped-busy' | 'missing' | 'failed'>;
  isShadowBusy?: (shadowDir: string) => boolean;
  worktreesOf?: (repo: string) => Promise<WorktreeInfo[]>;
  now?: () => number;
  // A shadow repository younger than this is left alone (an agent may just have been created).
  shadowGraceMs?: number;
}

const DEFAULT_SHADOW_GRACE_MS = 10 * 60 * 1000;

export class StorageService {
  private cleaning: Promise<CleanupReport> | null = null;

  constructor(private readonly options: StorageServiceOptions) {}

  // Sizes and orphans. Asynchronous disk work only; never throws.
  async usage(): Promise<StorageUsage> {
    const { userData } = this.options;
    const [sums, orphanWorkspaces, orphanWorktrees, orphanShadows] = await Promise.all([
      measureUserData(userData),
      this.findOrphanWorkspaces(),
      this.findOrphanWorktrees(),
      this.measureOrphanShadows(),
    ]);
    const worktreeBytes = orphanWorktrees.reduce((sum, w) => sum + w.bytes, 0);
    const parts: StoragePart[] = [
      { id: 'snapshots', label: 'Undo snapshots', bytes: sums.snapshots },
      { id: 'database', label: 'Database', bytes: sums.database },
      { id: 'logs', label: 'Logs', bytes: sums.logs },
      { id: 'caches', label: 'Caches', bytes: sums.caches },
      { id: 'workspaces', label: 'Agent workspaces', bytes: sums.workspaces },
      { id: 'worktrees', label: 'Worktrees of removed agents', bytes: worktreeBytes },
      { id: 'other', label: 'Settings and other files', bytes: sums.other },
    ];
    return {
      userData,
      totalBytes: parts.reduce((sum, p) => sum + p.bytes, 0),
      parts,
      orphanWorkspaces,
      orphanWorktrees,
      orphanShadows,
    };
  }

  private liveShadowNames(): Set<string> {
    const live = new Set<string>();
    for (const agent of this.options.agents()) {
      if (agent.workspacePath) live.add(`${this.options.shadowHash(agent.workspacePath)}.git`);
    }
    return live;
  }

  /** Shadow repositories in <userData>/snapshots that no agent's folder maps to */
  async orphanShadowNames(): Promise<string[]> {
    const { shadowRoot } = this.options;
    let names: string[];
    try {
      names = await readdir(shadowRoot);
    } catch {
      return [];
    }
    const live = this.liveShadowNames();
    const grace = this.options.shadowGraceMs ?? DEFAULT_SHADOW_GRACE_MS;
    const now = (this.options.now ?? Date.now)();
    const out: string[] = [];
    for (const name of names) {
      if (!SHADOW_NAME.test(name) || live.has(name)) continue;
      const dir = join(shadowRoot, name);
      if (this.options.isShadowBusy?.(dir)) continue;
      try {
        const { mtimeMs } = await lstat(dir);
        if (now - mtimeMs < grace) continue;
      } catch {
        continue;
      }
      out.push(name);
    }
    return out;
  }

  private async measureOrphanShadows(): Promise<{ count: number; bytes: number }> {
    const names = await this.orphanShadowNames();
    const sizes = await Promise.all(
      names.map((n) => dirSizeBytes(join(this.options.shadowRoot, n))),
    );
    return { count: names.length, bytes: sizes.reduce((a, b) => a + b, 0) };
  }

  /** Delete the undo snapshot repositories of workspaces that no longer exist. Returns how many. */
  async removeOrphanShadows(): Promise<number> {
    let removed = 0;
    for (const name of await this.orphanShadowNames()) {
      // the list was made a moment ago (it awaits the disk for every folder)
      if (this.liveShadowNames().has(name)) continue;
      if (this.options.isShadowBusy?.(join(this.options.shadowRoot, name))) continue;
      if (await removeChildFolder(this.options.shadowRoot, name)) removed++;
    }
    return removed;
  }

  private referencedFolders(): string[] {
    const out: string[] = [];
    for (const agent of this.options.agents()) {
      if (agent.workspacePath) out.push(agent.workspacePath);
      if (agent.worktreeOf) out.push(agent.worktreeOf);
    }
    out.push(...this.options.roomFolders());
    return out;
  }

  // Why this folder may not be removed, or null when it is safe to remove.
  private async keepReason(dir: string): Promise<string | null> {
    const hasGit = !(await hasNoFiles(join(dir, '.git')));
    if (!hasGit) {
      return (await hasNoFiles(dir)) ? null : 'It has files in it. Crew does not delete those.';
    }
    if (!(await isClean(dir))) return 'It has changes that are not committed.';
    const ignored = await runGit(['status', '--porcelain', '--ignored', '-z'], { cwd: dir });
    if (ignored.code !== 0 || ignored.stdout !== '') return 'It has files git ignores.';
    const stash = await runGit(['stash', 'list'], { cwd: dir });
    if (stash.code !== 0 || stash.stdout.trim() !== '') return 'It has a stash.';
    const local = await runGit(['rev-list', '--branches', '--not', '--remotes', '-n', '1'], {
      cwd: dir,
    });
    if (local.code !== 0 || local.stdout.trim() !== '') return 'It has commits that are only here.';
    return null;
  }

  async findOrphanWorkspaces(): Promise<OrphanWorkspace[]> {
    const { workspaceRoot } = this.options;
    let names: string[];
    try {
      names = await readdir(workspaceRoot);
    } catch {
      return [];
    }
    const referenced = this.referencedFolders();
    const out: OrphanWorkspace[] = [];
    for (const name of names) {
      const path = join(workspaceRoot, name);
      if (!isStrictlyInside(workspaceRoot, path)) continue;
      if (referenced.some((ref) => pathsOverlap(ref, path))) continue;
      const reason = await this.keepReason(path);
      out.push({
        name,
        path,
        bytes: await dirSizeBytes(path),
        removable: reason === null,
        reason: reason ?? '',
      });
    }
    return out;
  }

  async findOrphanWorktrees(): Promise<OrphanWorktree[]> {
    const list = this.options.worktreesOf ?? listWorktrees;
    const agents = this.options.agents();
    const repos = new Map<string, string>();
    for (const agent of agents) {
      if (agent.worktreeOf) repos.set(pathKey(resolve(agent.worktreeOf)), agent.worktreeOf);
    }
    for (const folder of this.options.roomFolders()) repos.set(pathKey(resolve(folder)), folder);
    const seen = new Set<string>();
    const out: OrphanWorktree[] = [];
    for (const repo of repos.values()) {
      let worktrees: WorktreeInfo[];
      try {
        worktrees = await list(repo);
      } catch {
        continue;
      }
      const main = worktrees.find((w) => w.isMain);
      for (const wt of worktrees) {
        const key = pathKey(resolve(wt.path));
        if (!wt.crewManaged || wt.isMain || wt.prunable || seen.has(key)) continue;
        if (agents.some((a) => a.workspacePath && pathsOverlap(a.workspacePath, wt.path))) continue;
        seen.add(key);
        out.push({
          path: wt.path,
          repo: main?.path ?? repo,
          branch: wt.branch,
          bytes: await dirSizeBytes(wt.path),
          locked: wt.locked,
        });
      }
    }
    return out;
  }

  cleanUp(): Promise<CleanupReport> {
    if (this.cleaning) return this.cleaning;
    const run = this.runCleanUp().finally(() => {
      this.cleaning = null;
    });
    this.cleaning = run;
    return run;
  }

  private async runCleanUp(): Promise<CleanupReport> {
    const report: CleanupReport = {
      freedBytes: 0,
      shadowsCompacted: 0,
      shadowsSkippedBusy: 0,
      orphanShadowsRemoved: 0,
      workspacesRemoved: 0,
      workspacesKept: [],
      errors: [],
    };
    const { userData, workspaceRoot } = this.options;
    const before = await dirSizeBytes(userData);
    try {
      const folders = new Map<string, string>();
      for (const agent of this.options.agents()) {
        if (agent.workspacePath)
          folders.set(pathKey(resolve(agent.workspacePath)), agent.workspacePath);
      }
      for (const folder of folders.values()) {
        if (!this.options.collectShadow) break;
        const result = await this.options.collectShadow(folder, { force: true });
        if (result === 'done') report.shadowsCompacted++;
        else if (result === 'skipped-busy') report.shadowsSkippedBusy++;
        else if (result === 'failed')
          report.errors.push('A snapshot folder could not be compacted.');
      }
      report.orphanShadowsRemoved = await this.removeOrphanShadows();
      for (const orphan of await this.findOrphanWorkspaces()) {
        if (!orphan.removable) {
          report.workspacesKept.push(orphan.name);
          continue;
        }
        // Checked again right before deleting: it may have been taken into use meanwhile
        if (this.referencedFolders().some((ref) => pathsOverlap(ref, orphan.path))) continue;
        if (await removeChildFolder(workspaceRoot, orphan.name)) report.workspacesRemoved++;
        else report.errors.push(`${orphan.name} could not be removed.`);
      }
    } catch (error) {
      logError('storage cleanup failed:', error);
      report.errors.push(error instanceof Error ? error.message : String(error));
    }
    report.freedBytes = Math.max(0, before - (await dirSizeBytes(userData)));
    return report;
  }
}
