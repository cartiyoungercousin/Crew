// Undo snapshots (B4).

import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { copyFile, lstat, readdir, readFile, rename, rm, rmdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import type { ReviewDiffResult, ReviewFileChange } from '@shared/review';
import type {
  PreviewRewindResult,
  RewindPreview,
  RewindResult,
  SnapshotInfo,
  SnapshotsChanged,
} from '@shared/git';
import { pathKey } from '../handoffs/fileTracker';
import { log, logError } from '../log';
import type { Db } from '../storage';
import {
  deleteSnapshotRow,
  getSnapshotRow,
  insertSnapshot,
  latestUsableSnapshot,
  listRowsForWorkspace,
  listSnapshotRows,
  rowsBeyond,
  type SnapshotRow,
} from '../storage/snapshots';
import { spendConfirm, type ConfirmProof, type ConfirmToken } from './confirm';
import { isRepo, runGit, type GitOptions, type GitResult } from './git';

export const MAX_FILE_BYTES = 20 * 1024 * 1024;
export const MAX_TOTAL_BYTES = 500 * 1024 * 1024;
export const MAX_FILES = 100_000;
export const KEEP_SNAPSHOTS = 50;

export const GC_INTERVAL_MS = 24 * 60 * 60 * 1000;
export const GC_DELAY_MS = 60_000;
// Holds the time of the last maintenance, inside the shadow repository.
const GC_MARKER = 'crew-gc';

export type CollectResult = 'done' | 'skipped-recent' | 'skipped-busy' | 'missing' | 'failed';

/** Folders that are never snapshotted (regenerable and huge), on top of the user's ignore rules */
const DEFAULT_EXCLUDES = ['node_modules/', '__pycache__/', '.venv/'];

const SHADOW_CONFIG = `
[core]
	bare = false
	autocrlf = false
	safecrlf = false
	longpaths = true
	fsmonitor = false
[gc]
	auto = 0
[commit]
	gpgsign = false
`;

const SHADOW_ATTRIBUTES = '* -text -filter -ident -working-tree-encoding\n';

const IDENTITY = {
  GIT_AUTHOR_NAME: 'Crew',
  GIT_AUTHOR_EMAIL: 'crew@localhost',
  GIT_COMMITTER_NAME: 'Crew',
  GIT_COMMITTER_EMAIL: 'crew@localhost',
};

const MAX_ARG_CHARS = 24_000;

export interface SnapshotLimits {
  maxFileBytes: number;
  maxTotalBytes: number;
  maxFiles: number;
  keep: number;
}

export interface SnapshotAgentView {
  workspacePath: string;
  busy: boolean;
}

export interface SnapshotServiceOptions {
  db: Db;
  shadowRoot: string;
  getAgent: (agentId: string) => SnapshotAgentView | undefined;
  isWorkspaceBusy?: (workspacePath: string) => boolean;
  onChanged?: (change: SnapshotsChanged) => void;
  now?: () => number;
  limits?: Partial<SnapshotLimits>;
  gcDelayMs?: number;
}

export type SnapshotResult = { ok: true; snapshot: SnapshotInfo } | { ok: false; error: string };

interface Capture {
  tree: string | null;
  fileCount: number;
  warning: string | null;
}

/** The subject a rewind confirmation token is minted and spent with */
export const rewindSubject = (agentId: string, turnId: string): string => `${agentId}:${turnId}`;

// A ref-safe version of an id (no spaces, `..`, `~^:?*[\` ...).
export function refSafe(text: string): string {
  const safe = text
    .replace(/[^A-Za-z0-9._-]/g, '_')
    .replace(/\.{2,}/g, '_')
    .replace(/^\.+/, '_')
    .replace(/\.lock$/, '_lock')
    .replace(/\.$/, '_');
  return safe === '' ? '_' : safe.slice(0, 120);
}

export const snapshotRef = (agentId: string, turnId: string): string =>
  `refs/crew/${refSafe(agentId)}/${refSafe(turnId)}`;

export const afterRef = (agentId: string, turnId: string): string =>
  `refs/crew-after/${refSafe(agentId)}/${refSafe(turnId)}`;

export interface DiffCaps {
  totalChars: number;
  /** most characters kept for one file */
  fileChars: number;
}

function pathOfBlock(block: string, known: Set<string>): string | null {
  const header = block
    .slice(0, block.indexOf('\n') >= 0 ? block.indexOf('\n') : undefined)
    .slice('diff --git '.length);
  const length = (header.length - 5) / 2;
  if (Number.isInteger(length) && length > 0) {
    const path = header.slice(2, 2 + length);
    if (known.has(path)) return path;
  }
  for (const candidate of known) if (header === `a/${candidate} b/${candidate}`) return candidate;
  return null;
}

function safeRelative(path: string): boolean {
  if (path === '' || path.startsWith('/') || /^[a-zA-Z]:/.test(path) || path.includes('\0')) {
    return false;
  }
  return path.split('/').every((part) => part !== '..' && part.toLowerCase() !== '.git');
}

function excludeLine(path: string): string {
  return `/${path.replace(/[\\*?[]/g, (c) => `\\${c}`).replace(/ $/, '\\ ')}`;
}

/** Run `fn` over `items`, at most `limit` at a time */
async function mapLimit<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    for (;;) {
      const i = next++;
      if (i >= items.length) return;
      out[i] = await fn(items[i] as T);
    }
  });
  await Promise.all(workers);
  return out;
}

