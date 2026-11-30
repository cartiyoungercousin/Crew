// What Settings > Storage shows and what "Clean up now" reports

export type StoragePartId =
  'snapshots' | 'database' | 'logs' | 'caches' | 'workspaces' | 'worktrees' | 'other';

export interface StoragePart {
  id: StoragePartId;
  label: string;
  bytes: number;
}

/** An agent workspace folder (<userData>/workspaces/<name>) that no agent or room points at */
export interface OrphanWorkspace {
  name: string;
  path: string;
  bytes: number;
  // Crew removes it on "Clean up now" (it is empty, or a clean repository with nothing unpushed).
  removable: boolean;
  reason: string;
}

export interface OrphanWorktree {
  path: string;
  repo: string;
  branch: string | null;
  bytes: number;
  locked: boolean;
}

export interface StorageUsage {
  userData: string;
  totalBytes: number;
  parts: StoragePart[];
  orphanWorkspaces: OrphanWorkspace[];
  orphanWorktrees: OrphanWorktree[];
  /** Undo snapshot repositories of workspaces that are gone (reclaimed by "Clean up now") */
  orphanShadows: { count: number; bytes: number };
}

export interface CleanupReport {
  // Bytes freed in total (best effort: measured before and after).
  freedBytes: number;
  shadowsCompacted: number;
  shadowsSkippedBusy: number;
  orphanShadowsRemoved: number;
  workspacesRemoved: number;
  workspacesKept: string[];
  errors: string[];
}

export type StorageFolderKey = 'userData' | 'snapshots' | 'workspaces';
export const STORAGE_FOLDER_KEYS: readonly StorageFolderKey[] = [
  'userData',
  'snapshots',
  'workspaces',
];

export const isStorageFolderKey = (value: unknown): value is StorageFolderKey =>
  typeof value === 'string' && (STORAGE_FOLDER_KEYS as readonly string[]).includes(value);

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  const text = unit === 0 || value >= 100 ? Math.round(value).toString() : value.toFixed(1);
  return `${text} ${units[unit]}`;
}
