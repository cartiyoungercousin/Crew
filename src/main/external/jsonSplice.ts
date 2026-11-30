// Edit a JSON text in place, touching only the spans that change

export interface Span {
  start: number;
  end: number;
}

export interface Member extends Span {
  key: string;
  value: Node;
}

export type Node =
  | (Span & { kind: 'object'; members: Member[] })
  | (Span & { kind: 'array'; elements: Node[] })
  | (Span & { kind: 'value' });

export interface Edit extends Span {
  text: string;
}

export function locate(text: string): Node {
  let i = 0;
  const ws = () => {
    while (i < text.length && /\s/.test(text[i] ?? '')) i++;
  };
  const string = (): string => {
    const begin = i;
    i++;
    while (i < text.length && text[i] !== '"') i += text[i] === '\\' ? 2 : 1;
    i++; // closing quote
    return JSON.parse(text.slice(begin, i)) as string;
  };
  const value = (): Node => {
    ws();
    const start = i;
    const c = text[i];
    if (c === '{') {
      i++;
      const members: Member[] = [];
      for (;;) {
        ws();
        if (text[i] === '}') break;
        if (text[i] === ',') {
          i++;
          continue;
        }
        const memberStart = i;
        const key = string();
        ws();
        i++;
        const child = value();
        members.push({ key, value: child, start: memberStart, end: child.end });
      }
      i++;
      return { kind: 'object', start, end: i, members };
    }
    if (c === '[') {
      i++;
      const elements: Node[] = [];
      for (;;) {
        ws();
        if (text[i] === ']') break;
        if (text[i] === ',') {
          i++;
          continue;
        }
        elements.push(value());
      }
      i++;
      return { kind: 'array', start, end: i, elements };
    }
    if (c === '"') {
      string();
      return { kind: 'value', start, end: i };
    }
    while (i < text.length && !/[\s,\]}]/.test(text[i] ?? '')) i++;
    return { kind: 'value', start, end: i };
  };
  return value();
}

function lineIndent(text: string, index: number): string {
  const lineStart = text.lastIndexOf('\n', index - 1) + 1;
  return text.slice(lineStart).match(/^[ \t]*/)?.[0] ?? '';
}

const multiline = (text: string, from: number, to: number) => text.slice(from, to).includes('\n');

export interface Style {
  /** One level of indentation: " ", " " or "\t" */
  unit: string;
  eol: '\n' | '\r\n';
}

// Pretty JSON for a new value whose first line is already positioned, continuation lines at
// `indent`.
function pretty(value: unknown, indent: string, style: Style): string {
  const lines = JSON.stringify(value, null, style.unit).split('\n');
  return lines.join(style.eol + indent);
}

export function appendChildren(text: string, container: Node, items: Item[], style: Style): Edit {
  if (container.kind === 'value') throw new Error('not a container');
  const open = container.start;
  const close = container.end - 1;
  const children: Span[] = container.kind === 'object' ? container.members : container.elements;
  const baseIndent = lineIndent(text, open);

  if (children.length === 0) {
    const inner = baseIndent + style.unit;
    const body = items.map((item) => inner + item.text(inner, style)).join(',' + style.eol);
    return {
      start: open + 1,
      end: close,
      text: style.eol + body + style.eol + baseIndent,
    };
  }
  const first = children[0]!;
  const last = children[children.length - 1]!;
  const onOwnLines = multiline(text, open, first.start);
  if (onOwnLines) {
    const indent = lineIndent(text, first.start);
    return {
      start: last.end,
      end: last.end,
      text: items.map((item) => ',' + style.eol + indent + item.text(indent, style)).join(''),
    };
  }
  return {
    start: last.end,
    end: last.end,
    text: items.map((item) => ', ' + item.compact()).join(''),
  };
}

export interface Item {
  text: (indent: string, style: Style) => string;
  compact: () => string;
}

export function memberItem(key: string, value: unknown): Item {
  return {
    text: (indent, style) => `${JSON.stringify(key)}: ${pretty(value, indent, style)}`,
    compact: () => `${JSON.stringify(key)}: ${JSON.stringify(value)}`,
  };
}

export function elementItem(value: unknown): Item {
  return {
    text: (indent, style) => pretty(value, indent, style),
    compact: () => JSON.stringify(value),
  };
}

export function removeChildren(container: Node, indexes: number[]): Edit[] {
  if (container.kind === 'value') throw new Error('not a container');
  const children: Span[] = container.kind === 'object' ? container.members : container.elements;
  const remove = new Set(indexes);
  const edits: Edit[] = [];
  if (remove.size === children.length) {
    edits.push({ start: container.start + 1, end: container.end - 1, text: '' });
    return edits;
  }
  let lastKept = -1;
  children.forEach((_, i) => {
    if (!remove.has(i)) lastKept = i;
  });
  // A run of removed children at the end goes together with the comma that followed the last kept
  // one.
  const trailingFrom = lastKept + 1;
  if (trailingFrom < children.length) {
    edits.push({
      start: children[lastKept]!.end,
      end: children[children.length - 1]!.end,
      text: '',
    });
  }
  for (let i = 0; i < trailingFrom; i++) {
    if (!remove.has(i)) continue;
    edits.push({ start: children[i]!.start, end: children[i + 1]!.start, text: '' });
  }
  return edits;
}

// Apply non-overlapping edits (any order).
export function applyEdits(text: string, edits: Edit[]): string {
  const sorted = [...edits].sort((a, b) => b.start - a.start || b.end - a.end);
  let result = text;
  let floor = Number.POSITIVE_INFINITY;
  for (const edit of sorted) {
    if (edit.end > floor) throw new Error('overlapping edits');
    result = result.slice(0, edit.start) + edit.text + result.slice(edit.end);
    floor = edit.start;
  }
  return result;
}