function chunkPaths(paths: string[]): string[][] {
  const groups: string[][] = [];
  let current: string[] = [];
  let size = 0;
  for (const p of paths) {
    if (size + p.length + 1 > MAX_ARG_CHARS && current.length > 0) {
      groups.push(current);
      current = [];
      size = 0;
    }
    current.push(p);
    size += p.length + 1;
  }
  if (current.length > 0) groups.push(current);
  return groups;
}

const failure = (what: string, result: GitResult): Error =>
  new Error(
    `${what} failed${result.timedOut ? ' (timed out)' : ''}: ${result.stderr.trim().split(/\r?\n/).at(-1) ?? result.code}`,
  );

export class SnapshotService {
  private readonly limits: SnapshotLimits;
  private readonly now: () => number;
  private readonly ready = new Set<string>();
  private readonly locks = new Map<string, Promise<unknown>>();
  private readonly rewinding = new Set<string>();
  private readonly warmed = new Set<string>();
  private readonly gcScheduled = new Set<string>();
  private counter = 0;

  constructor(private readonly options: SnapshotServiceOptions) {
    this.now = options.now ?? Date.now;
    this.limits = {
      maxFileBytes: MAX_FILE_BYTES,
      maxTotalBytes: MAX_TOTAL_BYTES,
      maxFiles: MAX_FILES,
      keep: KEEP_SNAPSHOTS,
      ...options.limits,
    };
  }

  shadowDirFor(workspacePath: string): string {
    return join(this.options.shadowRoot, `${this.hashOf(workspacePath)}.git`);
  }

  workspaceHash(workspacePath: string): string {
    return this.hashOf(workspacePath);
  }

  isRewinding(workspacePath: string): boolean {
    return this.rewinding.has(this.hashOf(workspacePath));
  }

  warm(workspacePath: string): Promise<void> {
    const workspace = resolve(workspacePath);
    const shadow = this.shadowDirFor(workspace);
    if (this.warmed.has(shadow)) return Promise.resolve();
    this.warmed.add(shadow);
    return this.withLock(shadow, async () => {
      try {
        if (existsSync(workspace)) await this.capture(workspace, shadow, undefined);
      } catch (error) {
        logError('snapshot warm-up failed:', error);
      }
    });
  }

  get shadowRoot(): string {
    return this.options.shadowRoot;
  }

  isShadowBusy(shadow: string): boolean {
    return this.locks.has(shadow);
  }

  async collectGarbage(
    workspacePath: string,
    options: { force?: boolean } = {},
  ): Promise<CollectResult> {
    const workspace = resolve(workspacePath);
    const shadow = this.shadowDirFor(workspace);
    const hash = this.hashOf(workspace);
    if (!existsSync(join(shadow, 'crew-ready'))) return 'missing';
    const busy = () =>
      this.rewinding.has(hash) ||
      this.locks.has(shadow) ||
      (this.options.isWorkspaceBusy?.(workspace) ?? false);
    if (busy()) return 'skipped-busy';
    if (options.force !== true && (await this.collectedRecently(shadow))) return 'skipped-recent';
    if (busy()) return 'skipped-busy'; // something started while the marker was read
    try {
      return await this.withLock(shadow, async () => {
        await this.cutOldHistory(shadow, hash);
        await this.git(shadow, undefined, ['reflog', 'expire', '--expire=now', '--all']);
        const gc = await this.git(shadow, undefined, ['gc', '--prune=now', '--quiet'], {
          timeoutMs: 180_000,
        });
        if (gc.code !== 0) throw failure('git gc', gc);
        await writeFile(join(shadow, GC_MARKER), String(this.now()), 'utf8');
        return 'done' as const;
      });
    } catch (error) {
      logError('could not compact the snapshot repository:', error);
      return 'failed';
    }
  }

