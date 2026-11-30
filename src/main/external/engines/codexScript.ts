// Codex's "script" tool, read as text.

export interface ScriptCall {
  // the tool's own name ("exec_command", "apply_patch"), without a namespace in front of it.
  name: string;
  // Its first argument when that is a plain literal: an object's fields, or `{ input }` for a text.
  args: Record<string, unknown>;
}

const MAX_CALLS = 20;
/** deepest nesting read in an argument */
const MAX_DEPTH = 8;
const UNKNOWN = Symbol('unknown');

class Reader {
  constructor(
    private readonly src: string,
    public at: number,
  ) {}

  space(): void {
    for (;;) {
      const m = this.src
        .slice(this.at, this.at + 2000)
        .match(/^(?:\s+|\/\/[^\n]*|\/\*[\s\S]*?\*\/)/);
      if (!m) return;
      this.at += m[0].length;
    }
  }

  value(depth = 0): unknown {
    this.space();
    const ch = this.src[this.at];
    if (ch === '"' || ch === "'" || ch === '`') return this.text(ch);
    if (depth < MAX_DEPTH && ch === '{') return this.object(depth);
    if (depth < MAX_DEPTH && ch === '[') return this.array(depth);
    const word = this.src
      .slice(this.at, this.at + 40)
      .match(/^(?:-?\d[\d_]*(?:\.\d+)?|true|false|null)(?![\w$.])/)?.[0];
    if (word === undefined) return UNKNOWN;
    this.at += word.length;
    if (word === 'true') return true;
    if (word === 'false') return false;
    if (word === 'null') return null;
    return Number(word.replace(/_/g, ''));
  }

  private text(quote: string): unknown {
    let out = '';
    let i = this.at + 1;
    for (; i < this.src.length; i++) {
      const ch = this.src[i] as string;
      if (ch === quote) {
        this.at = i + 1;
        return out;
      }
      if (ch === '\\') {
        const next = this.src[++i] ?? '';
        if (next === 'u' || next === 'x') {
          const hex = this.src
            .slice(i + 1, i + 10)
            .match(
              next === 'x' ? /^[0-9a-fA-F]{2}/ : /^(?:[0-9a-fA-F]{4}|\{[0-9a-fA-F]{1,6}\})/,
            )?.[0];
          if (hex) {
            const code = parseInt(hex.replace(/[{}]/g, ''), 16);
            if (code <= 0x10ffff) out += String.fromCodePoint(code);
            i += hex.length;
          }
        } else if (next === '\r' && this.src[i + 1] === '\n') i += 1;
        else if (next !== '\n')
          out +=
            (
              { n: '\n', t: '\t', r: '\r', b: '\b', f: '\f', v: '\v', '0': '\0' } as Record<
                string,
                string
              >
            )[next] ?? next;
      } else if (quote === '`' && ch === '$' && this.src[i + 1] === '{') {
        // a filled-in part: shown as an ellipsis, skipped to its closing brace
        let depth = 1;
        i += 2;
        for (; i < this.src.length && depth > 0; i++) {
          if (this.src[i] === '{') depth += 1;
          else if (this.src[i] === '}') depth -= 1;
        }
        i -= 1;
        out += '…';
      } else if (ch === '\n' && quote !== '`') break;
      else out += ch;
    }
    this.at = this.src.length;
    return UNKNOWN;
  }

  private skip(): void {
    let depth = 0;
    while (this.at < this.src.length) {
      const ch = this.src[this.at] as string;
      if (ch === '"' || ch === "'" || ch === '`') {
        this.text(ch);
        continue;
      }
      if (depth === 0 && (ch === ',' || ch === '}' || ch === ']' || ch === ')')) return;
      if (ch === '{' || ch === '[' || ch === '(') depth += 1;
      else if (ch === '}' || ch === ']' || ch === ')') depth -= 1;
      this.at += 1;
    }
  }

