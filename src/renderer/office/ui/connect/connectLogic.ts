import { toggleDismissedFolder } from '@shared/rooms';
import { comparablePath } from '@shared/paths';
import type { DiscoveryMode } from '@shared/external';
import type { OpenFolderAsRoomResult } from '@shared/ipc';

export interface ConnectDeps {
  // The same call "Open existing folder" makes: a room for the folder (the same room again when it
  // has one)
  openFolderAsRoom(folder: string): Promise<OpenFolderAsRoomResult>;
  dismissedFolders(): readonly string[];
  setDismissedFolders(folders: string[]): Promise<unknown>;
  discoveryMode(): DiscoveryMode;
  setDiscoveryMode(mode: DiscoveryMode): Promise<unknown>;
}

export interface ConnectResult {
  roomIds: string[];
  connected: string[];
  failed: { folder: string; error: string }[];
}

export async function connectFolders(
  deps: ConnectDeps,
  folders: readonly string[],
): Promise<ConnectResult> {
  const result: ConnectResult = { roomIds: [], connected: [], failed: [] };
  const seen = new Set<string>();
  for (const folder of folders) {
    const key = comparablePath(folder);
    if (seen.has(key)) continue;
    seen.add(key);
    try {
      const opened = await deps.openFolderAsRoom(folder);
      if (opened.ok) {
        result.roomIds.push(opened.room.id);
        result.connected.push(folder);
      } else result.failed.push({ folder, error: opened.error });
    } catch (e) {
      result.failed.push({ folder, error: e instanceof Error ? e.message : String(e) });
    }
  }
  if (result.connected.length > 0) {
    let dismissed = [...deps.dismissedFolders()];
    for (const folder of result.connected)
      dismissed = toggleDismissedFolder(dismissed, folder, true);
    await deps.setDismissedFolders(dismissed);
    if (deps.discoveryMode() !== 'on') await deps.setDiscoveryMode('on');
  }
  return result;
}

// The sentence under the button after some folders failed.
export function failureLine(failed: readonly { folder: string; error: string }[]): string | null {
  if (failed.length === 0) return null;
  const first = failed[0]!;
  return failed.length === 1
    ? first.error
    : `${failed.length} folders could not be added. ${first.error}`;
}

export function connectedLine(names: readonly string[]): string {
  if (names.length === 0) return 'Nothing was connected.';
  if (names.length === 1) return `${names[0]} is connected.`;
  return `${names.length} projects are connected.`;
}

export function nothingFoundLine(reason: 'none' | 'off' | 'missing'): string {
  if (reason === 'missing')
    return 'No Claude Code sessions on this computer yet. Use Claude Code in the Claude app or a terminal and they show up here, or open a folder below.';
  return reason === 'off'
    ? 'Looking for sessions is switched off in Settings. Open a folder below.'
    : 'No sessions found yet. Crew shows Claude Code sessions run on this computer, for example started in a terminal or the Claude app here. Open a folder below to start.';
}

/** The line over the setup steps: why Crew asks for them first */
export const SETUP_WHY_LINE =
  'To start new agents from Crew, install the Claude Code command line tool and sign in. Sessions from the Claude app and your terminal show without it.';
export const SETUP_DONE_LINE = 'Claude Code found and signed in.';

export const HOOKS_BEFORE = 'Approvals from these sessions can come to Crew after you ';
export const HOOKS_LINK = 'set up hooks';
export const HOOKS_AFTER = ' (optional).';
export const HOOKS_LINE = HOOKS_BEFORE + HOOKS_LINK + HOOKS_AFTER;
export const PRIVACY_LINE =
  'Crew read your local session list to find these. Nothing leaves your computer.';
// Under "Found on this computer" while sessions are shown by themselves (the setting is on
export const AUTO_LINE =
  'Sessions you open in the Claude app or a terminal show up in Crew by themselves. Crew only reads their files on this computer; you can turn this off in Settings, under Terminal sessions.';
export const CLOUD_LINE =
  'Agents that run in the cloud (Claude Code on the web, Codex cloud) don’t leave files on your computer, so Crew can’t show them yet.';