  private async cutOldHistory(shadow: string, hash: string): Promise<void> {
    const oldest = new Map<string, string>();
    for (const row of listRowsForWorkspace(this.options.db, hash)) {
      if (row.ref) oldest.set(row.agentId, row.ref); // newest first, so the last one wins
    }
    const commits = new Set<string>();
    for (const ref of oldest.values()) {
      const result = await this.git(shadow, undefined, [
        'rev-parse',
        '--verify',
        '--quiet',
        `${ref}^{commit}`,
      ]);
      if (result.code === 0 && /^[0-9a-f]{40,64}$/.test(result.stdout.trim())) {
        commits.add(result.stdout.trim());
      }
    }
    const file = join(shadow, 'shallow');
    if (commits.size === 0) {
      await rm(file, { force: true });
      return;
    }
    await writeFile(file, [...commits].join('\n') + '\n', 'utf8');
  }

  private async collectedRecently(shadow: string): Promise<boolean> {
    try {
      const last = Number((await readFile(join(shadow, GC_MARKER), 'utf8')).trim());
      const age = this.now() - last;
      return Number.isFinite(last) && age >= 0 && age < GC_INTERVAL_MS;
    } catch {
      return false;
    }
  }

  /** After a prune dropped refs: try the maintenance a little later, off the turn's path */
  private scheduleCollect(workspacePath: string, shadow: string): void {
    if (this.gcScheduled.has(shadow)) return;
    this.gcScheduled.add(shadow);
    const timer = setTimeout(() => {
      this.gcScheduled.delete(shadow);
      void this.collectGarbage(workspacePath).catch(() => undefined);
    }, this.options.gcDelayMs ?? GC_DELAY_MS);
    timer.unref?.();
  }

  /** The agent's restore points in its current folder, newest first */
  listSnapshots(agentId: string): SnapshotInfo[] {
    const agent = this.options.getAgent(agentId);
    if (!agent) return [];
    return listSnapshotRows(this.options.db, agentId, this.hashOf(agent.workspacePath)).map((row) =>
      this.toInfo(row),
    );
  }

  snapshot(
    agentId: string,
    turnId: string,
    workspacePath: string,
    options: { signal?: AbortSignal } = {},
  ): Promise<SnapshotResult> {
    const workspace = resolve(workspacePath);
    const shadow = this.shadowDirFor(workspace);
    return this.withLock(shadow, () =>
      this.takeSnapshot(agentId, turnId, workspace, shadow, options.signal).then((r) => r.result),
    );
  }

  async previewRewind(agentId: string, turnId: string): Promise<PreviewRewindResult> {
    const target = this.findTarget(agentId, turnId);
    if (!target.ok) return target;
    const { workspace, shadow, row } = target;
    try {
      return await this.withLock(shadow, async () => {
        await this.requireCommit(shadow, row.ref);
        const now = await this.capture(workspace, shadow, undefined);
        if (now.tree === null) {
          return { ok: false as const, error: now.warning ?? 'The folder cannot be compared.' };
        }
        return { ok: true as const, ...(await this.diff(workspace, shadow, now.tree, row.ref)) };
      });
    } catch (error) {
      logError('rewind preview failed:', error);
      return { ok: false, error: error instanceof Error ? error.message : 'Preview failed.' };
    }
  }

  async rewind(
    agentId: string,
    turnId: string,
    options: { confirmToken: ConfirmToken | null | undefined },
  ): Promise<RewindResult> {
    const agent = this.options.getAgent(agentId);
    if (!agent) return { ok: false, error: 'Unknown agent.' };
    if (agent.busy || this.options.isWorkspaceBusy?.(agent.workspacePath)) {
      return { ok: false, error: 'This agent is working. Stop the turn before rewinding.' };
    }
    const target = this.findTarget(agentId, turnId);
    if (!target.ok) return target;
    const proof = spendConfirm(options.confirmToken, 'rewind', rewindSubject(agentId, turnId));
    if (!proof) return { ok: false, error: 'A rewind needs your confirmation.' };

    const { workspace, shadow, row } = target;
    const hash = this.hashOf(workspace);
    this.rewinding.add(hash);
    try {
      return await this.withLock(shadow, async () => {
        await this.requireCommit(shadow, row.ref);
        const safetyTurn = `pre-rewind-${this.now().toString(36)}-${++this.counter}`;
        const safety = await this.takeSnapshot(agentId, safetyTurn, workspace, shadow, undefined);
        if (
          !safety.result.ok ||
          !safety.result.snapshot.restorable ||
          safety.capture.tree === null
        ) {
          const why = safety.result.ok
            ? (safety.result.snapshot.warning ?? 'unknown reason')
            : safety.result.error;
          return {
            ok: false as const,
            error: `Could not save a safety snapshot first (${why}). Nothing was changed.`,
          };
        }
        const preview = await this.diff(workspace, shadow, safety.capture.tree, row.ref);
        await this.applyRewind(proof, workspace, shadow, row.ref, preview);
        log(
          `rewind ${agentId} to ${turnId}: ${preview.changed.length} changed, ` +
            `${preview.removed.length} restored, ${preview.added.length} deleted`,
        );
        return { ok: true as const, safety: safety.result.snapshot, ...preview };
      });
    } catch (error) {
      logError('rewind failed:', error);
      return {
        ok: false,
        error: `The rewind failed part-way: ${error instanceof Error ? error.message : String(error)}. A safety snapshot was saved first.`,
      };
    } finally {
      this.rewinding.delete(hash);
    }
  }

