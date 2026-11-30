export type Inline =
  | { t: 'text'; s: string }
  | { t: 'code'; s: string }
  | { t: 'strong'; c: Inline[] }
  | { t: 'em'; c: Inline[] }
  | { t: 'del'; c: Inline[] }
  | { t: 'link'; href: string; c: Inline[] }
  | { t: 'image'; alt: string; src: string }
  | { t: 'br' };

export interface ListItem {
  task: boolean | null;
  blocks: Block[];
}

export type Align = 'left' | 'center' | 'right' | null;

export type Block =
  | { t: 'heading'; level: 1 | 2 | 3 | 4 | 5 | 6; c: Inline[] }
  | { t: 'para'; c: Inline[] }
  | { t: 'code'; lang: string; s: string }
  | { t: 'quote'; blocks: Block[] }
  | { t: 'list'; ordered: boolean; start: number; items: ListItem[] }
  | { t: 'hr' }
  | { t: 'table'; align: Align[]; head: Inline[][]; rows: Inline[][][] };

export const MAX_MARKDOWN_CHARS = 2_000_000;
const MAX_DEPTH = 8;

// Block starts are read by small functions, not by one regular expression each
const HR = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const QUOTE = /^ {0,3}>\s?(.*)$/;
const LIST = /^(\s*)([-*+]|\d{1,9}[.)])[ \t]+(.*)$/;
const DELIMITER = /^\s*(?:\|\s*)?:?-+:?\s*(?:\|\s*:?-+:?\s*)*(?:\|\s*)?$/;

const isSpace = (ch: string | undefined): boolean => ch !== undefined && /\s/.test(ch);

