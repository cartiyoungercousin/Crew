import { comparablePath, isDisallowedWorkspace, pathSegments } from './paths';
import type { UnclaimedFolder } from './rooms';

export const MAX_NEW_CHAT_CHIPS = 3;

export const MAX_REMOVED_FOLDERS = 100;

export interface NewChatChips {
  chips: UnclaimedFolder[];
  // Folders that did not fit (the "+N").
  more: number;
}

/** The folders that get a chip: unclaimed and not dismissed */
export function newChatChips(
  unclaimed: readonly UnclaimedFolder[],
  max: number = MAX_NEW_CHAT_CHIPS,
): NewChatChips {
  const live = unclaimed.filter((f) => !f.dismissed);
  const cap = Math.max(0, max);
  return { chips: live.slice(0, cap), more: Math.max(0, live.length - cap) };
}

export function chipLabel(folder: Pick<UnclaimedFolder, 'name' | 'agentIds'>): string {
  const n = folder.agentIds.length;
  return `${folder.name} · ${n} ${n === 1 ? 'chat' : 'chats'}`;
}

export function arrivedKeys(
  seen: ReadonlySet<string>,
  current: readonly Pick<UnclaimedFolder, 'key'>[],
): string[] {
  return current.map((f) => f.key).filter((k) => !seen.has(k));
}

export interface AutoConnectContext {
  home: string;
  tmpdirs: readonly (string | undefined | null)[];
  userData: string;
  /** The OS application-data folder, when known */
  appData?: string | null;
  removed: readonly string[];
  dismissed: readonly string[];
}

export function isScratchOrSystemFolder(
  folder: string,
  ctx: Pick<AutoConnectContext, 'home' | 'tmpdirs' | 'userData' | 'appData'>,
): boolean {
  const target = comparablePath(folder);
  if (target === '' || pathSegments(target).length <= 1) return true; // a root or a bare drive
  const home = comparablePath(ctx.home);
  if (home !== '' && target === home) return true;
  if (pathSegments(target).includes('appdata')) return true;
  if (home !== '' && (target === `${home}/.claude` || target.startsWith(`${home}/.claude/`))) {
    return true;
  }
  const appData = ctx.appData ? comparablePath(ctx.appData) : '';
  if (appData !== '' && (target === appData || target.startsWith(`${appData}/`))) return true;
  return isDisallowedWorkspace(folder, { tmpdir: ctx.tmpdirs, userData: ctx.userData });
}

export function canAutoConnect(folder: string, ctx: AutoConnectContext): boolean {
  if (isScratchOrSystemFolder(folder, ctx)) return false;
  const key = comparablePath(folder);
  if (ctx.removed.some((f) => comparablePath(f) === key)) return false;
  if (ctx.dismissed.some((f) => comparablePath(f) === key)) return false;
  return true;
}

export function autoConnectFolders(
  unclaimedCwds: readonly string[],
  ctx: AutoConnectContext,
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const cwd of unclaimedCwds) {
    const key = comparablePath(cwd);
    if (key === '' || seen.has(key)) continue;
    seen.add(key);
    if (canAutoConnect(cwd, ctx)) out.push(cwd);
  }
  return out;
}

// The removed-folders setting after a room for `folder` was removed: no duplicates, newest last,
// capped.
export function withRemovedFolder(removed: readonly string[], folder: string): string[] {
  const key = comparablePath(folder);
  return [...removed.filter((f) => comparablePath(f) !== key), folder].slice(-MAX_REMOVED_FOLDERS);
}

export const CLOUD_HINT =
  'Chats that run in the cloud do not leave files on this computer, so Crew cannot show them. Run the chat locally to see it here.';