  hasSnapshot(agentId: string, turnId: string): boolean {
    return this.findTarget(agentId, turnId).ok;
  }

  async captureAfter(agentId: string, turnId: string): Promise<string> {
    const target = this.findTarget(agentId, turnId);
    if (!target.ok) return '';
    const { workspace, shadow, row } = target;
    const ref = afterRef(agentId, turnId);
    try {
      return await this.withLock(shadow, async () => {
        await this.requireCommit(shadow, row.ref);
        const after = await this.capture(workspace, shadow, undefined);
        if (after.tree === null) return '';
        await this.saveTree(
          shadow,
          workspace,
          after.tree,
          row.ref,
          ref,
          `crew snapshot after turn ${turnId} of agent ${agentId}`,
          undefined,
        );
        return ref;
      });
    } catch (error) {
      logError('could not save the after-turn snapshot:', error);
      return '';
    }
  }

  async dropAfter(agentId: string, turnId: string): Promise<void> {
    const target = this.findTarget(agentId, turnId);
    if (!target.ok) return;
    await this.git(target.shadow, undefined, ['update-ref', '-d', afterRef(agentId, turnId)]);
  }

  async diffTurn(
    agentId: string,
    turnId: string,
    after: string,
    caps: Partial<DiffCaps> = {},
  ): Promise<ReviewDiffResult> {
    const target = this.findTarget(agentId, turnId);
    if (!target.ok) return target;
    const { workspace, shadow, row } = target;
    const limit: DiffCaps = { totalChars: 600_000, fileChars: 120_000, ...caps };
    try {
      return await this.withLock(shadow, async () => {
        await this.requireCommit(shadow, row.ref);
        let to = after;
        let live = false;
        if (to !== '') {
          const check = await this.git(shadow, undefined, [
            'rev-parse',
            '--verify',
            '--quiet',
            `${to}^{commit}`,
          ]);
          if (check.code !== 0) to = '';
        }
        if (to === '') {
          const now = await this.capture(workspace, shadow, undefined);
          if (now.tree === null) {
            return { ok: false as const, error: now.warning ?? 'The folder cannot be compared.' };
          }
          to = now.tree;
          live = true;
        }
        return { ...(await this.buildDiff(workspace, shadow, row.ref, to, limit)), live };
      });
    } catch (error) {
      logError('review diff failed:', error);
      return {
        ok: false,
        error: error instanceof Error ? error.message : 'Could not build the diff.',
      };
    }
  }

  async changedSince(
    agentId: string,
    turnId: string,
    after: string,
  ): Promise<ReviewFileChange[] | null> {
    const result = await this.diffTurn(agentId, turnId, after, { totalChars: 0, fileChars: 0 });
    return result.ok ? result.files : null;
  }

