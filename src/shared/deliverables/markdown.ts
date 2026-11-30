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

const FENCE = /^ {0,3}(`{3,}|~{3,})\s*([\w+#.-]*)[^`]*$/;
const HEADING = /^ {0,3}(#{1,6})(?:\s+(.*?))?\s*#*\s*$/;
const HR = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const QUOTE = /^ {0,3}>\s?(.*)$/;
const LIST = /^(\s*)([-*+]|\d{1,9}[.)])[ \t]+(.*)$/;
const DELIMITER = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;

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

// Does this line start a block that ends a paragraph?
function startsBlock(line: string): boolean {
  return (
    FENCE.test(line) || HEADING.test(line) || HR.test(line) || QUOTE.test(line) || LIST.test(line)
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

    const fence = FENCE.exec(line);
    if (fence) {
      const mark = fence[1]!;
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
      out.push({ t: 'code', lang: (fence[2] ?? '').toLowerCase(), s: body.join('\n') });
      continue;
    }

    const heading = HEADING.exec(line);
    if (heading) {
      out.push({
        t: 'heading',
        level: heading[1]!.length as 1 | 2 | 3 | 4 | 5 | 6,
        c: inline(heading[2] ?? ''),
      });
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
        else body.push(lines[i]!);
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

export function inline(source: string, depth = 0): Inline[] {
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
      // two spaces before a line end is a hard break; otherwise the line end reads as a space
      if (/ {2,}$/.test(buf)) {
        buf = buf.replace(/ +$/, '');
        flush();
        out.push({ t: 'br' });
      } else {
        buf += ' ';
      }
      i += 1;
      continue;
    }
    if (ch === '`') {
      const run = /^`+/.exec(s.slice(i))![0];
      const close = s.indexOf(run, i + run.length);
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
        const m = /^!\[([^\]]*)\]\(\s*([^)\s]*)(?:\s+"[^"]*")?\s*\)/.exec(s.slice(i));
        if (m) {
          flush();
          out.push({ t: 'image', alt: m[1] ?? '', src: m[2] ?? '' });
          i += m[0].length;
          continue;
        }
      }
      if (ch === '[') {
        const m = /^\[((?:[^\]\\]|\\.)*)\]\(\s*([^)\s]*)(?:\s+"[^"]*")?\s*\)/.exec(s.slice(i));
        if (m) {
          flush();
          out.push({ t: 'link', href: m[2] ?? '', c: inline(m[1] ?? '', depth + 1) });
          i += m[0].length;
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
          const close = findClose(s, i + mark.length, mark);
          if (close > 0) {
            flush();
            const c = inline(s.slice(i + mark.length, close), depth + 1);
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
      const url = /^https?:\/\/[^\s<>)\]]+[^\s<>)\].,;:!?'"]/.exec(s.slice(i));
      if (url && (i === 0 || /[\s(]/.test(s[i - 1]!))) {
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

function canOpen(s: string, at: number, len: number): boolean {
  const after = s[at + len];
  if (after === undefined || /\s/.test(after)) return false;
  if (s[at] === '_' && at > 0 && /\w/.test(s[at - 1]!)) return false;
  return true;
}

function findClose(s: string, from: number, mark: string): number {
  for (let j = from; j < s.length; j++) {
    if (s[j] === '\\') {
      j += 1;
      continue;
    }
    if (s[j] === '`') {
      const run = /^`+/.exec(s.slice(j))![0];
      const end = s.indexOf(run, j + run.length);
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

/** The plain words of some inline marks (for a title, a tooltip, a table cell's sort) */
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
