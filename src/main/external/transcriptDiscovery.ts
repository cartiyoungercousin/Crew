import { open, readdir, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { comparablePath } from '@shared/paths';
import type { AgentEventPayloads } from '@shared/events';
import { DISCOVERY_RECENT_MS, MAX_DERIVED_NAME } from '@shared/external';
import { readBackgroundTasks, type BackgroundTask } from './backgroundTasks';
import { limitOf } from './transcriptParser';
import { checkTranscriptPath, projectDirMayHold } from './transcriptPath';

export const HEAD_BYTES = 48 * 1024;
export const TAIL_BYTES = 512 * 1024;
export const MAX_META_READS = 24;
export const MAX_PROJECT_DIRS = 600;
const MAX_LINE = 2 * 1024 * 1024;
// A tool call with no result for this long is "waiting" (a prompt, or a tool that runs long), not
// "working"
export const WAITING_AFTER_MS = 12_000;
/** A reply or tool result nobody has followed up for this long is a stalled turn, not a working one */
export const STALE_WORKING_MS = 2 * 60 * 1000;
export const ABANDONED_AFTER_MS = 10 * 60 * 1000;

export interface PendingTool {
  id: string;
  name: string;
  // Only short string values of: file_path, path, command, pattern, url, description,
  // subagent_type, name
  input: Record<string, string>;
}

export type Activity =
  | { state: 'working'; tool?: PendingTool }
  | { state: 'waiting'; tool: PendingTool }
  | { state: 'idle'; lastText?: string; ended?: TurnBroken };

/** The last turn did not finish: the user stopped it (Esc), or an error or a plan limit did */
export interface TurnBroken {
  reason: 'stopped' | 'error';
  // when the line that says so was written (ms since epoch); 0 = it does not say.
  at: number;
  message?: string;
  /** Set when it was a plan limit */
  limit?: AgentEventPayloads['usage_limit'];
}

export interface DiscoveredSubagent {
  // The Task / Agent tool call's id.
  id: string;
  agentType?: string;
  name?: string;
  description?: string;
  model?: string;
  startedAt?: number;
  // True when it was started in the background (`requestShape: "background"`).
  background?: boolean;
  parentAgentId?: string;
  agentId?: string;
  activity?: Activity;
}

export interface TeamMember {
  name: string;
  agentType?: string;
}

export interface TranscriptMeta {
  cwd: string | null;
  entrypoint: string | null;
  customTitle: string | null;
  aiTitle: string | null;
  firstPrompt: string | null;
}

export interface DiscoveredSession {
  sessionId: string;
  transcriptPath: string;
  cwd: string;
  mtimeMs: number;
  meta: TranscriptMeta;
  activity: Activity;
  subagents: DiscoveredSubagent[];
  background?: BackgroundTask[];
  team: TeamMember[];
  live?: boolean;
}

// What Claude Code's list of running sessions says about a session, as far as discovery uses it.
export type LiveHint = { status: 'busy' | 'shell' | 'idle' | 'waiting' };

export function withRegistryStatus(activity: Activity, live: LiveHint | undefined): Activity {
  if (live?.status === 'waiting' && activity.state === 'working' && activity.tool) {
    return { state: 'waiting', tool: activity.tool };
  }
  if (live?.status === 'idle' && activity.state === 'waiting') return { state: 'idle' };
  return activity;
}

const asRecord = (v: unknown): Record<string, unknown> | undefined =>
  typeof v === 'object' && v !== null && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : undefined;
const asString = (v: unknown): string | undefined =>
  typeof v === 'string' && v.trim() !== '' ? v : undefined;
const clip = (text: string, max: number) =>
  text.length > max ? text.slice(0, max - 1).trimEnd() + '…' : text;

/** Parse one JSONL line; anything that is not a JSON object is undefined. Never throws. */
function parseLine(line: string): Record<string, unknown> | undefined {
  if (line.length === 0 || line.length > MAX_LINE) return undefined;
  try {
    return asRecord(JSON.parse(line));
  } catch {
    return undefined;
  }
}

const SECRET_LIKE =
  /\b(?:sk-[A-Za-z0-9_-]{8,}|gh[pousr]_[A-Za-z0-9]{8,}|xox[a-z]-[A-Za-z0-9-]{8,}|AKIA[0-9A-Z]{8,}|eyJ[A-Za-z0-9_-]{10,}|[A-Za-z0-9+/_-]{32,})/g;
const WRAPPER_BLOCKS =
  /<(system-reminder|command-name|command-message|command-args|local-command-stdout|local-command-caveat|ide_[a-z_]+|user-prompt-submit-hook)\b[^>]*>[\s\S]*?<\/\1>/gi;

export function cleanPrompt(raw: string, max: number = MAX_DERIVED_NAME): string | null {
  let text = raw.replace(WRAPPER_BLOCKS, ' ');
  text = text.replace(/<\/?[a-z][a-z0-9_-]*[^>]*>/gi, ' '); // stray tags
  text = text.replace(SECRET_LIKE, '…');
  text = text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[`*_>#]+/g, ' ')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (text === '' || text.startsWith('/') || text.startsWith('[Request interrupted')) return null;
  const sentence = text.split(/(?<=[.!?])\s/)[0] ?? text;
  text = sentence.trim();
  if (text.length > max) {
    const cut = text.slice(0, max - 1);
    const space = cut.lastIndexOf(' ');
    text =
      (space >= Math.floor(max / 2) ? cut.slice(0, space) : cut).replace(/[\s,;:.-]+$/, '') + '…';
  }
  const letters = text.replace(/[^\p{L}\p{N}]/gu, '');
  if (letters.length < 2) return null;
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function userText(content: unknown): string | undefined {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return undefined;
  const parts: string[] = [];
  for (const block of content) {
    const b = asRecord(block);
    if (b?.type === 'text' && typeof b.text === 'string') parts.push(b.text);
    if (b?.type === 'tool_result') return undefined;
  }
  return parts.length > 0 ? parts.join('\n') : undefined;
}

export function promptText(content: unknown): string | null {
  const raw = userText(content);
  if (raw === undefined) return null;
  const text = raw
    .replace(WRAPPER_BLOCKS, ' ')
    .replace(/<\/?[a-z][a-z0-9_-]*[^>]*>/gi, ' ')
    .trim();
  if (text === '' || text.startsWith('/') || text.startsWith('[Request interrupted')) return null;
  return text;
}

export function replyText(content: unknown): string | null {
  if (typeof content === 'string') return content.trim() === '' ? null : content.trim();
  if (!Array.isArray(content)) return null;
  const parts: string[] = [];
  for (const block of content) {
    const b = asRecord(block);
    if (b?.type === 'text' && typeof b.text === 'string' && b.text.trim() !== '')
      parts.push(b.text.trim());
  }
  return parts.length > 0 ? parts.join('\n\n') : null;
}

/** Split bytes into complete lines */
export function linesOf(bytes: Buffer, startsMidFile: boolean, endsMidFile: boolean): string[] {
  const text = bytes.toString('utf8');
  const lines = text.split('\n');
  if (startsMidFile) lines.shift();
  if (endsMidFile) lines.pop();
  return lines.filter((l) => l !== '');
}

async function readRange(path: string, start: number, length: number): Promise<Buffer> {
  const handle = await open(path, 'r');
  try {
    const buffer = Buffer.alloc(length);
    let read = 0;
    while (read < length) {
      const { bytesRead } = await handle.read(buffer, read, length - read, start + read);
      if (bytesRead === 0) break;
      read += bytesRead;
    }
    return buffer.subarray(0, read);
  } finally {
    await handle.close();
  }
}

export async function readHeadAndTail(
  path: string,
  size: number,
): Promise<{ head: string[]; tail: string[] }> {
  const headLength = Math.min(size, HEAD_BYTES);
  const head = linesOf(await readRange(path, 0, headLength), false, headLength < size);
  if (size <= HEAD_BYTES) return { head, tail: head };
  const tailLength = Math.min(size, TAIL_BYTES);
  const tail = linesOf(
    await readRange(path, size - tailLength, tailLength),
    size > tailLength,
    false,
  );
  return { head, tail };
}

/** Pure: what the head and tail lines say about the session (see the header comment for the keys) */
export function extractMeta(head: readonly string[], tail: readonly string[]): TranscriptMeta {
  let cwd: string | null = null;
  let entrypoint: string | null = null;
  let firstPrompt: string | null = null;
  let customTitle: string | null = null;
  let aiTitle: string | null = null;
  for (const line of head) {
    const o = parseLine(line);
    if (!o) continue;
    cwd ??= asString(o.cwd) ?? null;
    entrypoint ??= asString(o.entrypoint) ?? null;
    if (firstPrompt === null && o.type === 'user' && o.isSidechain !== true && o.isMeta !== true) {
      const text = userText(asRecord(o.message)?.content);
      if (text !== undefined) firstPrompt = cleanPrompt(text);
    }
  }
  // The newest title wins: head first, then tail (a /rename later in the file overrides an earlier
  // one)
  for (const line of [...head, ...tail]) {
    if (!line.includes('-title"') && !line.includes('"agent-name"')) continue;
    const o = parseLine(line);
    if (!o) continue;
    if (o.type === 'custom-title') customTitle = titleOf(o.customTitle) ?? customTitle;
    else if (o.type === 'agent-name') customTitle = titleOf(o.agentName) ?? customTitle;
    else if (o.type === 'ai-title') aiTitle = titleOf(o.aiTitle) ?? aiTitle;
  }
  // The folder the session works in NOW: the newest cwd in the tail wins over the head's
  for (let i = tail.length - 1; i >= 0; i--) {
    const line = tail[i]!;
    if (!line.includes('"cwd"')) continue;
    const found = asString(parseLine(line)?.cwd);
    if (found) {
      cwd = found;
      break;
    }
  }
  return {
    cwd: cwd === null ? null : nativePath(cwd),
    entrypoint,
    customTitle,
    aiTitle,
    firstPrompt,
  };
}

// A Git Bash / MSYS path ("/c/Users/me/x") as the Windows path it is ("C:\Users\me\x"); anything
// else as it is
export function nativePath(path: string): string {
  if (process.platform !== 'win32') return path;
  const m = path.match(/^\/([a-zA-Z])(\/.*)?$/);
  if (!m) return path;
  return `${m[1]!.toUpperCase()}:${(m[2] ?? '/').replace(/\//g, '\\')}`;
}

function titleOf(v: unknown): string | undefined {
  const text = asString(v);
  if (text === undefined) return undefined;
  const clean = text.replace(SECRET_LIKE, '…').replace(/\s+/g, ' ').trim();
  return clean === '' ? undefined : clip(clean, 60);
}

const INPUT_KEYS = [
  'file_path',
  'path',
  'command',
  'pattern',
  'url',
  'description',
  'subagent_type',
  'name',
];

function shortInput(input: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  const record = asRecord(input);
  if (!record) return out;
  for (const key of INPUT_KEYS) {
    const v = record[key];
    if (typeof v === 'string' && v !== '') out[key] = clip(v.replace(/\s+/g, ' '), 300);
  }
  return out;
}

const END_REASONS = new Set(['end_turn', 'stop_sequence', 'max_tokens', 'refusal']);
const TURN_END_SUBTYPES = new Set(['turn_duration', 'stop_hook_summary']);
/** The output of a slash command or a `!` shell command typed at the prompt: no turn ran */
const LOCAL_OUTPUT = /^\s*<(local-command-stdout|local-command-stderr|bash-stdout|bash-stderr)>/;
const LOCAL_INPUT = /^\s*<(command-name|bash-input)>/;
const SUBAGENT_TOOLS = new Set(['Agent', 'Task']);

export function inferActivity(tail: readonly string[], ageMs: number, sidechain = false): Activity {
  // the CLI wrote its end-of-turn line (turn_duration, stop_hook_summary) after the newest reply
  let turnEnded = false;
  // a local command's output was skipped: the line that typed it is skipped as well
  let skipCommandLine = false;
  for (let i = tail.length - 1; i >= 0; i--) {
    const o = parseLine(tail[i] as string);
    if (!o) continue;
    if (o.isSidechain === true && !sidechain) continue;
    if (o.type === 'system') {
      if (typeof o.subtype === 'string' && TURN_END_SUBTYPES.has(o.subtype)) turnEnded = true;
      continue;
    }
    if (o.type !== 'user' && o.type !== 'assistant') continue;
    if (o.isMeta === true) continue;
    const message = asRecord(o.message);
    const content = message?.content;
    if (o.type === 'user') {
      const text = userText(content);
      if (text !== undefined && LOCAL_OUTPUT.test(text)) {
        skipCommandLine = true;
        continue;
      }
      if (text !== undefined && skipCommandLine && LOCAL_INPUT.test(text)) {
        skipCommandLine = false;
        continue;
      }
      if (text !== undefined && text.startsWith('[Request interrupted'))
        return { state: 'idle', ended: { reason: 'stopped', at: timeOf(o.timestamp) } };
      return ageMs < STALE_WORKING_MS ? { state: 'working' } : { state: 'idle' };
    }
    const blocks = Array.isArray(content) ? content : [];
    // the line Claude Code writes itself when a request failed for good (a warning about a limit is
    // not one)
    if (o.isApiErrorMessage === true) {
      const limit = limitOf(o);
      if (limit?.status !== 'warning') {
        const message = replyText(content);
        return {
          state: 'idle',
          ended: {
            reason: 'error',
            at: timeOf(o.timestamp),
            ...(message !== null ? { message: clip(message, 600) } : {}),
            ...(limit ? { limit } : {}),
          },
        };
      }
    }
    const toolUses = blocks
      .map(asRecord)
      .filter((b): b is Record<string, unknown> => b?.type === 'tool_use');
    const lastTool = toolUses[toolUses.length - 1];
    if (lastTool) {
      const tool: PendingTool = {
        id: asString(lastTool.id) ?? '',
        name: asString(lastTool.name) ?? 'tool',
        input: shortInput(lastTool.input),
      };
      if (ageMs >= ABANDONED_AFTER_MS) return { state: 'idle' };
      if (SUBAGENT_TOOLS.has(tool.name) || ageMs < WAITING_AFTER_MS)
        return { state: 'working', tool };
      return { state: 'waiting', tool };
    }
    const stop = asString(message?.stop_reason);
    if ((stop !== undefined && END_REASONS.has(stop)) || turnEnded) {
      const texts = blocks
        .map(asRecord)
        .filter(
          (b): b is Record<string, unknown> => b?.type === 'text' && typeof b.text === 'string',
        )
        .map((b) => b.text as string);
      const lastText = texts[texts.length - 1];
      return lastText !== undefined && lastText.trim() !== ''
        ? { state: 'idle', lastText: clip(lastText, 4000) }
        : { state: 'idle' };
    }
    return ageMs < STALE_WORKING_MS ? { state: 'working' } : { state: 'idle' };
  }
  return { state: 'idle' };
}

async function readSmallJson(
  path: string,
  maxBytes: number,
): Promise<Record<string, unknown> | undefined> {
  try {
    const size = (await stat(path)).size;
    if (size === 0 || size > maxBytes) return undefined;
    return asRecord(JSON.parse((await readRange(path, 0, size)).toString('utf8')));
  } catch {
    return undefined;
  }
}

export const SUBAGENT_STALE_MS = 24 * 60 * 60 * 1000;
const SUBAGENT_QUIET_MS = 30 * 60 * 1000;
const SUBAGENT_AWAKE_MS = 3 * 60 * 1000;
/** At most this many finished helpers' transcripts are scanned for running commands in one read */
const MAX_HELPER_SCANS = 60;
const SUBAGENT_TAIL_BYTES = 16 * 1024;
const MAX_HELPERS_LOOKED_AT = 200;
const MAX_HELPER_FILES = 2000;

async function endsInterrupted(path: string): Promise<boolean> {
  try {
    const size = (await stat(path)).size;
    const length = Math.min(size, SUBAGENT_TAIL_BYTES);
    const text = (await readRange(path, size - length, length)).toString('utf8');
    const last =
      text
        .split('\n')
        .filter((l) => l.trim() !== '')
        .pop() ?? '';
    return last.includes('[Request interrupted by user');
  } catch {
    return false;
  }
}

const activityCache = new Map<string, { mtimeMs: number; size: number; tail: string[] }>();
const MAX_ACTIVITY_CACHE = 256;

async function helperTailLines(
  path: string,
  own: { mtimeMs: number; size: number },
): Promise<string[] | undefined> {
  try {
    let cached = activityCache.get(path);
    if (!cached || cached.mtimeMs !== own.mtimeMs || cached.size !== own.size) {
      const length = Math.min(own.size, SUBAGENT_TAIL_BYTES);
      const tail = linesOf(
        await readRange(path, own.size - length, length),
        length < own.size,
        false,
      );
      cached = { mtimeMs: own.mtimeMs, size: own.size, tail };
      activityCache.delete(path);
      activityCache.set(path, cached);
      while (activityCache.size > MAX_ACTIVITY_CACHE) {
        const first = activityCache.keys().next().value;
        if (first === undefined) break;
        activityCache.delete(first);
      }
    }
    return cached.tail;
  } catch {
    return undefined;
  }
}

export const HELPER_ENDED_QUIET_MS = 3 * 60 * 1000;
export const HELPER_NO_LIFE_MS = 15 * 60 * 1000;
export const HELPER_ENDED_MAX_WAIT_MS = 30 * 60 * 1000;
const NOTICE_SLACK_MS = 15 * 1000;
/** Most notices and tool results remembered from the lead's tail */
const MAX_LEAD_SIGNALS = 2000;

// What the lead's own transcript says about its helpers: when each finished (ms since epoch, 0 = no
// timestamp).
export interface LeadSignals {
  notices: Map<string, number>;
  // Tool call ids whose real result (not the "launched" one) came back: a foreground helper that
  // returned
  returned: Map<string, number>;
}

const TERMINAL_STATUSES = new Set([
  'completed',
  'complete',
  'done',
  'finished',
  'success',
  'succeeded',
  'failed',
  'error',
  'errored',
  'killed',
  'stopped',
  'cancelled',
  'canceled',
  'aborted',
  'timeout',
  'timed_out',
]);

export function isTerminalStatus(status: string): boolean {
  return TERMINAL_STATUSES.has(status.trim().toLowerCase());
}

function timeOf(v: unknown): number {
  if (typeof v !== 'string') return 0;
  const t = Date.parse(v);
  return Number.isFinite(t) ? t : 0;
}

export function readLeadSignals(tail: readonly string[]): LeadSignals {
  const signals: LeadSignals = { notices: new Map(), returned: new Map() };
  for (const line of tail) {
    const hasNotice = line.includes('<task-id>');
    const hasResult = !hasNotice && line.includes('"tool_result"');
    if (!hasNotice && !hasResult) continue;
    const o = parseLine(line);
    if (!o) continue;
    const at = timeOf(o.timestamp) || timeOf(asRecord(o.attachment)?.timestamp);
    if (hasNotice) {
      let text: string | undefined;
      if (o.type === 'queue-operation') text = asString(o.content);
      else if (o.type === 'attachment') text = asString(asRecord(o.attachment)?.prompt);
      else if (o.type === 'user') text = userText(asRecord(o.message)?.content);
      if (text === undefined || !text.includes('<task-notification>')) continue;
      for (const block of text.split('</task-notification>')) {
        const status = block.match(/<status>\s*([^<\s]+)\s*<\/status>/)?.[1];
        if (status === undefined || !isTerminalStatus(status)) continue;
        for (const tag of ['task-id', 'tool-use-id']) {
          const id = block.match(new RegExp(`<${tag}>\\s*([^<\\s]+)\\s*</${tag}>`))?.[1];
          if (id !== undefined && signals.notices.size < MAX_LEAD_SIGNALS) {
            signals.notices.set(id, Math.max(signals.notices.get(id) ?? 0, at));
          }
        }
      }
    } else if (o.type === 'user') {
      const blocks = asRecord(o.message)?.content;
      if (!Array.isArray(blocks)) continue;
      const result = asRecord(o.toolUseResult);
      // the immediate answer of a background launch ("async_launched") says nothing about the
      // helper finishing.
      if (result?.isAsync === true || result?.status === 'async_launched') continue;
      for (const block of blocks) {
        const b = asRecord(block);
        const id = b?.type === 'tool_result' ? asString(b.tool_use_id) : undefined;
        if (id !== undefined && signals.returned.size < MAX_LEAD_SIGNALS)
          signals.returned.set(id, at);
      }
    }
  }
  return signals;
}

// How a helper's own transcript ends: the last conversational line, and when it was written (0 =
// unknown).
export interface HelperTailState {
  kind: 'ended' | 'tool' | 'mid' | 'none';
  at: number;
}

export function helperTailState(tail: readonly string[]): HelperTailState {
  for (let i = tail.length - 1; i >= 0; i--) {
    const o = parseLine(tail[i] as string);
    if (!o || (o.type !== 'user' && o.type !== 'assistant') || o.isMeta === true) continue;
    const at = timeOf(o.timestamp);
    const message = asRecord(o.message);
    const content = message?.content;
    if (o.type === 'user') {
      const text = userText(content);
      return { kind: text?.startsWith('[Request interrupted') ? 'ended' : 'mid', at };
    }
    const blocks = Array.isArray(content) ? content.map(asRecord) : [];
    if (blocks.some((b) => b?.type === 'tool_use')) return { kind: 'tool', at };
    const stop = asString(message?.stop_reason);
    return { kind: stop !== undefined && END_REASONS.has(stop) ? 'ended' : 'mid', at };
  }
  return { kind: 'none', at: 0 };
}

export function helperIsFinished(
  state: HelperTailState,
  lastWriteMs: number,
  now: number,
  ids: readonly string[],
  signals: LeadSignals | undefined,
): 'yes' | 'no' | 'ask-commands' {
  const lastLife = state.at > 0 ? Math.min(state.at, now) : lastWriteMs;
  if (signals) {
    for (const id of ids) {
      const told = signals.notices.get(id) ?? signals.returned.get(id);
      if (told !== undefined && (told === 0 || told + NOTICE_SLACK_MS >= lastLife)) return 'yes';
    }
  }
  const quiet = now - lastLife;
  if (state.kind === 'ended') {
    // A finished helper is woken again by a command of its own that reports back
    if (quiet >= HELPER_ENDED_MAX_WAIT_MS) return 'yes';
    return quiet >= HELPER_ENDED_QUIET_MS ? 'ask-commands' : 'no';
  }
  if (state.kind !== 'tool' && quiet >= HELPER_NO_LIFE_MS) return 'yes';
  return 'no';
}

export async function readSubagents(
  projectDir: string,
  sessionId: string,
  limit = 12,
  now = Date.now(),
  signals?: LeadSignals,
): Promise<DiscoveredSubagent[]> {
  const dir = join(projectDir, sessionId, 'subagents');
  let entries: string[];
  try {
    entries = await readdir(dir);
  } catch {
    return [];
  }
  // A helper is its `agent-<id>.meta.json` and its `agent-<id>.jsonl`
  const bases = new Set<string>();
  for (const n of entries) {
    const m = n.match(/^(agent-.+)\.(?:meta\.json|jsonl)$/);
    if (m?.[1] !== undefined) bases.add(m[1]);
  }
  let names = [...bases].slice(0, MAX_HELPER_FILES).map((b) => `${b}.meta.json`);
  if (names.length > MAX_HELPERS_LOOKED_AT) {
    // The directory lists names, not recency: choose the newest by their own transcripts, never by
    // the alphabet
    const timed: { name: string; t: number }[] = [];
    for (const name of names) {
      let t = 0;
      try {
        t = (await stat(join(dir, name.replace(/\.meta\.json$/, '.jsonl')))).mtimeMs;
      } catch {
        // no transcript of its own yet
      }
      timed.push({ name, t });
    }
    timed.sort((x, y) => y.t - x.t);
    names = timed.map((x) => x.name);
  }
  const found: { sub: DiscoveredSubagent; started: number; lastWrite: number }[] = [];
  let scanned = 0;
  for (const name of names.slice(0, MAX_HELPERS_LOOKED_AT)) {
    const metaPath = join(dir, name);
    let meta = await readSmallJson(metaPath, 16 * 1024);
    let metaTime: { birth: number; mtime: number } | null = null;
    try {
      const st = await stat(metaPath);
      metaTime = { birth: st.birthtimeMs, mtime: st.mtimeMs };
    } catch {
      // no meta file (yet): the helper's own transcript says it exists
    }
    const ownPath = join(dir, name.replace(/\.meta\.json$/, '.jsonl'));
    let hasOwn = false;
    let own: { mtimeMs: number; size: number; birthMs: number } | null = null;
    try {
      const st = await stat(ownPath);
      own = { mtimeMs: st.mtimeMs, size: st.size, birthMs: st.birthtimeMs };
      hasOwn = true;
    } catch {
      // no transcript of its own yet: the meta file's time stands
    }
    let started: number;
    let lastWrite: number;
    if (metaTime) {
      started = metaTime.birth > 0 ? Math.min(metaTime.birth, metaTime.mtime) : metaTime.mtime;
      lastWrite = metaTime.mtime;
    } else if (own) {
      started = own.birthMs > 0 ? Math.min(own.birthMs, own.mtimeMs) : own.mtimeMs;
      lastWrite = own.mtimeMs;
    } else {
      continue;
    }
    if (own) lastWrite = Math.max(lastWrite, own.mtimeMs);
    if (!meta) {
      if (!own || now - own.mtimeMs > SUBAGENT_AWAKE_MS) continue;
      meta = {};
    }
    const markedFinished = meta.finished === true;
    if (now - lastWrite > SUBAGENT_STALE_MS) continue;
    if (markedFinished) {
      // "finished" is the helper's answer
      if (!hasOwn) continue;
      if (now - lastWrite > SUBAGENT_AWAKE_MS) {
        if (scanned >= MAX_HELPER_SCANS) continue;
        scanned += 1;
        if ((await readBackgroundTasks(ownPath, now, 1, true)).length === 0) continue;
      }
    } else if (hasOwn && now - lastWrite > SUBAGENT_QUIET_MS && (await endsInterrupted(ownPath))) {
      continue;
    }
    const ownTail = own ? await helperTailLines(ownPath, own) : undefined;
    if (!markedFinished && own && ownTail) {
      // Not marked finished (a meta file never is, for a background helper): judge it by what was
      // observed
      const agentId = name.replace(/\.meta\.json$/, '').replace(/^agent-/, '');
      const toolUseId = asString(meta.toolUseId);
      const ids = toolUseId !== undefined ? [agentId, toolUseId] : [agentId];
      const verdict = helperIsFinished(helperTailState(ownTail), own.mtimeMs, now, ids, signals);
      if (verdict === 'yes') continue;
      if (verdict === 'ask-commands') {
        if (scanned >= MAX_HELPER_SCANS) continue;
        scanned += 1;
        if ((await readBackgroundTasks(ownPath, now, 1, true)).length === 0) continue;
      }
    }
    const agentType = asString(meta.agentType);
    const given = asString(meta.name);
    const description = asString(meta.description);
    const model = asString(meta.model);
    const parent = asString(meta.parentAgentId);
    const activity = ownTail
      ? inferActivity(ownTail, now - (own?.mtimeMs ?? now), true)
      : undefined;
    found.push({
      started,
      lastWrite,
      sub: {
        id: asString(meta.toolUseId) ?? name.replace(/\.meta\.json$/, ''),
        agentId: name.replace(/\.meta\.json$/, '').replace(/^agent-/, ''),
        ...(agentType !== undefined ? { agentType: clip(agentType, 80) } : {}),
        ...(given !== undefined ? { name: clip(given, 60) } : {}),
        ...(description !== undefined ? { description: clip(description, 200) } : {}),
        ...(model !== undefined ? { model: clip(model, 60) } : {}),
        ...(started > 0 ? { startedAt: Math.round(started) } : {}),
        ...(meta.requestShape === 'background' ? { background: true } : {}),
        ...(parent !== undefined ? { parentAgentId: clip(parent, 60) } : {}),
        ...(activity !== undefined ? { activity } : {}),
      },
    });
  }
  const idle = (f: { sub: DiscoveredSubagent }) => (f.sub.activity?.state === 'idle' ? 1 : 0);
  found.sort((x, y) => idle(x) - idle(y) || y.lastWrite - x.lastWrite || y.started - x.started);
  return found.slice(0, limit).map((f) => f.sub);
}

export async function readTeam(configDir: string, sessionId: string): Promise<TeamMember[]> {
  const file = join(configDir, 'teams', `session-${sessionId.slice(0, 8)}`, 'config.json');
  const json = await readSmallJson(file, 256 * 1024);
  const members = Array.isArray(json?.members) ? json.members : [];
  const out: TeamMember[] = [];
  for (const m of members.slice(0, 20)) {
    const r = asRecord(m);
    const name = asString(r?.name);
    if (name === undefined) continue;
    const agentType = asString(r?.agentType);
    out.push({
      name: clip(name, 60),
      ...(agentType !== undefined ? { agentType: clip(agentType, 60) } : {}),
    });
  }
  return out;
}

const MAX_QUIET_CHECKS = 30;

export async function latestHelperWrite(projectDir: string, sessionId: string): Promise<number> {
  const dir = join(projectDir, sessionId, 'subagents');
  let names: string[];
  try {
    names = (await readdir(dir)).filter((n) => n.startsWith('agent-') && n.endsWith('.jsonl'));
  } catch {
    return 0;
  }
  let newest = 0;
  for (const n of names.slice(0, 400)) {
    try {
      newest = Math.max(newest, (await stat(join(dir, n))).mtimeMs);
    } catch {
      // gone while we looked
    }
  }
  return newest;
}

function activeSince(
  now: number,
  leadMs: number,
  subagents: readonly DiscoveredSubagent[],
  background: readonly unknown[] | undefined,
): number {
  if (subagents.length > 0 || (background?.length ?? 0) > 0) return Math.max(leadMs, now);
  return leadMs;
}

export interface ScanOptions {
  // `<config>/projects`.
  root: string;
  /** `<config>`: where `teams/` lives */
  configDir: string;
  now: number;
  // Only sessions whose working folder is one of these or below one. null = any folder.
  folders: readonly string[] | null;
  recentMs?: number;
  /** Most sessions returned (the newest) */
  cap: number;
  isOwnSession?: (sessionId: string) => boolean;
  live?: ReadonlyMap<string, LiveHint>;
}

export function folderContains(folder: string, cwd: string): boolean {
  const base = comparablePath(folder);
  const key = comparablePath(cwd);
  return base !== '' && (key === base || key.startsWith(base + '/'));
}

export const NON_INTERACTIVE_ENTRYPOINTS: ReadonlySet<string> = new Set(['sdk-cli']);

export async function scanTranscripts(options: ScanOptions): Promise<DiscoveredSession[]> {
  const recent = options.recentMs ?? DISCOVERY_RECENT_MS;
  let dirs: string[];
  try {
    dirs = (await readdir(options.root, { withFileTypes: true }))
      .filter((d) => d.isDirectory())
      .map((d) => d.name);
  } catch {
    return [];
  }
  const wanted = options.folders;
  if (wanted !== null) dirs = dirs.filter((d) => wanted.some((f) => projectDirMayHold(d, f)));
  const candidates: {
    dir: string;
    file: string;
    path: string;
    mtimeMs: number;
    leadMs: number;
    live?: boolean;
  }[] = [];
  const quiet: { dir: string; file: string; path: string; mtimeMs: number }[] = [];
  for (const dir of dirs.slice(0, MAX_PROJECT_DIRS)) {
    let names: string[];
    try {
      names = (await readdir(join(options.root, dir))).filter((n) =>
        n.toLowerCase().endsWith('.jsonl'),
      );
    } catch {
      continue;
    }
    for (const file of names) {
      const path = join(options.root, dir, file);
      try {
        const st = await stat(path);
        const held = options.live?.has(file.replace(/\.jsonl$/i, '')) === true;
        if (st.isFile() && st.size > 0 && (held || options.now - st.mtimeMs <= recent)) {
          candidates.push({
            dir,
            file,
            path,
            mtimeMs: st.mtimeMs,
            leadMs: st.mtimeMs,
            ...(held ? { live: true } : {}),
          });
        } else if (st.isFile() && st.size > 0 && options.now - st.mtimeMs <= SUBAGENT_STALE_MS) {
          quiet.push({ dir, file, path, mtimeMs: st.mtimeMs });
        }
      } catch {
        // gone while we looked
      }
    }
  }
  // A lead that ended its turn and waits for its helpers writes nothing for as long as they work
  quiet.sort((a, b) => b.mtimeMs - a.mtimeMs);
  for (const q of quiet.slice(0, MAX_QUIET_CHECKS)) {
    const sessionId = q.file.replace(/\.jsonl$/i, '');
    const helperMs = await latestHelperWrite(join(options.root, q.dir), sessionId);
    if (helperMs > 0 && options.now - helperMs <= recent) {
      candidates.push({ ...q, mtimeMs: helperMs, leadMs: q.mtimeMs });
    }
  }
  // a session a Claude process holds comes first (it may be quiet for hours and still be running),
  // then the newest
  candidates.sort(
    (a, b) => Number(b.live === true) - Number(a.live === true) || b.mtimeMs - a.mtimeMs,
  );

  const found: DiscoveredSession[] = [];
  for (const c of candidates.slice(0, MAX_META_READS)) {
    if (found.length >= options.cap) break;
    const sessionId = c.file.replace(/\.jsonl$/i, '');
    if (options.isOwnSession?.(sessionId)) continue;
    const session = await describeFile(options, c.dir, sessionId, c.path, c.leadMs, c.mtimeMs);
    if (session) found.push(c.live ? { ...session, live: true } : session);
  }
  return found;
}

async function describeFile(
  options: ScanOptions,
  dir: string,
  sessionId: string,
  path: string,
  leadMs: number,
  mtimeMs: number,
): Promise<DiscoveredSession | null> {
  try {
    const size = (await stat(path)).size;
    const { head, tail } = await readHeadAndTail(path, size);
    const meta = extractMeta(head, tail);
    if (meta.cwd === null) return null;
    if (meta.entrypoint !== null && NON_INTERACTIVE_ENTRYPOINTS.has(meta.entrypoint)) return null;
    if (
      options.folders !== null &&
      !options.folders.some((f) => folderContains(f, meta.cwd as string))
    ) {
      return null;
    }
    const projectDir = join(options.root, dir);
    const subagents = await readSubagents(
      projectDir,
      sessionId,
      12,
      options.now,
      readLeadSignals(tail),
    );
    const background = await readBackgroundTasks(path, options.now);
    return {
      sessionId,
      transcriptPath: path,
      cwd: meta.cwd,
      mtimeMs: activeSince(options.now, mtimeMs, subagents, background),
      meta,
      activity: withRegistryStatus(
        inferActivity(tail, options.now - leadMs),
        options.live?.get(sessionId),
      ),
      subagents,
      background,
      team: await readTeam(options.configDir, sessionId),
    };
  } catch {
    return null;
  }
}

export async function refreshSession(
  options: Omit<ScanOptions, 'folders' | 'cap'>,
  previous: DiscoveredSession,
): Promise<DiscoveredSession | null> {
  try {
    const st = await stat(previous.transcriptPath);
    const dir = dirname(previous.transcriptPath);
    const { head, tail } = await readHeadAndTail(previous.transcriptPath, st.size);
    const meta = extractMeta(head, tail);
    const subagents = await readSubagents(
      dir,
      previous.sessionId,
      12,
      options.now,
      readLeadSignals(tail),
    );
    const background = await readBackgroundTasks(previous.transcriptPath, options.now);
    return {
      ...previous,
      mtimeMs: activeSince(options.now, st.mtimeMs, subagents, background),
      meta: { ...meta, cwd: meta.cwd ?? previous.cwd },
      activity: withRegistryStatus(
        inferActivity(tail, options.now - st.mtimeMs),
        options.live?.get(previous.sessionId),
      ),
      ...(options.live ? { live: options.live.has(previous.sessionId) } : {}),
      subagents,
      background,
      team: await readTeam(options.configDir, previous.sessionId),
    };
  } catch {
    return null;
  }
}

export async function describeTranscript(
  root: string,
  configDir: string,
  sessionId: string,
  path: string,
): Promise<{ meta: TranscriptMeta; team: TeamMember[] } | null> {
  const check = await checkTranscriptPath(path, root);
  if (!check.ok) return null;
  try {
    const size = (await stat(check.realPath)).size;
    const { head, tail } = await readHeadAndTail(check.realPath, size);
    return { meta: extractMeta(head, tail), team: await readTeam(configDir, sessionId) };
  } catch {
    return null;
  }
}
