import type { CliStatus } from './state';

export interface AppInfo {
  name: string;
  version: string;
  packaged: boolean;
  platform: string;
  arch: string;
  electron: string;
  chrome: string;
  node: string;
  paths: {
    /** The program that is running (Crew.exe) */
    exe: string;
    /** Settings, the database, agent workspaces, voice files */
    userData: string;
    logs: string;
    crashDumps: string;
    // The assets folder that crew-asset:// serves.
    assets: string;
  };
  cli: CliStatus | null;
  // one line for the CLI status, ready to show.
  cliSummary: string;
  /** True when the previous run of Crew ended without a clean exit (a crash, a kill, a power cut) */
  previousSessionEndedUnexpectedly: boolean;
  storeEdition: boolean;
}

/** "Claude Code 2.1.325, logged in (claude.ai)", "Claude Code not found", .. */
export function summarizeCli(status: CliStatus | null): string {
  if (!status) return 'Claude Code: not checked yet';
  if (!status.installed) return 'Claude Code: not found';
  const version = status.version ? ` ${status.version}` : '';
  if (!status.loggedIn) return `Claude Code${version}: installed, not logged in`;
  const method = status.authMethod ? ` (${status.authMethod})` : '';
  return `Claude Code${version}: installed, logged in${method}`;
}