  private async buildDiff(
    workspace: string,
    shadow: string,
    from: string,
    to: string,
    limit: DiffCaps,
  ): Promise<Omit<Extract<ReviewDiffResult, { ok: true }>, 'live'> | { ok: false; error: string }> {
    const base = ['diff-tree', '-r', '--no-renames', '--no-ext-diff', '--no-textconv'];
    const [status, numstat] = await Promise.all([
      this.git(shadow, workspace, [...base, '-z', '--name-status', from, to]),
      this.git(shadow, workspace, [...base, '-z', '--numstat', from, to]),
    ]);
    if (status.code !== 0) throw failure('diff-tree', status);
    if (numstat.code !== 0) throw failure('diff-tree', numstat);

    const counts = new Map<string, { add: number | null; del: number | null }>();
    for (const record of numstat.stdout.split('\0')) {
      const m = /^(\d+|-)\t(\d+|-)\t(.*)$/s.exec(record);
      if (m)
        counts.set(m[3] as string, {
          add: m[1] === '-' ? null : Number(m[1]),
          del: m[2] === '-' ? null : Number(m[2]),
        });
    }
    const files: ReviewFileChange[] = [];
    const tokens = status.stdout.split('\0');
    for (let i = 0; i + 1 < tokens.length; i += 2) {
      const code = tokens[i] ?? '';
      const path = tokens[i + 1] ?? '';
      if (!safeRelative(path)) continue;
      const count = counts.get(path);
      const binary = count !== undefined && count.add === null;
      files.push({
        path,
        status: code === 'A' ? 'added' : code === 'D' ? 'deleted' : 'modified',
        binary,
        additions: binary ? null : (count?.add ?? 0),
        deletions: binary ? null : (count?.del ?? 0),
      });
    }
    files.sort((a, b) => a.path.localeCompare(b.path));

    const omitted: string[] = [];
    let truncated = false;
    let text = '';
    if (limit.totalChars > 0 && files.some((f) => !f.binary)) {
      const patch = await this.git(
        shadow,
        workspace,
        ['-c', 'core.quotepath=false', ...base, '--patch', '--no-color', '-U3', from, to],
        { timeoutMs: 120_000 },
      );
      if (patch.code !== 0) {
        return {
          ok: false,
          error: `The diff is too large to show (${failure('diff-tree', patch).message}).`,
        };
      }
      const known = new Set(files.map((f) => f.path));
      for (const block of patch.stdout.split(/^(?=diff --git )/m)) {
        if (!block.startsWith('diff --git ')) continue;
        const path = pathOfBlock(block, known);
        if (path === null) continue;
        const entry = files.find((f) => f.path === path);
        if (!entry || entry.binary) continue;
        let piece = block.endsWith('\n') ? block : `${block}\n`;
        if (piece.length > limit.fileChars) {
          piece = `${piece.slice(0, piece.lastIndexOf('\n', limit.fileChars) + 1 || limit.fileChars)}\\ ... the rest of this file's diff is not shown (too large)\n`;
          omitted.push(path);
          truncated = true;
        }
        if (text.length + piece.length > limit.totalChars) {
          omitted.push(path);
          truncated = true;
          continue;
        }
        text += piece;
      }
    }
    return { ok: true, text, files, truncated, omitted: [...new Set(omitted)] };
  }

  private async takeSnapshot(
    agentId: string,
    turnId: string,
    workspace: string,
    shadow: string,
    signal: AbortSignal | undefined,
  ): Promise<{ result: SnapshotResult; capture: Capture }> {
    const hash = this.hashOf(workspace);
    const ref = snapshotRef(agentId, turnId);
    let capture: Capture;
    let row: SnapshotRow;
    try {
      capture = await this.capture(workspace, shadow, signal);
      let usableRef = '';
      if (capture.tree !== null) {
        const parent = await this.parentCommit(agentId, hash, shadow);
        await this.saveTree(
          shadow,
          workspace,
          capture.tree,
          parent,
          ref,
          `crew snapshot before turn ${turnId} of agent ${agentId}`,
          signal,
        );
        usableRef = ref;
      }
      row = {
        id: randomUUID(),
        agentId,
        turnId,
        ref: usableRef,
        createdAt: this.now(),
        fileCount: capture.fileCount,
        warning: capture.warning,
        workspaceHash: hash,
      };
    } catch (error) {
      const aborted = signal?.aborted === true;
      const message = aborted
        ? 'The snapshot took too long, so this turn has no restore point.'
        : `The snapshot failed: ${error instanceof Error ? error.message : String(error)}`;
      if (!aborted) logError('snapshot failed:', error);
      row = {
        id: randomUUID(),
        agentId,
        turnId,
        ref: '',
        createdAt: this.now(),
        fileCount: 0,
        warning: message,
        workspaceHash: hash,
      };
      capture = { tree: null, fileCount: 0, warning: message };
    }

    try {
      insertSnapshot(this.options.db, row);
    } catch (error) {
      // The agent was removed meanwhile (foreign key), or the database is closed
      return {
        result: { ok: false, error: error instanceof Error ? error.message : String(error) },
        capture,
      };
    }
    await this.prune(agentId, hash, shadow);
    this.notify(agentId);
    return { result: { ok: true, snapshot: this.toInfo(row) }, capture };
  }

