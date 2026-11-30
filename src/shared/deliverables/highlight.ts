export type TokenKind =
  'plain' | 'kw' | 'str' | 'num' | 'com' | 'fn' | 'key' | 'tag' | 'add' | 'del' | 'meta';

export interface Token {
  k: TokenKind;
  s: string;
}

// The most that is coloured: past it the text is shown plain (a log of a million lines is not code
// to read)
export const MAX_HIGHLIGHT_CHARS = 120_000;

const words = (text: string): ReadonlySet<string> => new Set(text.split(/\s+/).filter(Boolean));

const JS = words(
  'const let var function return if else for while do switch case break continue new class extends import export from default async await try catch finally throw typeof instanceof in of this super static get set yield void delete interface type enum implements public private protected readonly as null undefined true false',
);
const PY = words(
  'def class return if elif else for while in not and or is import from as with try except finally raise lambda pass break continue yield async await None True False self global nonlocal assert del',
);
const SH = words(
  'if then else elif fi for while do done case esac function in echo export cd ls cat grep sed awk set unset local return exit npm npx git node python pip sudo curl',
);
const SQL = words(
  'select from where group by order having join left right inner outer on as and or not null insert into values update set delete create table index drop alter limit offset union distinct case when then else end like in is count sum avg min max',
);
const CSS = words('@media @import @font-face @keyframes important');
const GO = words(
  'func package import var const type struct interface return if else for range switch case break continue go defer chan map select nil true false',
);
const RUST = words(
  'fn let mut pub struct enum impl trait use mod return if else for while loop match break continue move ref self Self true false None Some Ok Err async await',
);
const YAML = words('true false null yes no');

interface Lang {
  keywords: ReadonlySet<string>;
  line: readonly string[];
  block?: readonly [string, string];
  // Quote characters that open a string.
  quotes: string;
  calls?: boolean;
  yamlKeys?: boolean;
  caseless?: boolean;
}

const LANGS: Record<string, Lang> = {
  js: { keywords: JS, line: ['//'], block: ['/*', '*/'], quotes: '\'"`', calls: true },
  py: { keywords: PY, line: ['#'], quotes: '\'"', calls: true },
  sh: { keywords: SH, line: ['#'], quotes: '\'"' },
  sql: { keywords: SQL, line: ['--'], block: ['/*', '*/'], quotes: '\'"', caseless: true },
  css: { keywords: CSS, line: [], block: ['/*', '*/'], quotes: '\'"' },
  go: { keywords: GO, line: ['//'], block: ['/*', '*/'], quotes: '\'"`', calls: true },
  rust: { keywords: RUST, line: ['//'], block: ['/*', '*/'], quotes: '"', calls: true },
  yaml: { keywords: YAML, line: ['#'], quotes: '\'"', yamlKeys: true },
};

const ALIASES: Record<string, string> = {
  javascript: 'js',
  jsx: 'js',
  mjs: 'js',
  cjs: 'js',
  typescript: 'js',
  ts: 'js',
  tsx: 'js',
  python: 'py',
  bash: 'sh',
  shell: 'sh',
  zsh: 'sh',
  powershell: 'sh',
  ps1: 'sh',
  console: 'sh',
  scss: 'css',
  golang: 'go',
  rs: 'rust',
  yml: 'yaml',
  toml: 'yaml',
  htm: 'html',
  xml: 'html',
  svg: 'html',
  patch: 'diff',
  jsonc: 'json',
  json5: 'json',
};

export function languageOf(name: string): string | null {
  const key = name.trim().toLowerCase();
  if (key === '') return null;
  const canonical = ALIASES[key] ?? key;
  return canonical in LANGS || canonical === 'json' || canonical === 'html' || canonical === 'diff'
    ? canonical
    : null;
}

function merge(tokens: Token[]): Token[] {
  const out: Token[] = [];
  for (const t of tokens) {
    if (t.s === '') continue;
    const last = out[out.length - 1];
    if (last && last.k === t.k) last.s += t.s;
    else out.push({ ...t });
  }
  return out;
}

export function highlight(code: string, language: string | null): Token[] {
  if (code.length > MAX_HIGHLIGHT_CHARS) return [{ k: 'plain', s: code }];
  const lang = language === null ? null : languageOf(language);
  if (lang === null) return [{ k: 'plain', s: code }];
  if (lang === 'json') return merge(json(code));
  if (lang === 'html') return merge(markup(code));
  if (lang === 'diff') return merge(diff(code));
  return merge(generic(code, LANGS[lang]!));
}

const isWordStart = (ch: string): boolean => /[A-Za-z_$@]/.test(ch);
const isWord = (ch: string): boolean => /[\w$-]/.test(ch);