function matchFence(line: string): { mark: string; lang: string } | null {
  let i = 0;
  while (i < 3 && line[i] === ' ') i += 1;
  const ch = line[i];
  if (ch !== '`' && ch !== '~') return null;
  let j = i;
  while (line[j] === ch) j += 1;
  if (j - i < 3 || line.indexOf('`', j) !== -1) return null;
  let k = j;
  while (isSpace(line[k])) k += 1;
  let m = k;
  while (m < line.length && /[\w+#.-]/.test(line[m]!)) m += 1;
  return { mark: line.slice(i, j), lang: line.slice(k, m) };
}

function matchHeading(line: string): { level: 1 | 2 | 3 | 4 | 5 | 6; text: string } | null {
  let i = 0;
  while (i < 3 && line[i] === ' ') i += 1;
  let n = 0;
  while (line[i + n] === '#') n += 1;
  if (n === 0) return null;
  const rest = line.slice(i + n);
  if (n > 6) {
    // seven or more: only a line of `#` (and spaces) is read as an empty heading
    return /^\s*$/.test(rest) ? { level: 6, text: '' } : null;
  }
  if (rest !== '' && !isSpace(rest[0])) return null;
  let start = 0;
  while (isSpace(rest[start])) start += 1;
  let end = rest.length;
  while (end > start && isSpace(rest[end - 1])) end -= 1;
  while (end > start && rest[end - 1] === '#') end -= 1;
  while (end > start && isSpace(rest[end - 1])) end -= 1;
  return { level: n as 1 | 2 | 3 | 4 | 5 | 6, text: rest.slice(start, end) };
}

const isBlank = (line: string): boolean => line.trim() === '';

function indentOf(line: string): number {
  let n = 0;
  for (const ch of line) {
    if (ch === ' ') n += 1;
    else if (ch === '\t') n += 4;
    else break;
  }
  return n;
}

function dedent(line: string, by: number): string {
  let removed = 0;
  let i = 0;
  while (i < line.length && removed < by) {
    if (line[i] === ' ') removed += 1;
    else if (line[i] === '\t') removed += 4;
    else break;
    i += 1;
  }
  return line.slice(i);
}

function startsBlock(line: string): boolean {
  return (
    matchFence(line) !== null ||
    matchHeading(line) !== null ||
    HR.test(line) ||
    QUOTE.test(line) ||
    LIST.test(line)
  );
}

function splitRow(line: string): string[] {
  let text = line.trim();
  if (text.startsWith('|')) text = text.slice(1);
  if (text.endsWith('|') && !text.endsWith('\\|')) text = text.slice(0, -1);
  const cells: string[] = [];
  let cell = '';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (ch === '\\' && text[i + 1] === '|') {
      cell += '|';
      i += 1;
    } else if (ch === '|') {
      cells.push(cell.trim());
      cell = '';
    } else {
      cell += ch;
    }
  }
  cells.push(cell.trim());
  return cells;
}

function alignOf(cell: string): Align {
  const c = cell.trim();
  const left = c.startsWith(':');
  const right = c.endsWith(':');
  return left && right ? 'center' : right ? 'right' : left ? 'left' : null;
}

export function parseMarkdown(source: string): Block[] {
  const text = source.length > MAX_MARKDOWN_CHARS ? source.slice(0, MAX_MARKDOWN_CHARS) : source;
  return blocks(text.replace(/\r\n?/g, '\n').split('\n'), 0);
}

function blocks(lines: string[], depth: number): Block[] {
  const out: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    if (isBlank(line)) {
      i += 1;
      continue;
    }
    if (depth >= MAX_DEPTH) {
      out.push({ t: 'para', c: [{ t: 'text', s: line.trim() }] });
      i += 1;
      continue;
    }

    const fence = matchFence(line);
    if (fence) {
      const mark = fence.mark;
      const body: string[] = [];
      const lead = indentOf(line);
      i += 1;
      while (i < lines.length) {
        const l = lines[i]!;
        const close = /^ {0,3}(`{3,}|~{3,})\s*$/.exec(l);
        if (close && close[1]![0] === mark[0] && close[1]!.length >= mark.length) {
          i += 1;
          break;
        }
        body.push(dedent(l, Math.min(lead, 3)));
        i += 1;
      }
      out.push({ t: 'code', lang: fence.lang.toLowerCase(), s: body.join('\n') });
      continue;
    }

    const heading = matchHeading(line);
    if (heading) {
      out.push({ t: 'heading', level: heading.level, c: inline(heading.text) });
      i += 1;
      continue;
    }

    if (HR.test(line)) {
      out.push({ t: 'hr' });
      i += 1;
      continue;
    }

    if (
      line.includes('|') &&
      i + 1 < lines.length &&
      DELIMITER.test(lines[i + 1]!) &&
      lines[i + 1]!.includes('-')
    ) {
      const head = splitRow(line);
      const delimiter = splitRow(lines[i + 1]!);
      if (head.length === delimiter.length) {
        const rows: Inline[][][] = [];
        i += 2;
        while (i < lines.length && !isBlank(lines[i]!) && lines[i]!.includes('|')) {
          const cells = splitRow(lines[i]!);
          rows.push(head.map((_, k) => inline(cells[k] ?? '')));
          i += 1;
        }
        out.push({
          t: 'table',
          align: delimiter.map(alignOf),
          head: head.map((h) => inline(h)),
          rows,
        });
        continue;
      }
    }

    if (QUOTE.test(line)) {
      const body: string[] = [];
      while (i < lines.length && !isBlank(lines[i]!)) {
        const q = QUOTE.exec(lines[i]!);
        if (q) body.push(q[1] ?? '');
        else if (startsBlock(lines[i]!)) break;
        else body.push(lines[i]!); // a lazy continuation line
        i += 1;
      }
      out.push({ t: 'quote', blocks: blocks(body, depth + 1) });
      continue;
    }

    const first = LIST.exec(line);
    if (first) {
      const ordered = /\d/.test(first[2]!);
      const base = indentOf(line);
      const markerKind = ordered ? first[2]!.slice(-1) : first[2]!;
      const items: ListItem[] = [];
      const start = ordered ? Number.parseInt(first[2]!, 10) : 1;
      while (i < lines.length) {
        const m = LIST.exec(lines[i]!);
        if (!m || indentOf(lines[i]!) !== base) break;
        const sameKind =
          /\d/.test(m[2]!) === ordered && (ordered ? m[2]!.slice(-1) : m[2]!) === markerKind;
        if (!sameKind) break;
        const content = [m[3] ?? ''];
        const width = base + m[2]!.length + 1;
        i += 1;
        // the item goes on while lines are indented deeper (or blank lines lead to such a line)
        while (i < lines.length) {
          const l = lines[i]!;
          if (isBlank(l)) {
            let j = i;
            while (j < lines.length && isBlank(lines[j]!)) j += 1;
            if (j < lines.length && indentOf(lines[j]!) > base) {
              for (let k = i; k < j; k++) content.push('');
              i = j;
              continue;
            }
            break;
          }
          if (indentOf(l) > base) {
            content.push(dedent(l, Math.min(width, indentOf(l))));
            i += 1;
            continue;
          }
          break;
        }
        let task: boolean | null = null;
        const box = /^\[([ xX])\][ \t]+/.exec(content[0] ?? '');
        if (box) {
          task = box[1] !== ' ';
          content[0] = (content[0] ?? '').slice(box[0].length);
        }
        items.push({ task, blocks: blocks(content, depth + 1) });
      }
      out.push({ t: 'list', ordered, start, items });
      continue;
    }

    // a paragraph: lines up to a blank line or the start of another block
    const para: string[] = [line.trim()];
    i += 1;
    while (i < lines.length && !isBlank(lines[i]!) && !startsBlock(lines[i]!)) {
      para.push(lines[i]!.trim());
      i += 1;
    }
    out.push({ t: 'para', c: inline(para.join('\n')) });
  }
  return out;
}

const ESCAPABLE = /[\\`*_{}[\]()#+\-.!|~<>]/;

interface Budget {
  left: number;
}
const newBudget = (length: number): Budget => ({ left: 16 * length + 2000 });

export function inline(
  source: string,
  depth = 0,
  budget: Budget = newBudget(source.length),
): Inline[] {
  const out: Inline[] = [];
  let buf = '';
  const flush = (): void => {
    if (buf !== '') out.push({ t: 'text', s: buf });
    buf = '';
  };
  let i = 0;
  const s = source;
  while (i < s.length) {
    const ch = s[i]!;
    if (ch === '\\' && i + 1 < s.length && ESCAPABLE.test(s[i + 1]!)) {
      buf += s[i + 1];
      i += 2;
      continue;
    }
    if (ch === '\n') {
      // two spaces before a line end is a hard break
      let spaces = 0;
      while (spaces < i && s[i - 1 - spaces] === ' ') spaces += 1;
      if (spaces >= 2 && buf.length >= spaces) {
        buf = buf.slice(0, buf.length - spaces);
        flush();
        out.push({ t: 'br' });
      } else {
        buf += ' ';
      }
      i += 1;
      continue;
    }
    if (ch === '`') {
      let runEnd = i;
      while (s[runEnd] === '`') runEnd += 1;
      const run = s.slice(i, runEnd);
      const close = s.indexOf(run, i + run.length);
      budget.left -= (close === -1 ? s.length : close) - i;
      if (close > i + run.length - 1 && !(s[close + run.length] === '`')) {
        flush();
        out.push({ t: 'code', s: s.slice(i + run.length, close).replace(/^ (.*) $/s, '$1') });
        i = close + run.length;
        continue;
      }
      buf += run;
      i += run.length;
      continue;
    }
    if (depth < 4) {
      if (ch === '!' && s[i + 1] === '[') {
        const m = readLink(s, i + 1, true, budget);
        if (m) {
          flush();
          out.push({ t: 'image', alt: m.label, src: m.url });
          i = m.end;
          continue;
        }
      }
      if (ch === '[') {
        const m = readLink(s, i, false, budget);
        if (m) {
          flush();
          out.push({ t: 'link', href: m.url, c: inline(m.label, depth + 1, budget) });
          i = m.end;
          continue;
        }
      }
      if (ch === '<') {
        const m = /^<((?:https?:\/\/|mailto:)[^\s<>]+)>/.exec(s.slice(i));
        if (m) {
          flush();
          out.push({ t: 'link', href: m[1] ?? '', c: [{ t: 'text', s: m[1] ?? '' }] });
          i += m[0].length;
          continue;
        }
      }
      if (ch === '*' || ch === '_' || ch === '~') {
        const double = s[i + 1] === ch;
        const mark = ch === '~' ? (double ? '~~' : '') : double ? ch + ch : ch;
        if (mark !== '' && canOpen(s, i, mark.length)) {
          const close = findClose(s, i + mark.length, mark, budget);
          if (close > 0) {
            flush();
            const c = inline(s.slice(i + mark.length, close), depth + 1, budget);
            out.push(
              mark === '~~'
                ? { t: 'del', c }
                : mark.length === 2
                  ? { t: 'strong', c }
                  : { t: 'em', c },
            );
            i = close + mark.length;
            continue;
          }
        }
      }
      const url =
        ch === 'h' && (i === 0 || /[\s(]/.test(s[i - 1]!))
          ? /^https?:\/\/[^\s<>)\]]+[^\s<>)\].,;:!?'"]/.exec(s.slice(i))
          : null;
      if (url) {
        flush();
        out.push({ t: 'link', href: url[0], c: [{ t: 'text', s: url[0] }] });
        i += url[0].length;
        continue;
      }
    }
    buf += ch;
    i += 1;
  }
  flush();
  return out;
}

function readLink(
  s: string,
  at: number,
  image: boolean,
  budget: Budget,
): { label: string; url: string; end: number } | null {
  if (budget.left < 0) return null;
  let j = at + 1;
  while (j < s.length && s[j] !== ']') {
    if (!image && s[j] === '\\') {
      if (s[j + 1] === undefined || s[j + 1] === '\n') break; // a backslash needs something after it on the same line
      j += 2;
    } else j += 1;
  }
  budget.left -= j - at;
  if (s[j] !== ']' || s[j + 1] !== '(' || budget.left < 0) return null;
  const label = s.slice(at + 1, j);
  let k = j + 2;
  while (isSpace(s[k])) k += 1;
  const urlStart = k;
  while (k < s.length && s[k] !== ')' && !isSpace(s[k])) k += 1;
  budget.left -= k - j;
  const url = s.slice(urlStart, k);
  let m = k;
  while (isSpace(s[m])) m += 1;
  if (m > k && s[m] === '"') {
    const close = s.indexOf('"', m + 1);
    budget.left -= (close === -1 ? s.length : close) - m;
    if (close !== -1) {
      let n = close + 1;
      while (isSpace(s[n])) n += 1;
      if (s[n] === ')' && budget.left >= 0) return { label, url, end: n + 1 };
    }
  }
  return s[m] === ')' && budget.left >= 0 ? { label, url, end: m + 1 } : null;
}

// An opening mark is followed by something that is not a space (and, for "_", does not sit inside a
// word).
function canOpen(s: string, at: number, len: number): boolean {
  const after = s[at + len];
  if (after === undefined || /\s/.test(after)) return false;
  if (s[at] === '_' && at > 0 && /\w/.test(s[at - 1]!)) return false;
  return true;
}

function findClose(s: string, from: number, mark: string, budget: Budget): number {
  for (let j = from; j < s.length; j++) {
    if (budget.left-- < 0) return -1;
    if (s[j] === '\\') {
      j += 1;
      continue;
    }
    if (s[j] === '`') {
      let runEnd = j;
      while (s[runEnd] === '`') runEnd += 1;
      const run = s.slice(j, runEnd);
      const end = s.indexOf(run, j + run.length);
      budget.left -= (end === -1 ? s.length : end) - j;
      if (end > 0) {
        j = end + run.length - 1;
        continue;
      }
    }
    if (s.startsWith(mark, j) && j > from && !/\s/.test(s[j - 1]!)) {
      if (mark.length === 1 && s[j + 1] === mark) {
        j += 1; // a doubled mark inside a single one
        continue;
      }
      if (mark === '_' && j + 1 < s.length && /\w/.test(s[j + 1]!)) continue;
      return j;
    }
  }
  return -1;
}

export function inlineText(parts: readonly Inline[]): string {
  return parts
    .map((p) => {
      switch (p.t) {
        case 'text':
        case 'code':
          return p.s;
        case 'image':
          return p.alt;
        case 'br':
          return ' ';
        default:
          return inlineText(p.c);
      }
    })
    .join('');
}