  private async capture(
    workspace: string,
    shadow: string,
    signal: AbortSignal | undefined,
  ): Promise<Capture> {
    await this.ensureShadow(shadow);
    await this.writeExcludes(workspace, shadow, signal);

    const index = join(shadow, 'index');
    const tmpIndex = join(shadow, `index.${randomBytes(6).toString('hex')}.tmp`);
    const env = { GIT_INDEX_FILE: tmpIndex };
    const git = (args: string[], extra: Partial<GitOptions> = {}) =>
      this.git(shadow, workspace, args, { env, signal, ...extra });

    try {
      if (existsSync(index)) await copyFile(index, tmpIndex).catch(() => undefined);

      // Candidate files: everything not ignored, plus what the index already has.
      const [listed, ignoredCached] = await Promise.all([
        git(['ls-files', '-z', '-c', '-o', '--exclude-standard']),
        git(['ls-files', '-z', '-c', '-i', '--exclude-standard']),
      ]);
      if (listed.code !== 0) throw failure('ls-files', listed);
      const entries = listed.stdout.split('\0').filter((p) => p !== '');
      // "dir/" entries are untracked nested repositories: left out (a snapshot cannot hold them)
      const nested = entries.filter((p) => p.endsWith('/')).map((p) => p.slice(0, -1));
      const files = entries.filter((p) => !p.endsWith('/'));
      if (files.length > this.limits.maxFiles) {
        return {
          tree: null,
          fileCount: files.length,
          warning: `This folder has more than ${this.limits.maxFiles.toLocaleString('en-US')} files, so no restore point was made.`,
        };
      }

      // Size guard
      const large: string[] = [];
      let total = 0;
      let present = 0;
      await mapLimit(files, 64, async (rel) => {
        try {
          const info = await lstat(join(workspace, rel));
          if (!info.isFile() && !info.isSymbolicLink()) return;
          if (info.size > this.limits.maxFileBytes) large.push(rel);
          else {
            total += info.size;
            present++;
          }
        } catch {
          // gone since it was listed (or deleted but still in the index): add -A removes it
        }
      });
      if (total > this.limits.maxTotalBytes) {
        return {
          tree: null,
          fileCount: present,
          warning: `This folder is larger than ${Math.round(this.limits.maxTotalBytes / (1024 * 1024))} MB, so no restore point was made.`,
        };
      }

      // Entries that must not be in the snapshot: files that became ignored, and over-size files.
      const drop = new Set<string>([
        ...ignoredCached.stdout.split('\0').filter((p) => p !== ''),
        ...large,
      ]);
      if (drop.size > 0) {
        const list = join(shadow, `drop.${randomBytes(4).toString('hex')}.txt`);
        await writeFile(list, [...drop].map((p) => `:(literal)${p}`).join('\0'));
        try {
          await git([
            'rm',
            '--cached',
            '-f',
            '-q',
            '--ignore-unmatch',
            `--pathspec-from-file=${list}`,
            '--pathspec-file-nul',
          ]);
        } finally {
          await rm(list, { force: true });
        }
      }

      let add: GitResult;
      const leaveOut = [...large, ...nested];
      if (leaveOut.length > 0) {
        const list = join(shadow, `add.${randomBytes(4).toString('hex')}.txt`);
        await writeFile(list, ['.', ...leaveOut.map((p) => `:(exclude,literal)${p}`)].join('\0'));
        try {
          add = await git(
            ['add', '-A', '--ignore-errors', `--pathspec-from-file=${list}`, '--pathspec-file-nul'],
            { timeoutMs: 120_000 },
          );
        } finally {
          await rm(list, { force: true });
        }
      } else {
        add = await git(['add', '-A', '--ignore-errors'], { timeoutMs: 120_000 });
      }
      if (add.code !== 0 && add.code !== 1) throw failure('add', add);

      const tree = await git(['write-tree']);
      if (tree.code !== 0) throw failure('write-tree', tree);

      let warning: string | null = null;
      const parts: string[] = [];
      if (large.length > 0) {
        parts.push(
          `${large.length} file${large.length === 1 ? '' : 's'} over ${Math.round(this.limits.maxFileBytes / (1024 * 1024))} MB left out`,
        );
      }
      if (add.code === 1) parts.push('some files could not be read');
      if (parts.length > 0) warning = `${parts.join('; ')}.`;

      await rename(tmpIndex, index).catch(() => undefined); // promote the cache for next time
      return { tree: tree.stdout.trim(), fileCount: present, warning };
    } finally {
      await rm(tmpIndex, { force: true }).catch(() => undefined);
    }
  }

