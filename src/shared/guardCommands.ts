// Shell command normalization for the guard rules (UTILITY_PASS C2)

import {
  isInsideWorkspace,
  normalizePath,
  type NormalizedPath,
  type PathContext,
} from './guardPaths';

export type ShellKind = 'posix' | 'powershell';

export interface Statement {
  // Canonical words: [program, ...rest]. Empty when the statement had no command.
  words: string[];
  pipeline: number;
  // Targets of `>`, `>>`, `<`.
  redirects: string[];
  /** Folder the statement runs in (a normalized absolute path), or null when a `cd` made it unknown */
  cwd: string | null;
}

export interface ParsedCommand {
  statements: Statement[];
}

const MAX_DEPTH = 6;
const MAX_STATEMENTS = 200;

interface RawStatement {
  words: string[];
  redirects: string[];
  sep: ';' | '&&' | '||' | '|';
}

interface Scan {
  statements: RawStatement[];
  // The text of `$(...)` and backtick substitutions (they run as commands too).
  subs: string[];
}

function matchParen(text: string, open: number): number {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === '(') depth++;
    else if (text[i] === ')' && --depth === 0) return i;
  }
  return -1;
}

export function scanCommand(command: string, shell: ShellKind): Scan {
  const ps = shell === 'powershell';
  const statements: RawStatement[] = [];
  const subs: string[] = [];
  let words: string[] = [];
  let redirects: string[] = [];
  let cur = '';
  let has = false;
  let sep: RawStatement['sep'] = ';';
  let expectRedirect = false;

  const flushWord = () => {
    if (!has) return;
    if (expectRedirect) {
      if (!/^\d+$/.test(cur) && cur !== '') redirects.push(cur);
      expectRedirect = false;
    } else words.push(cur);
    cur = '';
    has = false;
  };
  const endStatement = (next: RawStatement['sep']) => {
    flushWord();
    expectRedirect = false;
    if (words.length > 0 || redirects.length > 0) statements.push({ words, redirects, sep });
    words = [];
    redirects = [];
    sep = next;
  };

  const n = command.length;
  for (let i = 0; i < n; i++) {
    const c = command[i]!;
    // ---- single quotes: literal
    if (c === "'") {
      has = true;
      const end = command.indexOf("'", i + 1);
      if (end < 0) {
        cur += command.slice(i + 1);
        i = n;
        continue;
      }
      cur += command.slice(i + 1, end);
      i = end;
      continue;
    }
    // ---- double quotes: escapes and substitutions still work
    if (c === '"') {
      has = true;
      let j = i + 1;
      for (; j < n; j++) {
        const d = command[j]!;
        if (d === '"') {
          if (ps && command[j + 1] === '"') {
            cur += '"';
            j++;
            continue;
          }
          break;
        }
        if (!ps && d === '\\' && j + 1 < n && /["\\$`\n]/.test(command[j + 1]!)) {
          cur += command[++j]!;
          continue;
        }
        if (ps && d === '`' && j + 1 < n) {
          cur += command[++j]!;
          continue;
        }
        if (d === '$' && command[j + 1] === '(') {
          const close = matchParen(command, j + 1);
          if (close > 0) {
            subs.push(command.slice(j + 2, close));
            cur += command.slice(j, close + 1);
            j = close;
            continue;
          }
        }
        if (!ps && d === '`') {
          const close = command.indexOf('`', j + 1);
          if (close > 0) {
            subs.push(command.slice(j + 1, close));
            cur += command.slice(j, close + 1);
            j = close;
            continue;
          }
        }
        cur += d;
      }
      i = j;
      continue;
    }
    // ---- escapes
    if (c === '\\' && !ps && i + 1 < n && /[\s"'\\$`;&|<>()]/.test(command[i + 1]!)) {
      has = true;
      if (command[i + 1] !== '\n') cur += command[i + 1]!;
      i++;
      continue;
    }
    if (c === '`' && ps) {
      has = true;
      if (i + 1 < n && command[i + 1] !== '\n') cur += command[i + 1]!;
      i++;
      continue;
    }
    // ---- substitutions
    if (c === '$' && command[i + 1] === '(') {
      const close = matchParen(command, i + 1);
      if (close > 0) {
        has = true;
        subs.push(command.slice(i + 2, close));
        cur += command.slice(i, close + 1);
        i = close;
        continue;
      }
    }
    if (c === '`' && !ps) {
      const close = command.indexOf('`', i + 1);
      if (close > 0) {
        has = true;
        subs.push(command.slice(i + 1, close));
        cur += command.slice(i, close + 1);
        i = close;
        continue;
      }
    }
    // ---- separators and redirects
    if (c === ' ' || c === '\t' || c === '\r') {
      flushWord();
      continue;
    }
    if (c === '\n' || c === ';') {
      endStatement(';');
      continue;
    }
    if (c === '#' && !has) {
      while (i < n && command[i] !== '\n') i++;
      i--;
      continue;
    }
    if (c === '&') {
      if (command[i + 1] === '&') {
        i++;
        endStatement('&&');
      } else if (ps) {
        // PowerShell's call operator: `& "C:\x\git.exe" push`
        flushWord();
        words.push('&');
      } else if (command[i + 1] === '>') {
        // `&>file`: both streams to a file
        flushWord();
        i += command[i + 2] === '>' ? 2 : 1;
        expectRedirect = true;
      } else endStatement(';');
      continue;
    }
    if (c === '|') {
      if (command[i + 1] === '|') {
        i++;
        endStatement('||');
      } else {
        if (command[i + 1] === '&') i++;
        endStatement('|');
      }
      continue;
    }
    if (c === '(' || c === ')') {
      endStatement(';');
      continue;
    }
    if (c === '>' || c === '<') {
      // `2>file`: the digits belong to the redirect, not to a word
      if (has && /^\d+$/.test(cur)) {
        cur = '';
        has = false;
      }
      flushWord();
      if (command[i + 1] === '>') i++;
      if (c === '>' && command[i + 1] === '&') {
        i++; // `>&2`, `>&file`: the next word is a descriptor or a file
      }
      expectRedirect = true;
      continue;
    }
    has = true;
    cur += c;
  }
  endStatement(';');
  return { statements, subs };
}

const SCRIPT_EXT = /\.(exe|cmd|bat|com|ps1|sh)$/i;

/** `C:\Program Files\Git\bin\git.exe` -> `git` */
export function exeName(word: string): string {
  const base =
    word
      .replace(/^["']|["']$/g, '')
      .split(/[\\/]/)
      .pop() ?? '';
  return base.toLowerCase().replace(SCRIPT_EXT, '');
}

const KEYWORDS = new Set([
  'then',
  'do',
  'else',
  'elif',
  'if',
  'while',
  'until',
  '!',
  '{',
  '}',
  'fi',
  'done',
]);
const ENV_ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/;

const DELETE_NAMES = new Set(['rm', 'del', 'erase', 'rd', 'rmdir', 'remove-item', 'ri', 'rimraf']);
const CMD_DELETE = new Set(['del', 'erase', 'rd', 'rmdir']);

const WRAPPER_SKIP_VALUE: Record<string, Set<string>> = {
  sudo: new Set(['-u', '-g', '-c', '-d', '-h', '-p', '-r', '-t', '-t', '-u']),
  doas: new Set(['-u', '-c']),
  nice: new Set(['-n']),
  ionice: new Set(['-c', '-n', '-p']),
  timeout: new Set(['-s', '-k']),
  xargs: new Set(['-i', '-n', '-p', '-l', '-d', '-a', '-s', '-e', '-p']),
  stdbuf: new Set(),
  env: new Set(['-u', '-c', '-s']),
};
const PLAIN_WRAPPERS = new Set([
  'time',
  'nohup',
  'command',
  'builtin',
  'exec',
  'setsid',
  'stdbuf',
  'nice',
  'ionice',
  'timeout',
  'xargs',
  'call',
  'caffeinate',
  'sudo',
  'doas',
  'env',
]);
const SHELLS = new Set(['bash', 'sh', 'zsh', 'dash', 'ksh', 'fish', 'ash']);

const SUBCOMMAND_OPTION_VALUES: Record<string, Set<string>> = {
  npm: new Set([
    '--prefix',
    '-w',
    '--workspace',
    '--userconfig',
    '--cache',
    '--registry',
    '-c',
    '--cwd',
  ]),
  yarn: new Set(['--cwd', '--cache-folder', '--registry']),
  pnpm: new Set(['-c', '--dir', '-f', '--filter', '--workspace-dir']),
  cargo: new Set(['--manifest-path', '-p', '--package', '-z', '--config', '-c', '--color']),
  docker: new Set([
    '-h',
    '--host',
    '-c',
    '--context',
    '--config',
    '-l',
    '--log-level',
    '--tlscacert',
  ]),
  dotnet: new Set([]),
  gem: new Set([]),
  twine: new Set([]),
  pip: new Set(['--cache-dir', '--log', '--proxy', '--retries', '--timeout', '--exists-action']),
  poetry: new Set(['-c', '--directory', '-p', '--project']),
  uv: new Set(['--directory', '--project', '--config-file', '--cache-dir']),
  gh: new Set(['-r', '--repo', '--hostname']),
};

/** Decode a PowerShell -EncodedCommand (base64 of UTF-16LE). Null when it is not valid. */
function decodeEncodedCommand(value: string): string | null {
  try {
    const binary = atob(value);
    let text = '';
    for (let i = 0; i + 1 < binary.length; i += 2) {
      text += String.fromCharCode(binary.charCodeAt(i) | (binary.charCodeAt(i + 1) << 8));
    }
    return text;
  } catch {
    return null;
  }
}

interface Canonical {
  words: string[];
  inner: string[];
}

function canonicalDelete(name: string, args: string[], shell: ShellKind): string[] {
  let recursive = false;
  let force = false;
  const targets: string[] = [];
  let endOfFlags = false;
  const cmdStyle = CMD_DELETE.has(name);
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (endOfFlags) {
      targets.push(a);
      continue;
    }
    if (a === '--') {
      endOfFlags = true;
      continue;
    }
    if (cmdStyle && /^\/[a-z]$/i.test(a)) {
      const letter = a[1]!.toLowerCase();
      if (letter === 's') recursive = true;
      if (letter === 'q' || letter === 'f') force = true;
      continue;
    }
    if (/^--/.test(a)) {
      const long = a.slice(2).toLowerCase();
      if (long === 'recursive') recursive = true;
      else if (long === 'force') force = true;
      continue;
    }
    if (/^-[A-Za-z]+$/.test(a)) {
      const lower = a.slice(1).toLowerCase();
      // PowerShell parameters (-Recurse, -Force, -Path x, -LiteralPath x, abbreviations)...
      if (lower.length > 1) {
        if ('recurse'.startsWith(lower)) {
          recursive = true;
          continue;
        }
        if ('force'.startsWith(lower)) {
          force = true;
          continue;
        }
        if ('path'.startsWith(lower) || 'literalpath'.startsWith(lower)) {
          const value = args[i + 1];
          if (value !== undefined) targets.push(value);
          i++;
          continue;
        }
        if (
          /^(f|fi|fil|filt|filte|filter|i|in|inc|incl|inclu|includ|include|e|ex|exc|excl|exclu|exclud|exclude|s|st|str|stre|strea|stream|cr|cre|cred|credential)$/.test(
            lower,
          ) &&
          shell === 'powershell'
        ) {
          i++; // takes a value
          continue;
        }
      }
      // ...or posix letters (-rf, -fr, -Rf, -rfv). Anything else (-WhatIf, -Confirm) is ignored.
      if (/^[rfivdx]+$/.test(lower)) {
        if (lower.includes('r')) recursive = true;
        if (lower.includes('f')) force = true;
      }
      continue;
    }
    targets.push(a);
  }
  if (name === 'rimraf') {
    recursive = true;
    force = true;
  }
  const flags = `${recursive ? 'r' : ''}${force ? 'f' : ''}`;
  return ['rm', ...(flags ? [`-${flags}`] : []), ...targets];
}

/** Drop the options in front of a subcommand (`npm --prefix x publish` -> `npm publish`) */
function dropLeadingOptions(name: string, words: string[]): string[] {
  const valued = Object.hasOwn(SUBCOMMAND_OPTION_VALUES, name)
    ? SUBCOMMAND_OPTION_VALUES[name]
    : undefined;
  const out = [name];
  let i = 1;
  while (
    i < words.length &&
    ((words[i]!.startsWith('-') && words[i]!.length > 1) || words[i]!.startsWith('+'))
  ) {
    const word = words[i]!;
    i += !word.includes('=') && valued?.has(word.toLowerCase()) ? 2 : 1;
  }
  out.push(...words.slice(i));
  if (out[1] !== undefined) out[1] = out[1].toLowerCase();
  return out;
}

const GIT_VALUE_OPTIONS = new Set([
  '-c',
  '--git-dir',
  '--work-tree',
  '--namespace',
  '--super-prefix',
  '--config-env',
  '--exec-path',
  '--attr-source',
]);

function canonicalGit(words: string[]): string[] {
  let i = 1;
  while (i < words.length && words[i]!.startsWith('-')) {
    const w = words[i]!;
    i += (w === '-C' || GIT_VALUE_OPTIONS.has(w)) && !w.includes('=') ? 2 : 1;
  }
  const rest = words.slice(i);
  if (rest[0] !== undefined) rest[0] = rest[0].toLowerCase();
  return ['git', ...rest];
}

// Take a statement apart: strip env prefixes and wrappers, then canonicalize the program.
export function canonicalize(rawWords: string[], shell: ShellKind): Canonical {
  const inner: string[] = [];
  let words = [...rawWords];
  for (let guard = 0; guard < 12 && words.length > 0; guard++) {
    const first = words[0]!;
    if (shell === 'powershell' && (first === '&' || first === '.') && words.length > 1) {
      words.shift();
      continue;
    }
    if (KEYWORDS.has(first.toLowerCase())) {
      words.shift();
      continue;
    }
    if (ENV_ASSIGNMENT.test(first) && !first.startsWith('-')) {
      words.shift();
      continue;
    }
    if (shell === 'powershell' && /^\$[\w:]+=/.test(first)) return { words: [], inner };
    const name = exeName(first);

    if (PLAIN_WRAPPERS.has(name)) {
      words.shift();
      const valued = Object.hasOwn(WRAPPER_SKIP_VALUE, name)
        ? WRAPPER_SKIP_VALUE[name]!
        : new Set<string>();
      while (words.length > 0) {
        const w = words[0]!;
        if (w === '--') {
          words.shift();
          break;
        }
        if (name === 'env' && ENV_ASSIGNMENT.test(w)) {
          words.shift();
          continue;
        }
        if (name === 'timeout' && !w.startsWith('-') && /^\d/.test(w)) {
          words.shift();
          break;
        }
        if (w.startsWith('-') && w.length > 1) {
          words.shift();
          if (valued.has(w.toLowerCase()) && words.length > 0) words.shift();
          continue;
        }
        break;
      }
      continue;
    }
    if (name === 'cmd') {
      // cmd [/d] [/s] [/q] /c <command...>: the switches before /c are modifiers
      let at = -1;
      for (let i = 1; i < words.length; i++) {
        const w = words[i]!.toLowerCase();
        if (w === '/c' || w === '/k') {
          at = i;
          break;
        }
        if (!/^\/[a-z](:.*)?$/.test(w)) break;
      }
      if (at >= 0 && at + 1 < words.length) {
        inner.push(words.slice(at + 1).join(' '));
        return { words: [], inner };
      }
      break;
    }
    if (name === 'powershell' || name === 'pwsh') {
      for (let i = 1; i < words.length; i++) {
        const flag = words[i]!.toLowerCase();
        if (/^-(c|co|com|comm|comma|comman|command)$/.test(flag) && i + 1 < words.length) {
          inner.push(words.slice(i + 1).join(' '));
          return { words: [], inner };
        }
        if (
          /^-(e|ec|en|enc|enco|encod|encode|encoded|encodedc|encodedcommand)$/.test(flag) &&
          words[i + 1]
        ) {
          const decoded = decodeEncodedCommand(words[i + 1]!);
          if (decoded !== null) inner.push(decoded);
          return { words: [], inner };
        }
      }
      break;
    }
    if (SHELLS.has(name)) {
      const at = words.findIndex((w, i) => i > 0 && /^-[a-z]*c[a-z]*$/i.test(w));
      if (at >= 0 && at + 1 < words.length) {
        inner.push(words[at + 1]!);
        return { words: [], inner };
      }
      break;
    }
    if (name === 'wsl' && words.length > 1) {
      const dd = words.indexOf('--');
      const rest = dd >= 0 ? words.slice(dd + 1) : words.slice(1).filter((w) => !w.startsWith('-'));
      if (rest.length > 0) {
        inner.push(rest.join(' '));
        return { words: [], inner };
      }
      break;
    }
    if ((name === 'eval' || name === 'invoke-expression' || name === 'iex') && words.length > 1) {
      inner.push(words.slice(1).join(' '));
      return { words: [], inner };
    }
    if (/^(python|python3|py)(\d+(\.\d+)*)?$/.test(name) && words[1] === '-m' && words[2]) {
      words = words.slice(2);
      continue;
    }
    if ((name === 'pipx' && words[1] === 'run') || name === 'uvx' || name === 'pipx') {
      words = name === 'pipx' ? words.slice(words[1] === 'run' ? 2 : 1) : words.slice(1);
      continue;
    }
    // ---- families
    if (DELETE_NAMES.has(name)) {
      return { words: canonicalDelete(name, words.slice(1), shell), inner };
    }
    if (name === 'git' || name === 'hub') {
      return { words: canonicalGit(['git', ...words.slice(1)]), inner };
    }
    if (Object.hasOwn(SUBCOMMAND_OPTION_VALUES, name)) {
      return { words: dropLeadingOptions(name, words), inner };
    }
    return { words: [name, ...words.slice(1)], inner };
  }
  return { words: words.length > 0 ? [exeName(words[0]!), ...words.slice(1)] : [], inner };
}

const CD_NAMES = new Set(['cd', 'chdir', 'pushd', 'set-location', 'sl']);

export function parseCommand(
  command: string,
  shell: ShellKind,
  workspace: string,
  ctx: PathContext,
): ParsedCommand {
  const statements: Statement[] = [];
  let pipeline = 0;
  let cwd: string | null = normalizePath(workspace, '', ctx).abs;
  let budget = MAX_STATEMENTS;

  const run = (text: string, depth: number): void => {
    if (depth > MAX_DEPTH) return;
    const scanned = scanCommand(text, shell);
    for (const raw of scanned.statements) {
      if (budget-- <= 0) return;
      if (raw.sep !== '|') pipeline++;
      const canonical = canonicalize(raw.words, shell);
      if (canonical.words.length > 0 || raw.redirects.length > 0) {
        statements.push({ words: canonical.words, pipeline, redirects: raw.redirects, cwd });
      }
      const name = canonical.words[0]?.toLowerCase() ?? '';
      if (CD_NAMES.has(name)) {
        const target = canonical.words
          .slice(1)
          .find((w) => !w.startsWith('-') && !/^\/[a-z]$/i.test(w));
        if (target === undefined || target === '-') cwd = null;
        else if (cwd === null) cwd = null;
        else {
          const next = normalizePath(target, cwd, ctx);
          cwd = next.unresolved ? null : next.abs;
        }
      }
      for (const inner of canonical.inner) run(inner, depth + 1);
    }
    for (const sub of scanned.subs) run(sub, depth + 1);
  };
  run(command, 0);
  return { statements };
}

function wildcardSource(text: string): string {
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (c === '*') out += '.*';
    else if (c === '?') out += '.';
    else if (c === '{') {
      const end = text.indexOf('}', i);
      if (end < 0) out += '\\{';
      else {
        out += `(?:${text
          .slice(i + 1, end)
          .split(',')
          .map(wildcardSource)
          .join('|')})`;
        i = end;
      }
    } else out += c.replace(/[.+^$()|[\]\\]/g, '\\$&');
  }
  return out;
}

const wildcardMatches = (pattern: string, text: string): boolean =>
  new RegExp(`^${wildcardSource(pattern.toLowerCase())}$`).test(text.toLowerCase());

export const OUTSIDE_WORKSPACE_CONDITION = '@outside-workspace';

export interface CompiledPattern {
  stages: string[][];
  piped: boolean;
  outsideWorkspace: boolean;
}

export function compilePattern(pattern: string, shell: ShellKind): CompiledPattern | null {
  let text = pattern.trim();
  let outsideWorkspace = false;
  if (text.toLowerCase().endsWith(OUTSIDE_WORKSPACE_CONDITION)) {
    outsideWorkspace = true;
    text = text.slice(0, -OUTSIDE_WORKSPACE_CONDITION.length).trim();
  }
  if (text === '') return null;
  const piped = text.includes('|');
  const stages = text
    .split('|')
    .map((stage) => stage.trim())
    .filter((stage) => stage !== '')
    .map((stage) => {
      const scanned = scanCommand(stage, shell).statements[0];
      if (!scanned) return [];
      // a stage like `{sh,bash}` or `sh` must not be unwrapped as a command: canonicalize keeps it
      return canonicalize(scanned.words, shell).words;
    })
    .filter((words) => words.length > 0);
  return stages.length === 0 ? null : { stages, piped, outsideWorkspace };
}

const isFlagLetters = (word: string): boolean => /^-[a-z]+$/i.test(word);

function tokensMatch(pattern: string[], words: string[]): boolean {
  for (let i = 0; i < pattern.length; i++) {
    const p = pattern[i]!;
    if (p === '*') return true;
    const w = words[i];
    if (w === undefined) return false;
    if (isFlagLetters(p) && isFlagLetters(w)) {
      const have = w.slice(1).toLowerCase();
      if (![...p.slice(1).toLowerCase()].every((letter) => have.includes(letter))) return false;
      continue;
    }
    if (!wildcardMatches(p, w)) return false;
  }
  return true;
}

/** Non-flag arguments of a canonical statement (what it works on) */
export function targetsOf(words: string[]): string[] {
  const args = words.slice(1);
  const out: string[] = [];
  let past = false;
  for (const a of args) {
    if (!past && a === '--') {
      past = true;
      continue;
    }
    if (!past && a.startsWith('-') && a.length > 1) continue;
    out.push(a);
  }
  return out;
}

const NULL_DEVICES = /^(\/dev\/(null|stdout|stderr|stdin|tty|zero)|nul|\$null)$/i;

export function touchesOutside(
  statement: Statement,
  workspace: NormalizedPath,
  ctx: PathContext,
): boolean {
  const base = statement.cwd;
  const candidates = [...targetsOf(statement.words), ...statement.redirects].filter(
    (t) => !NULL_DEVICES.test(t),
  );
  for (const target of candidates) {
    if (base === null && !isAbsoluteLike(target)) return true; // a `cd` to somewhere unknown
    const normalized = normalizePath(target, base ?? workspace.abs, ctx);
    if (!isInsideWorkspace(normalized, workspace, ctx)) return true;
  }
  return false;
}

function isAbsoluteLike(path: string): boolean {
  return /^([A-Za-z]:|[\\/]|~|[%$])/.test(path);
}

export function matchCommandPattern(
  pattern: CompiledPattern,
  parsed: ParsedCommand,
  workspace: NormalizedPath,
  ctx: PathContext,
): string | null {
  const statements = parsed.statements.filter((s) => s.words.length > 0);
  const text = (s: Statement) => s.words.join(' ');

  if (!pattern.piped) {
    const want = pattern.stages[0]!;
    for (const s of statements) {
      if (
        !tokensMatch(
          want.map((w) => w.toLowerCase()),
          s.words.map((w) => w.toLowerCase()),
        )
      )
        continue;
      if (pattern.outsideWorkspace && !touchesOutside(s, workspace, ctx)) continue;
      return text(s);
    }
    return null;
  }

  // piped: consecutive stages of one pipeline
  const byPipeline = new Map<number, Statement[]>();
  for (const s of statements)
    byPipeline.set(s.pipeline, [...(byPipeline.get(s.pipeline) ?? []), s]);
  for (const stages of byPipeline.values()) {
    for (let start = 0; start + pattern.stages.length <= stages.length; start++) {
      const ok = pattern.stages.every((want, offset) =>
        tokensMatch(
          want.map((w) => w.toLowerCase()),
          stages[start + offset]!.words.map((w) => w.toLowerCase()),
        ),
      );
      if (!ok) continue;
      const matched = stages.slice(start, start + pattern.stages.length);
      if (pattern.outsideWorkspace && !matched.some((s) => touchesOutside(s, workspace, ctx)))
        continue;
      return matched.map(text).join(' | ');
    }
  }
  return null;
}

// Commands whose every non-flag argument is a file or folder.
const PATH_ARG_COMMANDS = new Set([
  'cat',
  'type',
  'head',
  'tail',
  'less',
  'more',
  'nl',
  'tac',
  'bat',
  'sort',
  'uniq',
  'wc',
  'od',
  'xxd',
  'strings',
  'file',
  'stat',
  'cp',
  'mv',
  'copy',
  'move',
  'xcopy',
  'robocopy',
  'rm',
  'ls',
  'dir',
  'tree',
  'get-content',
  'gc',
  'set-content',
  'sc',
  'add-content',
  'ac',
  'out-file',
  'get-childitem',
  'gci',
  'get-item',
  'gi',
  'copy-item',
  'cpi',
  'move-item',
  'mi',
  'new-item',
  'ni',
  'mkdir',
  'md',
  'touch',
  'chmod',
  'chown',
  'ln',
  'cd',
  'chdir',
  'pushd',
  'set-location',
  'sl',
  'source',
  'cut',
  'tee',
  'sed',
  'awk',
  'select-string',
  'sls',
  'import-csv',
  'export-csv',
  'open',
  'start',
  'code',
  'explorer',
  'notepad',
]);

const URL_LIKE = /^[a-z][a-z0-9+.-]*:\/\//i;

function looksLikePath(word: string): boolean {
  if (URL_LIKE.test(word) || word === '') return false;
  return (
    /[\\/]/.test(word) ||
    /^[.~]/.test(word) ||
    /^[A-Za-z]:/.test(word) ||
    /^[%$]/.test(word) ||
    /\.[A-Za-z0-9]{1,8}$/.test(word)
  );
}

export interface CommandPath {
  // The word as written.
  raw: string;
  // Folder to resolve it against (null = unknown after a `cd`).
  cwd: string | null;
  sure: boolean;
}

export function commandPaths(parsed: ParsedCommand): CommandPath[] {
  const out: CommandPath[] = [];
  for (const s of parsed.statements) {
    for (const r of s.redirects)
      if (!NULL_DEVICES.test(r)) out.push({ raw: r, cwd: s.cwd, sure: true });
    if (s.words.length === 0) continue;
    const name = s.words[0]!.toLowerCase();
    const sure = PATH_ARG_COMMANDS.has(name);
    for (const a of s.words.slice(1)) {
      if (NULL_DEVICES.test(a)) continue;
      // `--out=file`, `file=@.env` (curl -F), `@.env` (curl -d): the file is the part after = or @
      const eq = a.indexOf('=');
      const tail = (eq > 0 ? a.slice(eq + 1) : a).replace(/^@/, '');
      const embedded = (eq > 0 || a.startsWith('@')) && tail !== '' && tail !== a;
      if (embedded && looksLikePath(tail)) out.push({ raw: tail, cwd: s.cwd, sure: false });
      if (a.startsWith('-') && a.length > 1) continue;
      if (sure || looksLikePath(a)) out.push({ raw: a, cwd: s.cwd, sure });
    }
  }
  return out;
}
