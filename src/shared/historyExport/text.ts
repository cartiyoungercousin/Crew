// Small text helpers for the history export

const INVISIBLE_RANGES: readonly (readonly [number, number])[] = [
  [0x00, 0x08],
  [0x0b, 0x0c],
  [0x0e, 0x1f],
  [0x7f, 0x9f],
  [0x200b, 0x200f],
  [0x202a, 0x202e],
  [0x2060, 0x2064],
  [0x2066, 0x2069],
  [0xfeff, 0xfeff],
];
const INVISIBLE = new RegExp(
  `[${INVISIBLE_RANGES.map(([a, b]) => `\\u{${a.toString(16)}}-\\u{${b.toString(16)}}`).join('')}]`,
  'gu',
);
// One line: control and invisible characters dropped, whitespace (newlines too) collapsed, trimmed.
export function plainLine(text: string): string {
  return text.replace(INVISIBLE, '').replace(/\s+/g, ' ').trim();
}

const length = (text: string): number => Array.from(text).length;
const head = (text: string, n: number): string => Array.from(text).slice(0, n).join('');

export function clip(text: string, max: number): string {
  const line = plainLine(text);
  if (length(line) <= max) return line;
  return `${head(line, Math.max(0, max - 1)).trimEnd()}…`;
}

export function wrapLines(text: string, width: number, maxLines: number): string[] {
  const lines: string[] = [];
  let current = '';
  for (const word of plainLine(text).split(' ').filter(Boolean)) {
    let rest = word;
    while (length(rest) > width) {
      if (current !== '') lines.push(current);
      current = '';
      lines.push(head(rest, width));
      rest = Array.from(rest).slice(width).join('');
    }
    if (current === '') current = rest;
    else if (length(current) + 1 + length(rest) <= width) current += ` ${rest}`;
    else {
      lines.push(current);
      current = rest;
    }
  }
  if (current !== '') lines.push(current);
  if (lines.length <= maxLines) return lines;
  const out = lines.slice(0, maxLines);
  const last = out[maxLines - 1] ?? '';
  out[maxLines - 1] = `${head(last, Math.max(1, width - 1)).trimEnd()}…`;
  return out;
}

const MERMAID_ENTITY: Readonly<Record<string, string>> = {
  '"': '#quot;',
  '#': '#35;',
  '&': '#amp;',
  '<': '#lt;',
  '>': '#gt;',
  '`': '#96;',
  '[': '#91;',
  ']': '#93;',
  '{': '#123;',
  '}': '#125;',
  '|': '#124;',
  ';': '#59;',
  '%': '#37;',
  '\\': '#92;',
};

export function mermaidText(text: string): string {
  let out = '';
  for (const ch of plainLine(text)) out += MERMAID_ENTITY[ch] ?? ch;
  return out;
}

const HTML_ENTITY: Readonly<Record<string, string>> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

// Text for HTML (and SVG) content or a quoted attribute.
export function htmlText(text: string): string {
  return text.replace(INVISIBLE, '').replace(/[&<>"']/g, (c) => HTML_ENTITY[c] ?? c);
}

export function mdText(text: string): string {
  return plainLine(text)
    .replace(/[&<>]/g, (c) => HTML_ENTITY[c] ?? c)
    .replace(/([\\`*_[\]|~$])/g, '\\$1')
    .replace(/^([#+-])/, '\\$1')
    .replace(/^(\d+)\./, '$1\\.');
}

export function codeSpan(text: string): string {
  const line = plainLine(text);
  const longest = Math.max(0, ...(line.match(/`+/g) ?? []).map((m) => m.length));
  const fence = '`'.repeat(longest + 1);
  const pad = line.startsWith('`') || line.endsWith('`') ? ' ' : '';
  return `${fence}${pad}${line}${pad}${fence}`;
}

export function slug(text: string, max = 40): string {
  return plainLine(text)
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^[-.]+|[-.]+$/g, '')
    .slice(0, max)
    .replace(/-+$/, '');
}