  /** Make a commit of `tree` in the shadow repository and point `ref` at it */
  private async saveTree(
    shadow: string,
    workspace: string,
    tree: string,
    parent: string | null,
    ref: string,
    message: string,
    signal: AbortSignal | undefined,
  ): Promise<void> {
    const args = ['commit-tree', tree];
    if (parent) args.push('-p', parent);
    args.push('-m', message);
    const commit = await this.git(shadow, workspace, args, { env: IDENTITY, signal });
    if (commit.code !== 0) throw failure('commit-tree', commit);
    const update = await this.git(shadow, workspace, ['update-ref', ref, commit.stdout.trim()], {
      signal,
    });
    if (update.code !== 0) throw failure('update-ref', update);
  }

  private async parentCommit(
    agentId: string,
    hash: string,
    shadow: string,
  ): Promise<string | null> {
    const previous = latestUsableSnapshot(this.options.db, agentId, hash);
    if (!previous) return null;
    const result = await this.git(shadow, undefined, [
      'rev-parse',
      '--verify',
      '--quiet',
      `${previous.ref}^{commit}`,
    ]);
    return result.code === 0 ? result.stdout.trim() : null;
  }

  /** Drop rows (and their refs) beyond the newest `keep` */
  private async prune(agentId: string, hash: string, shadow: string): Promise<void> {
    try {
      let dropped = 0;
      for (const row of rowsBeyond(this.options.db, agentId, hash, this.limits.keep)) {
        if (row.ref) await this.git(shadow, undefined, ['update-ref', '-d', row.ref]);
        deleteSnapshotRow(this.options.db, row.id);
        dropped++;
      }
      const workspace = this.options.getAgent(agentId)?.workspacePath;
      if (dropped > 0 && workspace) this.scheduleCollect(workspace, shadow);
    } catch (error) {
      logError('could not prune old snapshots:', error);
    }
  }

  private async diff(
    workspace: string,
    shadow: string,
    nowTree: string,
    targetCommit: string,
  ): Promise<RewindPreview> {
    const result = await this.git(shadow, workspace, [
      'diff-tree',
      '-r',
      '-z',
      '--name-status',
      '--no-renames',
      nowTree,
      targetCommit,
    ]);
    if (result.code !== 0) throw failure('diff-tree', result);

    const tokens = result.stdout.split('\0');
    const changed: string[] = [];
    const added: string[] = [];
    const missing: string[] = [];
    for (let i = 0; i + 1 < tokens.length; i += 2) {
      const status = tokens[i] ?? '';
      const path = tokens[i + 1] ?? '';
      if (!safeRelative(path)) continue;
      // From "now" to "the snapshot": A = only in the snapshot, D = only now, M/T = differs
      if (status === 'M' || status === 'T') changed.push(path);
      else if (status === 'D') added.push(path);
      else if (status === 'A') missing.push(path);
    }
    const removed: string[] = [];
    await mapLimit(missing, 64, async (path) => {
      try {
        await lstat(join(workspace, path));
      } catch {
        removed.push(path);
      }
    });
    return { changed: changed.sort(), added: added.sort(), removed: removed.sort() };
  }

  private async applyRewind(
    proof: ConfirmProof,
    workspace: string,
    shadow: string,
    targetCommit: string,
    preview: RewindPreview,
  ): Promise<void> {
    const tmpIndex = join(shadow, `rewind.${randomBytes(6).toString('hex')}.tmp`);
    try {
      const read = await this.git(shadow, workspace, ['read-tree', targetCommit], {
        env: { GIT_INDEX_FILE: tmpIndex },
      });
      if (read.code !== 0) throw failure('read-tree', read);

      // checkout-index -f writes the snapshot's version of exactly the files that differ (not every
      // file
      for (const group of chunkPaths([...preview.changed, ...preview.removed])) {
        const out = await this.git(shadow, workspace, ['checkout-index', '-f', '--', ...group], {
          env: { GIT_INDEX_FILE: tmpIndex },
          timeoutMs: 120_000,
        });
        if (out.code !== 0) throw failure('checkout-index', out);
      }
      await this.deleteAdded(proof, workspace, preview.added);
      await rm(join(shadow, 'index'), { force: true }); // the stat cache is stale now
    } finally {
      await rm(tmpIndex, { force: true }).catch(() => undefined);
    }
  }

  private async deleteAdded(
    proof: ConfirmProof,
    workspace: string,
    paths: string[],
  ): Promise<void> {
    if (proof.action !== 'rewind') throw new Error('Deleting files needs a rewind confirmation.');
    const root = resolve(workspace);
    const parents = new Set<string>();
    for (const rel of paths) {
      if (!safeRelative(rel)) continue;
      const abs = resolve(root, rel);
      if (!abs.startsWith(root + sep)) continue;
      try {
        const info = await lstat(abs);
        if (info.isDirectory()) continue;
        await rm(abs, { force: true });
        parents.add(dirname(abs));
      } catch {
        // already gone
      }
    }
    // Directories that only held deleted files are removed too (never the workspace itself)
    for (const dir of [...parents].sort((a, b) => b.length - a.length)) {
      let current = dir;
      while (current.startsWith(root + sep)) {
        try {
          if ((await readdir(current)).length > 0) break;
          await rmdir(current);
        } catch {
          break;
        }
        current = dirname(current);
      }
    }
  }

