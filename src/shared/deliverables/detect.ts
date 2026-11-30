import { fileTypeOf, nameOf } from './kinds';
import type { DeliverableKind, DeliverableReason } from './types';

/** Folders that are never searched for deliverables: tools' own state, caches and build output */
const NEVER_DIRS: ReadonlySet<string> = new Set([
  'node_modules',
  '.git',
  '.hg',
  '.svn',
  '.venv',
  'venv',
  '__pycache__',
  '.next',
  '.nuxt',
  '.cache',
  '.turbo',
  '.parcel-cache',
  '.idea',
  '.vscode',
  '.claude',
  '.codex',
  '.gemini',
  'coverage',
  'dist',
  'build',
  'out',
  'target',
  'bower_components',
  'site-packages',
]);

const OUTPUT_DIRS: ReadonlySet<string> = new Set([
  'report',
  'reports',
  'output',
  'outputs',
  'deliverable',
  'deliverables',
  'summary',
  'summaries',
  'artifact',
  'artifacts',
  'render',
  'renders',
  'export',
  'exports',
  'screenshot',
  'screenshots',
  'recordings',
  'results',
  'analysis',
  'analyses',
  'findings',
  'reviews',
  'audits',
  'charts',
  'plots',
  'figures',
  'diagrams',
  'generated',
  'videos',
  'images',
]);

const SOURCE_DIRS: ReadonlySet<string> = new Set([
  'src',
  'source',
  'sources',
  'lib',
  'libs',
  'app',
  'apps',
  'packages',
  'pkg',
  'components',
  'pages',
  'public',
  'static',
  'assets',
  'resources',
  'res',
  'test',
  'tests',
  '__tests__',
  'spec',
  'specs',
  'e2e',
  'fixtures',
  '__fixtures__',
  '__snapshots__',
  'snapshots',
  'templates',
  'scripts',
  'tools',
  'bin',
  'cmd',
  'internal',
  'include',
  'vendor',
  'migrations',
  'styles',
  'stories',
]);

const PROJECT_DOCS =
  /^(readme|changelog|changes|history|contributing|code_of_conduct|license|licence|security|authors|maintainers|codeowners|notice|claude|agents|gemini|copilot-instructions|todo)(\.[a-z]+)?$/i;
const NOISE =
  /^(package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|composer\.lock|cargo\.lock|poetry\.lock|pipfile\.lock|bun\.lockb|gemfile\.lock|\.ds_store|thumbs\.db|desktop\.ini)$/i;
const GENERATED = /(\.min\.|\.d\.ts$|\.lock$|\.map$|\.bundle\.|\.chunk\.)/i;
/** Config-like JSON and plain-text names: never a deliverable on their own */
const CONFIG_JSON =
  /^(package|tsconfig[\w.-]*|jsconfig[\w.-]*|composer|deno|vercel|turbo|lerna|nx|renovate|manifest|settings|launch|tasks|extensions|babel\.config|app|appsettings[\w.-]*|firebase|netlify|angular|project|workspace|biome|\.eslintrc|\.prettierrc|[\w.-]*\.config|[\w.-]*\.schema)\.json$/i;
const CONFIG_TEXT =
  /^(requirements[\w.-]*|constraints[\w.-]*|robots|version|cmakelists|manifest|sitemap|\.gitignore|\.npmrc)\.txt$/i;

// A name that says "I am an output": a report, a summary, a review...
const OUTPUT_NAME =
  /(report|summary|summar|review|analysis|analy[sz]e|audit|findings|overview|brief|memo|proposal|postmortem|post-mortem|retro|write-?up|results|digest|plan|research|comparison|assessment|evaluation|recap|status|handoff|notes|insights|benchmark)/i;
/** The names that make a document a "Report" in the filter */
const REPORT_NAME =
  /(report|summary|review|analysis|audit|findings|postmortem|post-mortem|retro|assessment|evaluation|write-?up|recap|brief)/i;

export interface FileFact {
  relPath: string;
  created: boolean | null;
}

export interface Classified {
  kind: DeliverableKind;
  reason: DeliverableReason;
}

function kindFor(name: string, baseKind: DeliverableKind): DeliverableKind {
  return baseKind === 'document' && REPORT_NAME.test(name) ? 'report' : baseKind;
}

export function classifyFile(fact: FileFact): Classified | null {
  const rel = fact.relPath.replace(/\\/g, '/').replace(/^\/+/, '');
  if (rel === '' || rel.includes('\0')) return null;
  const parts = rel.split('/');
  const name = parts[parts.length - 1] ?? '';
  const type = fileTypeOf(name);
  if (!type) return null;
  if (name.startsWith('.')) return null;
  const dirs = parts.slice(0, -1).map((d) => d.toLowerCase());
  if (dirs.some((d) => NEVER_DIRS.has(d))) return null;
  if (NOISE.test(name) || GENERATED.test(name)) return null;
  if (PROJECT_DOCS.test(name)) return null;
  const ext = name.slice(name.lastIndexOf('.') + 1).toLowerCase();
  if (ext === 'json' && CONFIG_JSON.test(name)) return null;
  if (ext === 'txt' && CONFIG_TEXT.test(name)) return null;

  const inOutputDir = dirs.some((d) => OUTPUT_DIRS.has(d));
  if (inOutputDir) return { kind: kindFor(name, type.kind), reason: 'output-folder' };
  if (dirs.some((d) => SOURCE_DIRS.has(d))) return null;

  if (!type.textual) return { kind: kindFor(name, type.kind), reason: 'media' };

  // a text format in the open: the name or the creation has to say it is an output
  const named = OUTPUT_NAME.test(name);
  if (named && fact.created !== false)
    return { kind: kindFor(name, type.kind), reason: 'output-name' };
  if (
    fact.created === true &&
    (ext === 'md' || ext === 'markdown' || ext === 'txt' || ext === 'csv')
  )
    return { kind: kindFor(name, type.kind), reason: 'new-file' };
  return null;
}

