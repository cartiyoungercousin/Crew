import type { ToolKind } from './events';

export const MAX_LABEL = 160;
export const MAX_ERROR = 140;
export const MAX_PREVIEW = 140;
export const MAX_PROMPT = 600;

const REDACTED = '***';

const TOKEN_SHAPES: readonly RegExp[] = [
  /\bsk-[A-Za-z0-9_-]{10,}/g, // OpenAI / Anthropic style keys (sk-..., sk-ant-...)
  /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{16,}/g,
  /\bgithub_pat_[A-Za-z0-9_]{20,}/g,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/g, // Slack
  /\bAKIA[0-9A-Z]{16}\b/g, // AWS access key id
  /\bAIza[0-9A-Za-z_-]{30,}/g,
  /\bnpm_[A-Za-z0-9]{30,}/g,
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{4,}/g, // JSON web tokens
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/g,
];

const SECRET_WORD = '(?:key|token|secret|passw(?:or)?d|passwd|pwd|auth(?!or)|credential|signature)';

const ASSIGNMENT = new RegExp(
  `\\b([A-Za-z0-9_]*${SECRET_WORD}[A-Za-z0-9_]*)(["']?\\s*[=:]\\s*)("[^"]*"|'[^']*'|[^\\s&;,"']+)`,
  'gi',
);
const FLAG_VALUE = new RegExp(
  `(--[A-Za-z0-9-]*${SECRET_WORD}[A-Za-z0-9-]*)(\\s+|=)("[^"]*"|'[^']*'|[^\\s"']+)`,
  'gi',
);
const BEARER = /\b(Bearer|Basic|Token)\s+[A-Za-z0-9._~+/=-]{6,}/gi;
const URL_CREDENTIALS = /(\b[a-z][a-z0-9+.-]*:\/\/)[^\s/@:]+:[^\s/@]+@/gi;
const AUTH_HEADER =
  /\b(authorization|x-api-key|x-auth-token|cookie|set-cookie)(\s*[:=]\s*)[^\r\n"']+/gi;
const LONG_TOKEN = /(?<![\w/.\\-])[A-Za-z0-9+/_=-]{32,}(?![\w/\\-])/g;

function looksLikeKey(run: string): boolean {
  if (/^[0-9a-f]{32,}$/i.test(run)) return true;
  const hasDigit = /\d/.test(run);
  const hasLower = /[a-z]/.test(run);
  const hasUpper = /[A-Z]/.test(run);
  return hasDigit && hasLower && hasUpper;
}

export function redactSecrets(text: string): string {
  let out = text;
  for (const shape of TOKEN_SHAPES) out = out.replace(shape, REDACTED);
  out = out.replace(URL_CREDENTIALS, `$1${REDACTED}@`);
  out = out.replace(AUTH_HEADER, (_m, name: string, sep: string) => `${name}${sep}${REDACTED}`);
  out = out.replace(BEARER, (_m, scheme: string) => `${scheme} ${REDACTED}`);
  out = out.replace(FLAG_VALUE, (_m, flag: string, sep: string) => `${flag}${sep}${REDACTED}`);
  out = out.replace(ASSIGNMENT, (_m, name: string, sep: string) => `${name}${sep}${REDACTED}`);
  out = out.replace(LONG_TOKEN, (run) => (looksLikeKey(run) ? REDACTED : run));
  return out;
}

/** One line, whitespace collapsed, cut at `max` characters with an ellipsis */
export function clipLine(text: string, max: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length <= max ? clean : `${clean.slice(0, Math.max(0, max - 1)).trimEnd()}…`;
}

// The first line with something on it.
export function firstLineOf(text: string): string {
  return text.split(/\r?\n/).find((l) => l.trim() !== '') ?? '';
}

/** The last part of a path, either slash */
export function baseName(path: string): string {
  const trimmed = path.replace(/[\\/]+$/, '');
  const cut = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'));
  return cut >= 0 ? trimmed.slice(cut + 1) || trimmed : trimmed;
}

/** A path with forward slashes, no leading "./", cut in the MIDDLE so the file name always stays */
export function shortPath(path: string, max = 80): string {
  const clean = path.replace(/\\/g, '/').replace(/^\.\//, '').trim();
  if (clean.length <= max) return clean;
  const name = baseName(clean);
  if (name.length > max - 4) return `…${name.slice(-(max - 1))}`;
  const dir = clean.slice(0, clean.length - name.length).replace(/\/$/, '');
  const keep = Math.max(0, max - name.length - 3);
  return `${dir.slice(0, keep)}…/${name}`;
}

const FILE_TOOLS = new Set([
  'Read',
  'Write',
  'Edit',
  'MultiEdit',
  'NotebookRead',
  'NotebookEdit',
  'LS',
]);
const SEARCH_TOOLS = new Set(['Glob', 'Grep']);
const COMMAND_TOOLS = new Set(['Bash', 'PowerShell']);
const HELPER_TOOLS = new Set(['Task', 'Agent']);

// A URL as its host and path only: no credentials, no query, no fragment.
export function safeUrl(raw: string): string {
  const text = raw.trim();
  try {
    const url = new URL(text);
    const path = url.pathname === '/' ? '' : url.pathname;
    return clipLine(`${url.host}${path}`, 100);
  } catch {
    return clipLine(redactSecrets(text.replace(/[?#].*$/, '')), 100);
  }
}

export function safeInput(
  tool: string,
  kind: ToolKind | undefined,
  target: string | undefined,
): string {
  if (target === undefined) return '';
  const text = target.trim();
  if (text === '') return '';
  if (
    FILE_TOOLS.has(tool) ||
    (kind === 'read' && !SEARCH_TOOLS.has(tool)) ||
    (kind === 'edit' && !COMMAND_TOOLS.has(tool))
  ) {
    return shortPath(redactSecrets(text), MAX_LABEL);
  }
  if (COMMAND_TOOLS.has(tool) || kind === 'command') {
    const first = firstLineOf(text);
    const more = text.split(/\r?\n/).filter((l) => l.trim() !== '').length > 1;
    const line = clipLine(redactSecrets(first), MAX_LABEL);
    return more && !line.endsWith('…') ? `${line} …` : line;
  }
  if (tool === 'WebFetch' || (kind === 'web' && /^[a-z][a-z0-9+.-]*:\/\//i.test(text)))
    return safeUrl(text);
  if (tool === 'WebSearch' || kind === 'web') return clipLine(redactSecrets(text), 100);
  if (SEARCH_TOOLS.has(tool)) return clipLine(redactSecrets(text), 100);
  if (HELPER_TOOLS.has(tool) || kind === 'subagent')
    return clipLine(redactSecrets(firstLineOf(text)), 120);
  return '';
}

const PLAIN_WORDS: Readonly<Record<string, string>> = {
  Read: 'Read',
  NotebookRead: 'Read',
  Write: 'Write',
  Edit: 'Edit',
  MultiEdit: 'Edit',
  NotebookEdit: 'Edit',
  LS: 'List',
  Glob: 'Find',
  Grep: 'Search',
  Bash: 'Run',
  PowerShell: 'Run',
  WebFetch: 'Fetch',
  WebSearch: 'Search the web for',
  Task: 'Helper',
  Agent: 'Helper',
  TodoWrite: 'Update the plan',
};

/** The tool's verb in plain words ("Read", "Run", "Fetch"); an unknown tool keeps its own name */
export function plainVerb(tool: string): string {
  return Object.hasOwn(PLAIN_WORDS, tool) ? (PLAIN_WORDS[tool] ?? tool) : tool;
}

export function plainLabel(tool: string, kind: ToolKind | undefined, input: string): string {
  const verb = plainVerb(tool);
  if (tool === 'TodoWrite') return verb;
  if (input === '') return Object.hasOwn(PLAIN_WORDS, tool) ? verb : tool;
  if (FILE_TOOLS.has(tool)) return `${verb} ${baseName(input)}`;
  if (COMMAND_TOOLS.has(tool) || kind === 'command') return `${verb} ${clipLine(input, 70)}`;
  if (HELPER_TOOLS.has(tool) || kind === 'subagent') return `Helper: ${clipLine(input, 70)}`;
  if (tool === 'WebFetch') return `${verb} ${clipLine(input, 60)}`;
  if (Object.hasOwn(PLAIN_WORDS, tool)) return `${verb} ${clipLine(input, 60)}`;
  return `${tool} ${clipLine(input, 60)}`;
}

export interface OutputFacts {
  lines: number;
  truncated: boolean;
}

const TAIL_LIMIT = 4000;

export function outputFacts(tool: string, tail: string): OutputFacts {
  const truncated = tail.length >= TAIL_LIMIT;
  const lines = tail.split(/\r?\n/).filter((l) => l.trim() !== '');
  if (tool === 'Read' || tool === 'NotebookRead') {
    const last = lines.at(-1) ?? '';
    const m = /^\s*(\d+)[\t→|:]/.exec(last);
    if (m?.[1]) return { lines: Number(m[1]), truncated: false };
  }
  return { lines: lines.length, truncated };
}

/** The exit code a failed command reports ("Exit code 1" in the error text), or undefined */
export function exitCodeOf(text: string | undefined): number | undefined {
  if (!text) return undefined;
  const m = /\bexit(?:ed with)?(?: status| code)?[:\s]+(-?\d{1,4})\b/i.exec(text);
  return m?.[1] !== undefined ? Number(m[1]) : undefined;
}

// eslint-disable-next-line no-control-regex -- stripping ANSI colour codes
const ANSI_COLOUR = /[[0-9;]*[A-Za-z]/g;

export function failedTestCount(tail: string): number | undefined {
  const plain = tail.replace(ANSI_COLOUR, '');
  let found: number | undefined;
  for (const m of plain.matchAll(
    /\b(\d{1,5})\s+(?:tests?\s+)?failed\b|^#\s*fail\s+(\d{1,5})\b/gim,
  )) {
    const n = Number(m[1] ?? m[2]);
    if (Number.isFinite(n) && n > 0) found = n;
  }
  return found;
}

export function safeError(text: string | undefined): string | undefined {
  if (!text) return undefined;
  const lines = text
    .replace(ANSI_COLOUR, '')
    .split(/\r?\n/)
    .filter((l) => l.trim() !== '');
  // "Exit code 1" alone says little: the line after it is the reason, when there is one.
  const line =
    /^exit code[:\s]+-?\d+$/i.test(lines[0]?.trim() ?? '') && lines[1] ? lines[1] : lines[0];
  if (line === undefined) return undefined;
  return clipLine(redactSecrets(line), MAX_ERROR);
}

export function safePreview(text: string, max: number = MAX_PREVIEW): string {
  return clipLine(redactSecrets(firstLineOf(text)), max);
}

export function safePrompt(text: string): string {
  return redactSecrets(text.replace(/\r\n/g, '\n').trim()).slice(0, MAX_PROMPT);
}

const KIND_BY_TOOL: Readonly<Record<string, ToolKind>> = {
  Read: 'read',
  Glob: 'read',
  Grep: 'read',
  NotebookRead: 'read',
  LS: 'read',
  Write: 'edit',
  Edit: 'edit',
  MultiEdit: 'edit',
  NotebookEdit: 'edit',
  Bash: 'command',
  PowerShell: 'command',
  WebFetch: 'web',
  WebSearch: 'web',
  Task: 'subagent',
  Agent: 'subagent',
};

export function kindOfTool(tool: string): ToolKind {
  return Object.hasOwn(KIND_BY_TOOL, tool) ? (KIND_BY_TOOL[tool] ?? 'other') : 'other';
}