function generic(code: string, lang: Lang): Token[] {
  const out: Token[] = [];
  let i = 0;
  let lineStart = true;
  while (i < code.length) {
    const ch = code[i]!;
    // comments
    const lineMark = lang.line.find((m) => code.startsWith(m, i));
    if (lineMark !== undefined) {
      const end = code.indexOf('\n', i);
      const stop = end < 0 ? code.length : end;
      out.push({ k: 'com', s: code.slice(i, stop) });
      i = stop;
      continue;
    }
    if (lang.block && code.startsWith(lang.block[0], i)) {
      const end = code.indexOf(lang.block[1], i + lang.block[0].length);
      const stop = end < 0 ? code.length : end + lang.block[1].length;
      out.push({ k: 'com', s: code.slice(i, stop) });
      i = stop;
      continue;
    }
    // strings
    if (lang.quotes.includes(ch)) {
      let j = i + 1;
      while (j < code.length && code[j] !== ch && (ch === '`' || code[j] !== '\n')) {
        if (code[j] === '\\') j += 1;
        j += 1;
      }
      out.push({ k: 'str', s: code.slice(i, Math.min(j + 1, code.length)) });
      i = Math.min(j + 1, code.length);
      lineStart = false;
      continue;
    }
    // numbers
    if (/\d/.test(ch) && (i === 0 || !isWord(code[i - 1]!))) {
      const m = /^(0[xX][\da-fA-F_]+|\d[\d_]*(\.\d+)?([eE][+-]?\d+)?)/.exec(code.slice(i));
      if (m) {
        out.push({ k: 'num', s: m[0] });
        i += m[0].length;
        lineStart = false;
        continue;
      }
    }
    // names
    if (isWordStart(ch)) {
      let j = i + 1;
      while (j < code.length && isWord(code[j]!)) j += 1;
      const word = code.slice(i, j);
      const key = lang.caseless ? word.toLowerCase() : word;
      if (lang.yamlKeys && lineStart && /^\s*:/.test(code.slice(j, j + 3)))
        out.push({ k: 'key', s: word });
      else if (lang.keywords.has(key)) out.push({ k: 'kw', s: word });
      else if (lang.calls && code[j] === '(') out.push({ k: 'fn', s: word });
      else out.push({ k: 'plain', s: word });
      i = j;
      lineStart = false;
      continue;
    }
    if (ch === '\n') lineStart = true;
    else if (!/\s/.test(ch)) lineStart = false;
    out.push({ k: 'plain', s: ch });
    i += 1;
  }
  return out;
}

function json(code: string): Token[] {
  const out: Token[] = [];
  let i = 0;
  while (i < code.length) {
    const ch = code[i]!;
    if (ch === '"') {
      let j = i + 1;
      while (j < code.length && code[j] !== '"' && code[j] !== '\n') {
        if (code[j] === '\\') j += 1;
        j += 1;
      }
      const stop = Math.min(j + 1, code.length);
      const isKey = /^\s*:/.test(code.slice(stop, stop + 12));
      out.push({ k: isKey ? 'key' : 'str', s: code.slice(i, stop) });
      i = stop;
      continue;
    }
    const num = /^-?\d+(\.\d+)?([eE][+-]?\d+)?/.exec(code.slice(i));
    if (num && (i === 0 || !isWord(code[i - 1]!))) {
      out.push({ k: 'num', s: num[0] });
      i += num[0].length;
      continue;
    }
    const lit = /^(true|false|null)\b/.exec(code.slice(i));
    if (lit) {
      out.push({ k: 'kw', s: lit[0] });
      i += lit[0].length;
      continue;
    }
    if (code.startsWith('//', i)) {
      const end = code.indexOf('\n', i);
      const stop = end < 0 ? code.length : end;
      out.push({ k: 'com', s: code.slice(i, stop) });
      i = stop;
      continue;
    }
    out.push({ k: 'plain', s: ch });
    i += 1;
  }
  return out;
}

function markup(code: string): Token[] {
  const out: Token[] = [];
  let i = 0;
  while (i < code.length) {
    if (code.startsWith('<!--', i)) {
      const end = code.indexOf('-->', i + 4);
      const stop = end < 0 ? code.length : end + 3;
      out.push({ k: 'com', s: code.slice(i, stop) });
      i = stop;
      continue;
    }
    if (code[i] === '<' && /[A-Za-z/!?]/.test(code[i + 1] ?? '')) {
      const end = code.indexOf('>', i);
      const stop = end < 0 ? code.length : end + 1;
      const tag = code.slice(i, stop);
      const m = /^(<\/?[\w:-]+|<[!?][^\s>]*)([\s\S]*?)(\/?>?)$/.exec(tag);
      if (m) {
        out.push({ k: 'tag', s: m[1] ?? '' });
        let rest = m[2] ?? '';
        while (rest.length > 0) {
          const attr = /^(\s+)([\w:@.-]+)(=)?("[^"]*"|'[^']*'|[^\s"'>]+)?/.exec(rest);
          if (!attr) {
            out.push({ k: 'plain', s: rest });
            break;
          }
          out.push({ k: 'plain', s: attr[1] ?? '' });
          out.push({ k: 'key', s: attr[2] ?? '' });
          if (attr[3]) out.push({ k: 'plain', s: attr[3] });
          if (attr[4]) out.push({ k: 'str', s: attr[4] });
          rest = rest.slice(attr[0].length);
        }
        out.push({ k: 'tag', s: m[3] ?? '' });
      } else {
        out.push({ k: 'tag', s: tag });
      }
      i = stop;
      continue;
    }
    out.push({ k: 'plain', s: code[i]! });
    i += 1;
  }
  return out;
}

function diff(code: string): Token[] {
  const out: Token[] = [];
  const lines = code.split('\n');
  lines.forEach((line, n) => {
    const nl = n < lines.length - 1 ? '\n' : '';
    if (/^(\+\+\+|---|diff |index )/.test(line)) out.push({ k: 'meta', s: line + nl });
    else if (line.startsWith('@@')) out.push({ k: 'tag', s: line + nl });
    else if (line.startsWith('+')) out.push({ k: 'add', s: line + nl });
    else if (line.startsWith('-')) out.push({ k: 'del', s: line + nl });
    else out.push({ k: 'plain', s: line + nl });
  });
  return out;
}
