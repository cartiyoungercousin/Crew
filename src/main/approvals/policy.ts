// the approval policy: given a tool request from the Claude Code CLI, decide what Crew does with it

import { posix, win32, type PlatformPath } from 'node:path';
import type { ToolKind } from '@shared/events';
import { toolKind } from '../agents/cli/streamParser';

export type PolicyDecision = 'auto_allow' | 'ask' | 'auto_deny';

export interface Classification {
  decision: PolicyDecision;
  // the rule "Always allow" stores, or null when it must not be offered.
  alwaysAllowKey: string | null;
  kind: ToolKind;
  /** The exact command, file path, URL or description shown to the user */
  target: string;
  reason?: string;
}

const LONG_COMMAND = 4000;
const MAX_SCANNED = 12_000;

function pathApi(workspace: string): PlatformPath {
  return /^[A-Za-z]:|^\\\\/.test(workspace) ? win32 : posix;
}

function isUnresolvable(path: string): boolean {
  return path.includes('\0') || /^~/.test(path) || /[%$]/.test(path);
}

export function isInsideWorkspace(path: string, workspace: string): boolean {
  if (path === '' || isUnresolvable(path)) return false;
  const api = pathApi(workspace);
  const windows = api === win32;
  const root = api.resolve(workspace);
  const target = api.resolve(root, path);
  const fold = (p: string) => (windows ? p.toLowerCase() : p);
  const relative = api.relative(fold(root), fold(target));
  if (relative === '') return true;
  if (relative === '..' || relative.startsWith('..' + api.sep)) return false;
  // On Windows a path on another drive makes relative() return an absolute path
  return !api.isAbsolute(relative);
}

const PROTECTED_NAME = String.raw`(?:\.(?:git|claude)[. ]*|(?:git|claude)~\d+)`;
/** Files and folders in a project that say what other programs run on their own */
const RUNS_BY_ITSELF =
  /(^|[\\/])(?:\.mcp\.json|\.vscode[\\/](?:tasks|launch|settings)\.json|\.husky[\\/].+|\.codex[\\/].+|\.envrc)[. ]*$/i;
const PROTECTED_SEGMENT = new RegExp(String.raw`(^|[\\/])${PROTECTED_NAME}([\\/]|$)`, 'i');

const asRecord = (v: unknown): Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
const str = (v: unknown): string | undefined => (typeof v === 'string' && v !== '' ? v : undefined);
const firstLine = (text: string) =>
  text
    .split(/\r?\n/)
    .find((l) => l.trim() !== '')
    ?.trim() ?? '';

function filePathOf(input: Record<string, unknown>): string | undefined {
  return str(input.file_path) ?? str(input.notebook_path) ?? str(input.path);
}

