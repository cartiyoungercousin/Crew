import { HELPER_TRANSCRIPT_MAX_ITEMS, type HelperTranscriptItem } from '@shared/helperAgents';
import { toolTarget } from '../agents/cli/streamParser';
import { outputTail, MAX_LINE_BYTES } from './transcriptParser';
import { replyText } from './transcriptDiscovery';

// Longest text an entry keeps (a long reply is cut at its end).
export const HELPER_TEXT_MAX = 4000;
export const HELPER_OUTPUT_MAX = 600;
const MAX_TARGET = 200;

const asRecord = (v: unknown): Record<string, unknown> | undefined =>
  typeof v === 'object' && v !== null && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : undefined;
const asString = (v: unknown): string | undefined =>
  typeof v === 'string' && v !== '' ? v : undefined;
const clip = (text: string, max: number) =>
  text.length > max ? text.slice(0, max - 1).trimEnd() + '…' : text;

const WRAPPERS =
  /<(system-reminder|command-name|command-message|command-args|local-command-stdout|local-command-caveat)\b[^>]*>[\s\S]*?<\/\1>/gi;

function userWords(content: unknown): string | null {
  let raw: string | null = null;
  if (typeof content === 'string') raw = content;
  else if (Array.isArray(content)) {
    const parts: string[] = [];
    for (const block of content) {
      const b = asRecord(block);
      if (b?.type === 'text' && typeof b.text === 'string') parts.push(b.text);
    }
    raw = parts.length > 0 ? parts.join('\n\n') : null;
  }
  if (raw === null) return null;
  const text = raw.replace(WRAPPERS, ' ').trim();
  return text === '' ? null : text;
}

function resultText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((block) => asString(asRecord(block)?.text) ?? '')
      .filter(Boolean)
      .join('\n');
  }
  return '';
}

function timeOf(v: unknown): number | undefined {
  if (typeof v !== 'string') return undefined;
  const ms = Date.parse(v);
  return Number.isFinite(ms) ? ms : undefined;
}

export class HelperTranscriptParser {
  private buffer = '';
  private discarding = false;
  private items: HelperTranscriptItem[] = [];
  private readonly toolIndex = new Map<string, HelperTranscriptItem>();
  private readonly seen = new Set<string>();
  private seq = 0;
  truncated = false;
  model: string | undefined;

  constructor(private readonly workspace: string) {}

  push(chunk: string): void {
    this.buffer += chunk;
    let start = 0;
    for (;;) {
      const newline = this.buffer.indexOf('\n', start);
      if (newline < 0) break;
      const line = this.buffer.slice(start, newline);
      start = newline + 1;
      if (this.discarding) {
        this.discarding = false;
        continue;
      }
      this.parseLine(line);
    }
    this.buffer = this.buffer.slice(start);
    if (this.buffer.length > MAX_LINE_BYTES) {
      this.buffer = '';
      this.discarding = true;
    }
  }

  /** The file was truncated or replaced: forget everything, it is read again from its start */
  reset(): void {
    this.buffer = '';
    this.discarding = false;
    this.items = [];
    this.toolIndex.clear();
    this.seen.clear();
    this.truncated = false;
  }

  snapshot(): HelperTranscriptItem[] {
    return this.items.map((i) => ({ ...i }));
  }

  parseLine(line: string): void {
    try {
      const text = line.endsWith('\r') ? line.slice(0, -1) : line;
      if (text.length < 2 || text.charCodeAt(0) !== 123 ) return;
      if (text.startsWith('{"type":"api-request')) return;
      const o = asRecord(JSON.parse(text));
      if (!o || (o.type !== 'user' && o.type !== 'assistant') || o.isMeta === true) return;
      const uuid = asString(o.uuid);
      if (uuid !== undefined) {
        if (this.seen.has(uuid)) return;
        this.seen.add(uuid);
        if (this.seen.size > 2000) this.seen.delete(this.seen.values().next().value!);
      }
      const message = asRecord(o.message);
      const ts = timeOf(o.timestamp);
      const base = uuid ?? `l${++this.seq}`;
      if (o.type === 'assistant') this.assistant(message, base, ts);
      else this.user(message, base, ts);
    } catch {
      // not a line we understand
    }
  }

  private assistant(message: Record<string, unknown> | undefined, base: string, ts?: number) {
    const model = asString(message?.model);
    if (model !== undefined && model !== '<synthetic>') this.model = model;
    const content = message?.content;
    const words = replyText(content);
    if (words !== null) {
      this.add({ id: `${base}:t`, kind: 'text', text: clip(words, HELPER_TEXT_MAX), ...at(ts) });
    }
    if (!Array.isArray(content)) return;
    for (const block of content) {
      const b = asRecord(block);
      if (b?.type !== 'tool_use') continue;
      const id = asString(b.id) ?? `${base}:u${++this.seq}`;
      if (this.toolIndex.has(id)) continue;
      const name = asString(b.name) ?? 'tool';
      const input = asRecord(b.input) ?? {};
      const target = toolTarget(name, input, this.workspace);
      const item: HelperTranscriptItem = {
        id,
        kind: 'tool',
        text: name,
        tool: name,
        ...(target !== undefined ? { target: clip(target, MAX_TARGET) } : {}),
        status: 'running',
        ...at(ts),
      };
      this.toolIndex.set(id, item);
      this.add(item);
    }
  }

  private user(message: Record<string, unknown> | undefined, base: string, ts?: number) {
    const content = message?.content;
    if (Array.isArray(content)) {
      for (const block of content) {
        const b = asRecord(block);
        if (b?.type !== 'tool_result') continue;
        const item = this.toolIndex.get(asString(b.tool_use_id) ?? '');
        if (!item) continue;
        const isError = b.is_error === true;
        item.status = isError ? 'error' : 'ok';
        const out = outputTail(resultText(b.content));
        if (out !== '')
          item.output = out.length > HELPER_OUTPUT_MAX ? '…' + out.slice(-HELPER_OUTPUT_MAX) : out;
      }
    }
    const words = userWords(content);
    if (words !== null) {
      this.add({ id: `${base}:p`, kind: 'prompt', text: clip(words, HELPER_TEXT_MAX), ...at(ts) });
    }
  }

  private add(item: HelperTranscriptItem): void {
    this.items.push(item);
    if (this.items.length > HELPER_TRANSCRIPT_MAX_ITEMS) {
      const dropped = this.items.splice(0, this.items.length - HELPER_TRANSCRIPT_MAX_ITEMS);
      for (const d of dropped) if (d.kind === 'tool') this.toolIndex.delete(d.id);
      this.truncated = true;
    }
  }
}

const at = (ts: number | undefined): { ts?: number } => (ts !== undefined ? { ts } : {});