  private hashOf(workspacePath: string): string {
    return createHash('sha1')
      .update(pathKey(resolve(workspacePath)))
      .digest('hex');
  }

  private toInfo(row: SnapshotRow): SnapshotInfo {
    return {
      id: row.id,
      agentId: row.agentId,
      turnId: row.turnId,
      ref: row.ref,
      createdAt: row.createdAt,
      fileCount: row.fileCount,
      warning: row.warning,
      restorable: row.ref !== '',
    };
  }

  private notify(agentId: string): void {
    this.options.onChanged?.({ agentId, snapshots: this.listSnapshots(agentId) });
  }

  private findTarget(
    agentId: string,
    turnId: string,
  ):
    | { ok: true; workspace: string; shadow: string; row: SnapshotRow }
    | { ok: false; error: string } {
    const agent = this.options.getAgent(agentId);
    if (!agent) return { ok: false, error: 'Unknown agent.' };
    const workspace = resolve(agent.workspacePath);
    const row = getSnapshotRow(this.options.db, agentId, turnId, this.hashOf(workspace));
    if (!row) return { ok: false, error: 'There is no snapshot for that turn in this folder.' };
    if (row.ref === '') {
      return { ok: false, error: row.warning ?? 'No snapshot was saved for that turn.' };
    }
    return { ok: true, workspace, shadow: this.shadowDirFor(workspace), row };
  }

  private async requireCommit(shadow: string, ref: string): Promise<void> {
    const result = await this.git(shadow, undefined, [
      'rev-parse',
      '--verify',
      '--quiet',
      `${ref}^{commit}`,
    ]);
    if (result.code !== 0) throw new Error('The snapshot is no longer in the snapshot store.');
  }

  private git(
    shadow: string,
    workspace: string | undefined,
    args: string[],
    extra: Partial<GitOptions> = {},
  ): Promise<GitResult> {
    return runGit(args, {
      gitDir: shadow,
      ...(workspace !== undefined ? { workTree: workspace, cwd: workspace } : { cwd: shadow }),
      ...extra,
    });
  }

  private withLock<T>(shadow: string, fn: () => Promise<T>): Promise<T> {
    const previous = this.locks.get(shadow) ?? Promise.resolve();
    const run = previous.then(fn, fn);
    const tail = run.catch(() => undefined);
    this.locks.set(shadow, tail);
    void tail.then(() => {
      if (this.locks.get(shadow) === tail) this.locks.delete(shadow);
    });
    return run;
  }

  private async ensureShadow(shadow: string): Promise<void> {
    const marker = join(shadow, 'crew-ready');
    // "Clean up now" can remove the repository of a folder nobody used for a while
    if (this.ready.has(shadow) && existsSync(marker)) return;
    this.ready.delete(shadow);
    if (!existsSync(marker)) {
      mkdirSync(dirname(shadow), { recursive: true });
      const init = await runGit(['init', '--quiet', '--bare', shadow], {
        cwd: dirname(shadow),
        timeoutMs: 60_000,
      });
      if (init.code !== 0) throw failure('init', init);
      appendFileSync(join(shadow, 'config'), SHADOW_CONFIG);
      mkdirSync(join(shadow, 'info'), { recursive: true });
      writeFileSync(join(shadow, 'info', 'attributes'), SHADOW_ATTRIBUTES);
      writeFileSync(marker, 'ok\n');
    }
    this.ready.add(shadow);
  }

  private async writeExcludes(
    workspace: string,
    shadow: string,
    signal: AbortSignal | undefined,
  ): Promise<void> {
    const lines = ['# written by Crew before every snapshot', ...DEFAULT_EXCLUDES];
    if (await isRepo(workspace)) {
      const ignored = await runGit(
        ['ls-files', '-z', '-o', '-i', '--exclude-standard', '--directory'],
        { cwd: workspace, signal, timeoutMs: 60_000 },
      );
      if (ignored.code === 0) {
        for (const path of ignored.stdout.split('\0'))
          if (path !== '') lines.push(excludeLine(path));
      }
    }
    await writeFile(join(shadow, 'info', 'exclude'), `${lines.join('\n')}\n`);
  }
}