function readPathsOf(tool: string, input: Record<string, unknown>): string[] {
  const paths: string[] = [];
  const base = str(input.path);
  if (base !== undefined) paths.push(base);
  const file = str(input.file_path) ?? str(input.notebook_path);
  if (file !== undefined) paths.push(file);

  if (tool === 'Glob' || tool === 'Grep') {
    for (const key of ['pattern', 'glob']) {
      const pattern = str(input[key]);
      if (pattern === undefined) continue;
      // Only Glob's pattern is itself a path; Grep's pattern is a regex, but its `glob` is a path
      // glob.
      if (tool === 'Grep' && key === 'pattern') continue;
      const absolute = /^([A-Za-z]:|[\\/]|~)/.test(pattern);
      const climbs = /(^|[\\/])\.\.([\\/]|$)/.test(pattern);
      if (!absolute && !climbs) continue;
      // The literal part before the first wildcard is the folder being searched
      const wild = pattern.search(/[*?[{]/);
      const literal = wild >= 0 ? pattern.slice(0, wild) : pattern;
      const folder = literal.replace(/[\\/][^\\/]*$/, '') || literal;
      paths.push(absolute ? folder || pattern : joinRelative(base, folder));
    }
  }
  return paths;
}

function joinRelative(base: string | undefined, rest: string): string {
  return base === undefined ? rest : `${base.replace(/[\\/]+$/, '')}/${rest}`;
}

interface Danger {
  reason: string;
}

const WORD_START = String.raw`(?:^|[\s;&|(){}\x60'"=])\\?`;
const WORD_END = String.raw`(?=$|[\s;&|(){}\x60'"])`;
const PROGRAM_EXT = String.raw`(?:\.(?:exe|cmd|bat|com))?`;
const word = (alternatives: string) =>
  new RegExp(`${WORD_START}(?:${alternatives})${PROGRAM_EXT}${WORD_END}`, 'i');
const prog = (alternatives: string) => `${WORD_START}(?:${alternatives})${PROGRAM_EXT}["']?`;

// Options (some with a value, like `git -C dir` or `npm --prefix dir`) between a program and its
// subcommand.
const FLAGS = String.raw`(?:\s+-\S+(?:\s+[^\s;&|-]\S*)?)*`;

/** Git settings that make git run a program (or rename a command into one) */
const GIT_PROGRAM_KEYS = String.raw`(?:alias\.|core\.(?:fsmonitor|hookspath|sshcommand|gitproxy|alternaterefscommand|pager|editor|askpass)|credential\.|diff\.|difftool\.|mergetool\.|filter\.|lfs\.|gpg\.|pager\.|include\.|includeif\.|sequence\.editor|merge\.\S*driver|remote\.\S*\.(?:uploadpack|receivepack|vcs)|uploadpack\.|url\.)`;

const DANGER_PATTERNS: { re: RegExp; reason: string }[] = [
  {
    re: word('rm|rmdir|del|erase|rd|remove-item|ri|unlink|shred|rimraf|clear-content'),
    reason: 'Deletes files',
  },
  {
    // .NET calls that delete (`[IO.File]::Delete("a")`, `(Get-Item a).Delete()`, `$file.Delete()`)
    re: /(?:\]\s*::|(?:\)|\$[\w:]+)\s*\.)\s*delete\w*\s*\(/i,
    reason: 'Deletes files',
  },
  {
    re: new RegExp(`${prog('git')}${FLAGS}\\s+(?:clean|rm)${WORD_END}`, 'i'),
    reason: 'Deletes files (git)',
  },
  {
    // `git checkout .`, `git checkout -- a`, `git checkout main -- a`, `git checkout -f`
    re: new RegExp(
      `${prog('git')}${FLAGS}\\s+(?:reset\\s+--hard|restore${WORD_END}|checkout(?:\\s+[^\\s;&|]+)*?\\s+(?:--|-f|--force|\\*|\\.(?:[\\\\/]\\S*)?)(?=$|[\\s;&|)])|switch(?:\\s+[^\\s;&|]+)*?\\s+(?:-f|--force|--discard-changes)${WORD_END})`,
      'i',
    ),
    reason: 'Discards changes (git)',
  },
  {
    re: new RegExp(
      `${prog('git')}${FLAGS}\\s+(?:stash\\s+(?:drop|clear)|branch(?:\\s+[^\\s;&|]+)*?\\s+(?:-d|-D|--delete)|tag(?:\\s+[^\\s;&|]+)*?\\s+(?:-d|--delete))${WORD_END}`,
      'i',
    ),
    reason: 'Throws work away (git)',
  },
  {
    re: new RegExp(
      `${prog('git')}${FLAGS}\\s+config${WORD_END}[^;&|\\n]*?\\s${GIT_PROGRAM_KEYS}`,
      'i',
    ),
    reason: 'Changes what git runs (git config)',
  },
  {
    re: new RegExp(`${prog('git')}(?:\\s+[^\\s;&|]+)*?\\s+-c\\s*["']?${GIT_PROGRAM_KEYS}`, 'i'),
    reason: 'Changes what git runs (git -c)',
  },
  { re: /\s-delete(?=$|\s)/i, reason: 'Deletes files' },
  {
    re: new RegExp(`${prog('git')}${FLAGS}\\s+push${WORD_END}`, 'i'),
    reason: 'Pushes to a remote (git push)',
  },
  {
    re: new RegExp(
      `${prog('npm|pnpm|yarn|bun')}${FLAGS}\\s+(?:install|i|add|ci|install-test|it|update|upgrade|up)${WORD_END}`,
      'i',
    ),
    reason: 'Installs packages',
  },
  {
    re: new RegExp(`(?:^|[;&|]\\s*)yarn\\s*(?:$|[;&|])`, 'i'),
    reason: 'Installs packages (yarn)',
  },
  {
    re: new RegExp(`${prog('pip3?|pipx')}${FLAGS}\\s+(?:install|download)${WORD_END}`, 'i'),
    reason: 'Installs packages',
  },
  { re: /\bpip3?\s+install\b|-m\s+pip\s+install\b/i, reason: 'Installs packages' },
  {
    re: new RegExp(`${prog('cargo|gem|go')}${FLAGS}\\s+install${WORD_END}`, 'i'),
    reason: 'Installs packages',
  },
  {
    // the other package managers: Python (uv, poetry, pdm, pipenv, conda), Ruby, PHP, Go, Rust,
    // .NET
    re: new RegExp(
      `${prog('uv|poetry|pdm|pipenv|conda|mamba|micromamba|bundle|composer')}${FLAGS}\\s+(?:add|install|update|upgrade|require|remove|uninstall|sync|lock|create|self|tool|python|pip)${WORD_END}|${prog('cargo')}${FLAGS}\\s+(?:add|update|fetch)${WORD_END}|${prog('go')}${FLAGS}\\s+(?:get|mod\\s+download)${WORD_END}|${prog('dotnet')}${FLAGS}\\s+(?:add|restore|tool\\s+install)${WORD_END}`,
      'i',
    ),
    reason: 'Installs packages',
  },
  {
    re: new RegExp(
      `${prog('winget|choco|scoop|brew|apt|apt-get|dnf|yum|pacman|snap')}${FLAGS}\\s+(?:install|upgrade|add)${WORD_END}`,
      'i',
    ),
    reason: 'Installs software',
  },
  {
    re: word('npx|bunx|pnpx|uvx|dlx'),
    reason: 'Downloads and runs a package',
  },
  {
    // `npm x evil`, `npm exec evil`, `npm create vite`, `npm init vite`: all fetch a package and
    // run it
    re: new RegExp(
      `${prog('npm|pnpm|yarn|bun')}${FLAGS}\\s+(?:(?:x|exec|create|dlx)${WORD_END}|init\\s+[^-\\s;&|])`,
      'i',
    ),
    reason: 'Runs a package from the registry',
  },
  {
    // sends something out of the machine under the user's name
    re: new RegExp(
      `${prog('npm|pnpm|yarn|bun|cargo|gem|docker|podman|dotnet|poetry|pdm|flit|uv|lerna|changeset|changesets|twine|vsce|ovsx')}${FLAGS}\\s+(?:(?:nuget|compose)\\s+)?(?:publish|unpublish|deprecate|dist-tag|owner|access|token|login|logout|adduser|upload|yank|push)${WORD_END}`,
      'i',
    ),
    reason: 'Publishes or signs in somewhere',
  },
  {
    re: word(
      'curl|wget|invoke-webrequest|iwr|invoke-restmethod|irm|ssh|scp|sftp|ftp|rsync|telnet|nc|ncat|netcat|certutil|bitsadmin|start-bitstransfer|test-netconnection|ping|whois|traceroute|tracert|tracepath|mtr|nmap',
    ),
    reason: 'Uses the network',
  },
  {
    re: new RegExp(
      `${prog('git')}${FLAGS}\\s+(?:clone|fetch|pull|remote\\s+add|submodule)${WORD_END}`,
      'i',
    ),
    reason: 'Uses the network (git)',
  },
  {
    // git running a command for every commit it goes through
    re: new RegExp(
      `${prog('git')}${FLAGS}\\s+(?:rebase(?:\\s+[^\\s;&|]+)*?\\s+(?:--exec|-x)(?=$|[\\s=])|bisect\\s+run${WORD_END}|filter-branch${WORD_END})`,
      'i',
    ),
    reason: 'Makes git run a command',
  },
  {
    re: new RegExp(
      `${prog('docker|podman')}${FLAGS}\\s+(?:run|exec|compose\\s+(?:run|exec|up))${WORD_END}`,
      'i',
    ),
    reason: 'Starts a container',
  },
  {
    re: word('mshta|msiexec|regsvr32|rundll32|wscript|cscript|schtasks|crontab|setx'),
    reason: 'Changes the computer or starts a system program',
  },
  {
    re: new RegExp(`${prog('reg')}\\s+(?:add|delete|import|copy|restore|load)${WORD_END}`, 'i'),
    reason: 'Changes the Windows registry',
  },
  {
    re: word('start-process|saps|invoke-command|icm'),
    reason: 'Starts another program',
  },
  {
    re: /net\.webclient|downloadfile|downloadstring|httpclient|webrequest\]|https?:\/\//i,
    reason: 'Uses the network',
  },
  {
    re: word('iex|invoke-expression'),
    reason: 'Runs text as code',
  },
  {
    re: /(?:^|\s)-(?:enc|encodedcommand|ec)(?=$|\s)/i,
    reason: 'Runs an encoded command',
  },
  {
    re: /(?:^|[\s;&|(])(?:bash|sh|zsh|cmd|cmd\.exe|powershell|powershell\.exe|pwsh|pwsh\.exe)(?:\s+\S+)*?\s+(?:-[a-z]*c|\/c|\/k|-e|-en\w*|-com\w*)(?=$|\s)/i,
    reason: 'Runs a nested shell command',
  },
  {
    re: /(?:^|[\s;&|(])(?:python[\d.]*|py|node|nodejs|deno|ruby|perl|php)(?:\s+--?\S+)*?\s+(?:-[a-z]*[ce]|-p|--(?:eval|print))(?=$|\s)/i,
    reason: 'Runs inline code',
  },
  {
    re: /(?:^|[\s;&|(])(?:xargs|eval|exec|source)(?=$|\s)/i,
    reason: 'Runs commands built from other text',
  },
  {
    re: word('diskpart|mkfs|regedit|schtasks|crontab|chown|icacls|takeown|setx|sudo|runas'),
    reason: 'Changes system settings',
  },
  {
    // `echo x > .git/config`, `sed -i s/a/b/ .claude/settings.json`
    re: new RegExp(
      String.raw`>\s*["']?(?:[^\s;&|<>"']*[\\/])?${PROTECTED_NAME}[\\/]|${WORD_START}(?:tee|sed\s+-\S*i\S*|cp|mv|ln|install|copy|move|xcopy|robocopy|copy-item|move-item|cpi|mi|set-content|add-content|out-file|new-item|ni)${WORD_END}[^;&|\n]*?[\s"'\\/]${PROTECTED_NAME}[\\/]`,
      'i',
    ),
    reason: 'Writes in a repository or tool settings folder (.git / .claude)',
  },
];

function plainWords(tool: string, command: string): string {
  const joined =
    tool === 'PowerShell'
      ? command.replace(/\x60\r?\n?/g, '')
      : command.replace(/\\(?:\r?\n|(?=\w))/g, '');
  return joined.replace(/["']/g, '');
}

const WS_TOKEN = '\u0001WS\u0001';

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** the workspace path in both slash styles, as one regex (case-insensitive on Windows) */
function workspaceRegex(workspace: string, windows: boolean): RegExp {
  const trimmed = workspace.replace(/[\\/]+$/, '');
  const pattern = escapeRegExp(trimmed).replace(/(?:\\\\|\/)/g, '[\\\\/]');
  return new RegExp(`${pattern}(?=$|[\\\\/\\s"'|;&<>)])`, windows ? 'gi' : 'g');
}

const SAFE_DEVICE_PATHS = new Set(['/dev/null', '/dev/stdout', '/dev/stderr', '/dev/stdin']);

function outsideWorkspaceReason(command: string, workspace: string): string | null {
  const api = pathApi(workspace);
  const windows = api === win32;
  const text = command
    .replace(workspaceRegex(workspace, windows), WS_TOKEN)
    .replace(/\bhttps?:\/\/\S+/gi, '');

  if (
    /(?:^|[\s"'=:(])(?:~(?=$|[\\/\s"'])|\$HOME\b|\$\{HOME\}|\$env:|%[A-Za-z_][A-Za-z0-9_]*%)/i.test(
      text,
    )
  ) {
    return 'Refers to the home folder or an environment path outside the workspace';
  }
  // drive paths, UNC paths
  if (/(?:^|[^A-Za-z0-9])[A-Za-z]:[\\/]/.test(text) || /(?:^|[\s"'=(])\\\\[^\s\\]/.test(text)) {
    return 'Refers to a path outside the workspace';
  }
  // POSIX absolute paths: skip URL paths ("https://x/y"), flags like "/c" and "/dev/null"
  const posixPath = /(?:^|[\s"'=:(<>|;&])(\/[^\s"'|;&<>()]*)/g;
  for (const match of text.matchAll(posixPath)) {
    const candidate = match[1] ?? '';
    if (SAFE_DEVICE_PATHS.has(candidate)) continue;
    if (candidate.includes(WS_TOKEN)) continue;
    // "/c", "/q", "/s" are Windows switches, not folders.
    if (windows && /^\/[A-Za-z?]$/.test(candidate)) continue;
    // On a Windows workspace a "/x/y" path has no home inside it.
    return 'Refers to a path outside the workspace';
  }
  // ".." climbing: fine if it stays inside once resolved
  for (const match of text.matchAll(
    /(?:^|[\s"'=(<>|;&])((?:[^\s"'|;&<>()]*[\\/])?\.\.(?:[\\/][^\s"'|;&<>()]*)?)(?=$|[\s"'|;&<>)])/g,
  )) {
    const candidate = match[1] ?? '';
    if (candidate.includes(WS_TOKEN)) {
      // "<WS>/../x": resolve against the real workspace.
      const resolved = candidate.split(WS_TOKEN).join(workspace);
      if (!isInsideWorkspace(resolved, workspace)) return 'Climbs out of the workspace with ..';
      continue;
    }
    if (!isInsideWorkspace(candidate, workspace)) return 'Climbs out of the workspace with ..';
  }
  return null;
}

export interface ClassifyContext {
  hasLocalBin?: (name: string) => boolean;
}

const DOWNLOADS_PACKAGE = 'Downloads and runs a package';
const OTHER_PACKAGE_RUNNERS = word('bunx|pnpx|uvx|dlx');
// npx options that never fetch anything; any other option (-y, --package, -c, ...) keeps the card.
const NPX_QUIET_FLAGS = new Set(['--no-install', '--no', '--offline', '--quiet', '-q']);

/**
 * True when every `npx` in the command runs a program already installed in the project (`npx eslint`, `npx tsc`): nothing is
 * downloaded, so it is an everyday command, not a package download. Anything unusual (a version, a path, a scope, a download
 * flag, an npx inside quotes or backticks the scan cannot see, another package runner) keeps the danger.
 */
function npxRunsOnlyLocalBins(command: string, hasLocalBin: (name: string) => boolean): boolean {
  if (OTHER_PACKAGE_RUNNERS.test(command)) return false;
  const expected = (command.match(new RegExp(word('npx').source, 'gi')) ?? []).length;
  let seen = 0;
  for (const segment of command.split(/[;&|\n()]+/)) {
    const tokens = segment.trim().split(/\s+/);
    for (let i = 0; i < tokens.length; i++) {
      if (tokens[i]!.toLowerCase() !== 'npx') continue;
      seen++;
      let j = i + 1;
      while (j < tokens.length && tokens[j]!.startsWith('-')) {
        if (!NPX_QUIET_FLAGS.has(tokens[j]!.toLowerCase())) return false;
        j++;
      }
      const name = tokens[j];
      if (!name || !/^[a-z0-9][a-z0-9._-]*$/i.test(name) || !hasLocalBin(name)) return false;
    }
  }
  return seen > 0 && seen === expected;
}

// The groups of `gh` Crew knows; a group it does not know (a user's alias can run anything) always
// asks
const GH_GROUPS = new Set([
  'pr',
  'issue',
  'repo',
  'run',
  'workflow',
  'release',
  'gist',
  'label',
  'secret',
  'variable',
  'cache',
  'codespace',
  'project',
  'org',
  'ruleset',
  'ssh-key',
  'gpg-key',
  'extension',
  'alias',
  'config',
  'attestation',
  'browse',
  'status',
  'search',
  'help',
  'completion',
  'version',
  'preview',
]);
const GH_READ_VERBS = new Set([
  'view',
  'list',
  'ls',
  'status',
  'diff',
  'checks',
  'watch',
  'get',
  'show',
]);
const COMMAND_PREFIXES = new Set([
  'env',
  'command',
  'builtin',
  'exec',
  'time',
  'nohup',
  'nice',
  '&',
  '.',
  '!',
  'then',
  'do',
  'else',
  'if',
  'while',
  'until',
]);

const unquote = (token: string) => token.replace(/^[\\'"]+|['"]+$/g, '');
const programName = (token: string) =>
  unquote(token)
    .replace(/^.*[\\/]/, '')
    .replace(/\.(?:exe|cmd|bat|com)$/i, '')
    .toLowerCase();

/** The words of each simple command in a chain (split on ; & | newline, parentheses and backticks) */
function simpleCommands(command: string): string[][] {
  return command
    .split(/[;&|\r\n()\x60]+/)
    .map((segment) =>
      segment
        .trim()
        .split(/\s+/)
        .filter((t) => t !== ''),
    )
    .filter((words) => words.length > 0);
}

function ghChanges(args: readonly string[]): boolean {
  let i = 0;
  // global options before the group: -R user/name, --repo user/name, --hostname host, then plain
  // flags
  while (i < args.length && args[i]!.startsWith('-')) {
    i += /^(?:-R|--repo|--hostname)$/.test(args[i]!) ? 2 : 1;
  }
  const group = args[i]?.toLowerCase();
  if (group === undefined) return false; // `gh`, `gh --version`: prints help
  const rest = args.slice(i + 1);
  if (group === 'api') {
    // a request is a read unless it names a method or sends fields, a body or a file (graphql
    // always does)
    return rest.some((t) =>
      /^(?:-X|--method|-f|-F|--field|--raw-field|--input)(?:$|=)|^-[XfF]\S/.test(t),
    );
  }
  if (group === 'auth') return rest.find((t) => !t.startsWith('-'))?.toLowerCase() !== 'status';
  if (!GH_GROUPS.has(group)) return true;
  if (
    group === 'status' ||
    group === 'search' ||
    group === 'help' ||
    group === 'completion' ||
    group === 'version'
  )
    return false;
  const verb = rest.find((t) => !t.startsWith('-'))?.toLowerCase();
  return verb !== undefined && !GH_READ_VERBS.has(verb);
}

// Tools that put something online or change a cloud account: they ask every time.
const DEPLOY_TOOLS = new Set([
  'vercel',
  'netlify',
  'wrangler',
  'fly',
  'flyctl',
  'heroku',
  'firebase',
  'surge',
  'railway',
  'serverless',
  'sls',
  'amplify',
  'pulumi',
  'terraform',
  'tofu',
  'kubectl',
  'helm',
  'doctl',
  'supabase',
  'eas',
  'aws',
  'gcloud',
  'az',
  'twine',
]);
const DNS_TOOLS = new Set(['nslookup', 'dig', 'host', 'resolve-dnsname', 'drill', 'getent']);
const SUBSTITUTION = /\$\(|\x60|\$\{|\$[A-Za-z_]|%[A-Za-z_][A-Za-z0-9_]*%|\$env:/i;
const LOCAL_TOOL_RUNNERS = new Set(['npm', 'pnpm', 'yarn', 'bun']);

function programCalls(command: string): { name: string; args: string[] }[] {
  const calls: { name: string; args: string[] }[] = [];
  for (const words of simpleCommands(command)) {
    let at = 0;
    while (
      at < words.length &&
      (/^[A-Za-z_][A-Za-z0-9_]*=/.test(words[at]!) ||
        COMMAND_PREFIXES.has(unquote(words[at]!).toLowerCase()))
    ) {
      at++;
    }
    const first = words[at];
    if (first !== undefined) {
      calls.push({ name: programName(first), args: words.slice(at + 1).map(unquote) });
    }
  }
  return calls;
}

function programDanger(command: string): string | null {
  for (const { name, args } of programCalls(command)) {
    if (name === 'gh' && ghChanges(args)) return 'Changes something on GitHub (gh)';
    if (DEPLOY_TOOLS.has(name)) return 'Deploys or uses a cloud service';
    if (LOCAL_TOOL_RUNNERS.has(name)) {
      const tool = args.find((t) => !t.startsWith('-') && t !== 'run' && t !== 'exec');
      if (tool !== undefined && DEPLOY_TOOLS.has(programName(tool))) {
        return 'Deploys or uses a cloud service';
      }
    }
    if (DNS_TOOLS.has(name) && SUBSTITUTION.test(command)) {
      return 'Looks up a name made from other text';
    }
  }
  return null;
}

const CALLS_BUILT_NAME = /(?:^|[\s;|({])(?:&\s*|\.\s+)(?:\(|["'$])/;

function commandDanger(
  tool: string,
  command: string,
  workspace: string,
  context: ClassifyContext = {},
): Danger | null {
  if (command.length > MAX_SCANNED) {
    return { reason: `A very long command (${command.length} characters)` };
  }
  const plain = plainWords(tool, command);
  for (const { re, reason } of DANGER_PATTERNS) {
    if (!re.test(command) && !re.test(plain)) continue;
    if (
      reason === DOWNLOADS_PACKAGE &&
      context.hasLocalBin &&
      npxRunsOnlyLocalBins(command, context.hasLocalBin)
    ) {
      continue;
    }
    return { reason };
  }
  if (tool === 'PowerShell' && CALLS_BUILT_NAME.test(command)) {
    return { reason: 'Runs a program whose name is built from text' };
  }
  const program = programDanger(command) ?? programDanger(plain);
  if (program) return { reason: program };
  const outside = outsideWorkspaceReason(command, workspace);
  if (outside) return { reason: outside };
  if (command.length > LONG_COMMAND) {
    return { reason: `A very long command (${command.length} characters)` };
  }
  return null;
}

const PRIVATE_HOST =
  /^(localhost|.*\.localhost|.*\.local|.*\.internal|0\.0\.0\.0|\[::1?\]|\[.*\]|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|169\.254\.\d+\.\d+|\d+)$/i;

function classifyWebFetch(input: Record<string, unknown>): Classification {
  const url = str(input.url);
  if (url === undefined) {
    return {
      decision: 'auto_deny',
      alwaysAllowKey: null,
      kind: 'web',
      target: '',
      reason: 'No URL was given',
    };
  }
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return {
      decision: 'ask',
      alwaysAllowKey: null,
      kind: 'web',
      target: url,
      reason: 'Not a valid URL',
    };
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return {
      decision: 'ask',
      alwaysAllowKey: null,
      kind: 'web',
      target: url,
      reason: `Not a web address (${parsed.protocol})`,
    };
  }
  const host = parsed.hostname.toLowerCase();
  if (host === '' || PRIVATE_HOST.test(host)) {
    return {
      decision: 'ask',
      alwaysAllowKey: null,
      kind: 'web',
      target: url,
      reason: 'A local or private network address',
    };
  }
  if (parsed.username !== '' || parsed.password !== '') {
    return {
      decision: 'ask',
      alwaysAllowKey: null,
      kind: 'web',
      target: url,
      reason: 'The address contains a username or password',
    };
  }
  return { decision: 'ask', alwaysAllowKey: `WebFetch(${host})`, kind: 'web', target: url };
}

export function modeAllows(
  profile: string,
  toolName: string,
  verdict: Pick<Classification, 'decision' | 'alwaysAllowKey' | 'kind'>,
): boolean {
  if (verdict.decision !== 'ask' || verdict.alwaysAllowKey === null) return false;
  if (verdict.kind === 'web' || toolName === 'WebFetch' || toolName === 'WebSearch') return false;
  if (profile === 'accept_edits') return EDIT_TOOLS.has(toolName);
  if (profile === 'auto') {
    return EDIT_TOOLS.has(toolName) || SHELL_TOOLS.has(toolName) || SUBAGENT_TOOLS.has(toolName);
  }
  return false;
}

const READ_TOOLS = new Set(['Read', 'Glob', 'Grep', 'LS', 'NotebookRead']);
const EDIT_TOOLS = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit']);
const SHELL_TOOLS = new Set(['Bash', 'PowerShell']);
const SUBAGENT_TOOLS = new Set(['Agent', 'Task']);
/** Tools that only keep the model's own notes */
const HARMLESS_TOOLS = new Set(['TodoWrite']);

const OUTSIDE = 'Outside the workspace folder';

// Decide what to do with one tool request. `workspace` is the agent's folder (absolute).
export function classify(
  toolName: string,
  toolInput: unknown,
  workspace: string,
  context: ClassifyContext = {},
): Classification {
  const input = asRecord(toolInput);
  const kind = toolKind(toolName);

  if (HARMLESS_TOOLS.has(toolName)) {
    return { decision: 'auto_allow', alwaysAllowKey: null, kind, target: '' };
  }

  if (READ_TOOLS.has(toolName)) {
    const target = filePathOf(input) ?? str(input.pattern) ?? '';
    const outside = readPathsOf(toolName, input).find((p) => !isInsideWorkspace(p, workspace));
    if (outside !== undefined) {
      return { decision: 'ask', alwaysAllowKey: null, kind, target: outside, reason: OUTSIDE };
    }
    return { decision: 'auto_allow', alwaysAllowKey: null, kind, target };
  }

  if (EDIT_TOOLS.has(toolName)) {
    const path = filePathOf(input);
    if (path === undefined) {
      return {
        decision: 'auto_deny',
        alwaysAllowKey: null,
        kind,
        target: '',
        reason: 'No file path was given',
      };
    }
    if (!isInsideWorkspace(path, workspace)) {
      return { decision: 'ask', alwaysAllowKey: null, kind, target: path, reason: OUTSIDE };
    }
    if (PROTECTED_SEGMENT.test(path)) {
      return {
        decision: 'ask',
        alwaysAllowKey: null,
        kind,
        target: path,
        reason: 'A repository or tool settings folder (.git / .claude)',
      };
    }
    if (RUNS_BY_ITSELF.test(path)) {
      return {
        decision: 'ask',
        alwaysAllowKey: null,
        kind,
        target: path,
        reason: 'A file that makes other tools run things',
      };
    }
    return { decision: 'ask', alwaysAllowKey: toolName, kind, target: path };
  }

  if (SHELL_TOOLS.has(toolName)) {
    const command = str(input.command);
    if (command === undefined) {
      return {
        decision: 'auto_deny',
        alwaysAllowKey: null,
        kind,
        target: '',
        reason: 'No command was given',
      };
    }
    const danger = commandDanger(toolName, command, workspace, context);
    return danger
      ? { decision: 'ask', alwaysAllowKey: null, kind, target: command, reason: danger.reason }
      : { decision: 'ask', alwaysAllowKey: toolName, kind, target: command };
  }

  if (toolName === 'WebFetch') return classifyWebFetch(input);

  if (toolName === 'WebSearch') {
    return { decision: 'ask', alwaysAllowKey: 'WebSearch', kind, target: str(input.query) ?? '' };
  }

  if (SUBAGENT_TOOLS.has(toolName)) {
    const text = str(input.description) ?? str(input.prompt) ?? '';
    return { decision: 'ask', alwaysAllowKey: toolName, kind, target: firstLine(text) };
  }

  // Anything we do not recognise always asks and can never be always-allowed.
  return {
    decision: 'ask',
    alwaysAllowKey: null,
    kind,
    target: str(input.command) ?? str(input.file_path) ?? str(input.url) ?? str(input.path) ?? '',
    reason: 'An unrecognised tool',
  };
}
