// The diagnostics block of a feedback report

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AppInfo } from '@shared/appInfo';
import { RELEASE_TAG } from '@shared/feedback';
import { redact } from '../logging/redact';
import { redactPaths, type PathRoot } from './redactPaths';

const LOG_FILE = /^crew-(\d{4}-\d{2}-\d{2})(\.1)?\.log$/;

/** Oldest first */
export function sortLogFiles(names: readonly string[]): string[] {
  const keyed = names.flatMap((name) => {
    const match = LOG_FILE.exec(name);
    return match ? [{ name, key: `${match[1]}${match[2] ? '0' : '1'}` }] : [];
  });
  return keyed.sort((a, b) => a.key.localeCompare(b.key)).map((k) => k.name);
}

/** the newest `count` non-empty lines of the log files in `dir`, oldest first */
export function readRecentLogLines(dir: string, count: number): string[] {
  let files: string[];
  try {
    files = sortLogFiles(readdirSync(dir));
  } catch {
    return [];
  }
  const collected: string[] = [];
  for (let i = files.length - 1; i >= 0 && collected.length < count; i--) {
    let text: string;
    try {
      text = readFileSync(join(dir, files[i]!), 'utf8');
    } catch {
      continue;
    }
    const lines = text.split(/\r?\n/).filter((line) => line.trim() !== '');
    collected.unshift(...lines.slice(-(count - collected.length)));
  }
  return collected.slice(-count);
}

export interface DiagnosticsInput {
  info: AppInfo;
  osLine: string;
  logLines: readonly string[];
  roots: readonly PathRoot[];
}

export function pathRoots(info: AppInfo, homeDir: string, installDir: string): PathRoot[] {
  const roots: PathRoot[] = [];
  const add = (path: string | undefined, label: string) => {
    if (path && path.trim() !== '') roots.push({ path, label });
  };
  add(info.paths.userData, '<data folder>');
  add(installDir, '<Crew folder>');
  add(homeDir, '~');
  return roots;
}

export function cleanLine(line: string, roots: readonly PathRoot[]): string {
  return redactPaths(redact(line), roots);
}

export function buildDiagnostics(input: DiagnosticsInput): string {
  const { info } = input;
  const head = [
    `Crew ${info.version} ${RELEASE_TAG} (${info.packaged ? 'installed build' : 'run from source'})`,
    `${input.osLine}, ${info.arch}`,
    `Electron ${info.electron}, Chrome ${info.chrome}, Node ${info.node}`,
    info.cliSummary,
    `Last session ended unexpectedly: ${info.previousSessionEndedUnexpectedly ? 'yes' : 'no'}`,
  ];
  const logs =
    input.logLines.length === 0
      ? ['(no log lines yet)']
      : input.logLines.map((line) => cleanLine(line, input.roots));
  return [
    ...head.map((line) => cleanLine(line, input.roots)),
    '',
    `Newest ${input.logLines.length} log line${input.logLines.length === 1 ? '' : 's'} (folder names and secrets removed):`,
    ...logs,
  ].join('\n');
}

/** The text of the saved file: the person's words, then (when chosen) the diagnostics */
export function buildReport(message: string, diagnostics: string | null, when: Date): string {
  const parts = [
    'Crew feedback',
    '=============',
    `Saved: ${when.toISOString()}`,
    '',
    'What happened',
    '-------------',
    message.trim() === '' ? '(nothing written)' : message.trim(),
    '',
  ];
  if (diagnostics !== null) parts.push('Diagnostics', '-----------', diagnostics.trim(), '');
  return `${parts.join('\r\n')}`.replace(/\r?\n/g, '\r\n');
}

export function feedbackFileName(when: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    `crew-feedback-${when.getFullYear()}${pad(when.getMonth() + 1)}${pad(when.getDate())}` +
    `-${pad(when.getHours())}${pad(when.getMinutes())}${pad(when.getSeconds())}.zip`
  );
}
