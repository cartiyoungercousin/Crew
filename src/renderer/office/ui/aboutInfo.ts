import type { AppInfo } from '@shared/appInfo';
import { RELEASE_TAG } from '@shared/feedback';
import type { CliStatus } from '@shared/state';

// one line of src/renderer/shared/credits.json.
export interface CreditEntry {
  name: string;
  author: string;
  license: string;
  licenseName: string;
  sourceUrl: string;
  count: number;
  required: boolean;
  credit: string;
}

export function sortCredits(credits: readonly CreditEntry[]): CreditEntry[] {
  return [...credits].sort(
    (a, b) => Number(b.required) - Number(a.required) || a.name.localeCompare(b.name),
  );
}

/** "Claude Code 2.1.325", or why there is none */
export function cliVersionText(cli: CliStatus | null): string {
  if (!cli) return 'Not checked yet';
  if (!cli.installed) return 'Not installed';
  return cli.version ? cli.version : 'Installed';
}

export interface AboutRow {
  label: string;
  value: string;
}

// the version rows of the About window.
export function aboutRows(info: AppInfo): AboutRow[] {
  return [
    { label: 'Crew', value: `${info.version} ${RELEASE_TAG}` },
    { label: 'Claude Code', value: cliVersionText(info.cli) },
    { label: 'Electron', value: info.electron },
    { label: 'Chrome', value: info.chrome },
    { label: 'Node', value: info.node },
  ].filter((row) => row.value !== '');
}

// The privacy paragraph, with the live count of AI calls the app made on its own.
export function privacyText(appInitiatedCalls: number): string {
  const calls = `Crew has made ${appInitiatedCalls} AI call${appInitiatedCalls === 1 ? '' : 's'} of its own since it opened`;
  return (
    `${calls}. Agents run only when you send a message or when a workflow you armed starts, always through the Claude Code already on this computer. ` +
    'Spoken updates and voice input run on this computer and logs stay in the logs folder. Crew never sends file contents, diffs or keys anywhere.'
  );
}

// A file inside a folder, using the folder's own kind of slash.
export function joinPath(dir: string, name: string): string {
  const backslash = String.fromCharCode(92);
  const slash = dir.includes(backslash) && !dir.includes('/') ? backslash : '/';
  return dir.endsWith('/') || dir.endsWith(backslash) ? `${dir}${name}` : `${dir}${slash}${name}`;
}

export function dataLocations(info: AppInfo): {
  dataFolder: string;
  database: string;
  logs: string;
} {
  return {
    dataFolder: info.paths.userData,
    database: joinPath(info.paths.userData, 'crew.db'),
    logs: info.paths.logs,
  };
}