// The kind and viewer of a file the user marked by hand: any of the viewable types, wherever it is.
export function classifyMarked(name: string): Classified | null {
  const type = fileTypeOf(name);
  if (!type) return null;
  return { kind: kindFor(name, type.kind), reason: 'owner' };
}

/** A request that asks for a written-up result: a summary, a report, a review, an audit, an analysis */
const REPORT_PROMPT =
  /\b(summari[sz]e|summary|summaries|report|review|audit|analy[sz]e|analysis|analyses|write-?up|overview|findings|assess(?:ment)?|evaluat(?:e|ion)|compar(?:e|ison)|research|investigat(?:e|ion)|post-?mortem|retro(?:spective)?|recap|digest|brief(?:ing)?|status update|document(?:ation)?)\b/i;

export function promptAsksForReport(prompt: string): boolean {
  return REPORT_PROMPT.test(prompt);
}

export const REPORT_MIN_CHARS = 1200;
export const REPORT_MIN_LINES = 6;
export const REPLY_MAX_CHARS = 400_000;

export function isLongForm(reply: string): boolean {
  const text = reply.trim();
  if (text.length < REPORT_MIN_CHARS) return false;
  return text.split(/\r?\n/).filter((l) => l.trim() !== '').length >= REPORT_MIN_LINES;
}

export function replyIsReport(input: { prompt: string; reply: string; outcome: string }): boolean {
  return input.outcome === 'done' && promptAsksForReport(input.prompt) && isLongForm(input.reply);
}

const MAX_TITLE = 90;
const LINE_CLIP = 600;

function plain(raw: string): string {
  const text = raw.slice(0, LINE_CLIP);
  return text
    .replace(/`([^`]*)`/g, '$1')
    .replace(/\*\*([^*]*)\*\*/g, '$1')
    .replace(/__([^_]*)__/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^[#>*\-+\d.)\s]+/, '')
    .replace(/[*_~]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function clip(text: string, max = MAX_TITLE): string {
  return text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`;
}

function headingWords(raw: string): string | null {
  const line = raw.slice(0, LINE_CLIP);
  let i = 0;
  while (i < 3 && /\s/.test(line[i] ?? '')) i += 1;
  let n = 0;
  while (line[i + n] === '#') n += 1;
  if (n < 1 || n > 6 || !/\s/.test(line[i + n] ?? '')) return null;
  const rest = line.slice(i + n);
  let start = 0;
  while (/\s/.test(rest[start] ?? '')) start += 1;
  let end = rest.length;
  while (end > start && /\s/.test(rest[end - 1]!)) end -= 1;
  while (end > start && rest[end - 1] === '#') end -= 1;
  while (end > start && /\s/.test(rest[end - 1]!)) end -= 1;
  return end > start ? rest.slice(start, end) : null;
}

export function firstHeading(text: string): string {
  let inFence = false;
  for (const line of text.split(/\r?\n/).slice(0, 80)) {
    if (/^\s*(```|~~~)/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const words = headingWords(line);
    if (words !== null) {
      const title = plain(words);
      if (title !== '') return clip(title);
    }
  }
  return '';
}

// The title of a saved reply: its first heading, else its first line of words, else the request,
// else "Reply"
export function replyTitle(reply: string, prompt: string): string {
  const heading = firstHeading(reply);
  if (heading !== '') return heading;
  for (const line of reply.split(/\r?\n/)) {
    const words = plain(line);
    if (words.length >= 3) return clip(words);
  }
  const ask = plain(prompt.split(/\r?\n/)[0] ?? '');
  return ask !== '' ? clip(ask) : 'Reply';
}

// The title of a file: a Markdown file's first heading, else its name.
export function fileTitle(path: string, head: string): string {
  const name = nameOf(path);
  const type = fileTypeOf(name);
  if (type?.viewer === 'markdown') {
    const heading = firstHeading(head);
    if (heading !== '') return heading;
  }
  return name;
}

export function excerptOf(text: string, max: number): string {
  const lines: string[] = [];
  let inFence = false;
  let total = 0;
  for (const raw of text.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(raw)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const line = raw
      .slice(0, Math.max(LINE_CLIP, max))
      .replace(/^\s*(#{1,6}\s+|[-*+]\s+|\d+[.)]\s+|>\s*)/, '')
      .replace(/[*_`]/g, '')
      .trim();
    if (line === '') continue;
    lines.push(line);
    total += line.length + 1;
    if (total >= max) break;
  }
  return clip(lines.join('\n'), max);
}