  private object(depth: number): unknown {
    const out: Record<string, unknown> = {};
    this.at += 1;
    while (this.at < this.src.length) {
      this.space();
      const ch = this.src[this.at];
      if (ch === '}') {
        this.at += 1;
        return out;
      }
      if (ch === ',') {
        this.at += 1;
        continue;
      }
      let key: unknown;
      if (ch === '"' || ch === "'") key = this.text(ch);
      else {
        key = this.src.slice(this.at, this.at + 100).match(/^[A-Za-z_$][\w$]*/)?.[0];
        if (typeof key === 'string') this.at += key.length;
      }
      this.space();
      if (typeof key === 'string' && this.src[this.at] === ':') {
        this.at += 1;
        const value = this.value(depth + 1);
        this.space();
        const end = this.src[this.at];
        // "a" + b: the literal is only a part of the value, so the value is not known
        if (value !== UNKNOWN && (end === ',' || end === '}')) {
          if (key !== '__proto__') out[key] = value;
          continue;
        }
      }
      const before = this.at;
      this.skip();
      if (this.at === before && this.src[this.at] !== '}' && this.src[this.at] !== ',')
        this.at += 1;
    }
    return UNKNOWN;
  }

  private array(depth: number): unknown {
    const out: unknown[] = [];
    this.at += 1;
    while (this.at < this.src.length) {
      this.space();
      const ch = this.src[this.at];
      if (ch === ']') {
        this.at += 1;
        return out;
      }
      if (ch === ',') {
        this.at += 1;
        continue;
      }
      const value = this.value(depth + 1);
      if (value !== UNKNOWN) out.push(value);
      const before = this.at;
      this.skip();
      if (value === UNKNOWN && this.at === before) this.at += 1;
    }
    return UNKNOWN;
  }
}

/** `message_user__request_user_input` -> `request_user_input`; an MCP tool keeps its whole name */
const plainName = (name: string): string =>
  name.startsWith('mcp__') ? name : (name.split('__').pop() ?? name);

export function scriptCalls(source: string): ScriptCall[] {
  const out: ScriptCall[] = [];
  const find = /\btools\s*(?:\.\s*([A-Za-z_$][\w$]*)|\[\s*["']([^"']{1,120})["']\s*\])\s*\(/g;
  let from = 0;
  for (const m of source.matchAll(find)) {
    if (out.length >= MAX_CALLS) break;
    if (m.index < from) continue;
    const reader = new Reader(source, m.index + m[0].length);
    const value = reader.value();
    const args =
      typeof value === 'string'
        ? { input: value }
        : typeof value === 'object' && value !== null && !Array.isArray(value)
          ? (value as Record<string, unknown>)
          : {};
    out.push({ name: plainName(m[1] ?? m[2] ?? ''), args });
    // go on after the argument, so a "tools.x(" inside a command's own text is not taken for a call
    if (value !== UNKNOWN) from = reader.at;
  }
  return out;
}

export function scriptYieldMs(source: string): number | undefined {
  const pragma = source.match(/^[ \t]*\/\/ @\w+:([^\n]*)/)?.[1];
  const ms = pragma?.match(/"yield_time_ms"\s*:\s*(\d+)/)?.[1];
  return ms === undefined ? undefined : Number(ms);
}

export const runsStraight = (source: string): boolean =>
  !/=>|\b(?:for|while|do|function|setTimeout)\b/.test(source);

export type ScriptStatus = 'running' | 'completed' | 'failed';

export function scriptResult(
  text: string,
): { status: ScriptStatus; cell: string | null; body: string } | null {
  const m = text.match(
    /^Script (?:(running) with cell ID (\S+)|(completed|failed|terminated))[^\n]*(?:\n|$)/,
  );
  if (!m) return null;
  const body = text
    .slice(m[0].length)
    .replace(/^Wall time[^\n]*\n?/, '')
    .replace(/^Output:\n?/, '');
  if (m[1]) return { status: 'running', cell: m[2] ?? null, body };
  return { status: m[3] === 'completed' ? 'completed' : 'failed', cell: null, body };
}
