import { MAX_TEST_COMMAND_LENGTH } from './testCommand';

const SAFE_WORD = /^[A-Za-z0-9_@%+=:,./-]+$/;
const MAX_WORDS = 24;

export const MAX_CHECK_COMMANDS_PER_ROOM = 20;
export const MAX_CHECK_ROOMS = 64;

export type ParsedCheckCommand =
  { ok: true; file: string; args: string[]; text: string } | { ok: false; error: string };

/** Split an allowed command into program + arguments, or say why it cannot run without a shell */
export function parseCheckCommand(command: string): ParsedCheckCommand {
  // A line break would be a second command in a shell: it is refused, not turned into a space
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(command)) {
    return { ok: false, error: 'The command has a control character or a line break.' };
  }
  const text = command.trim().replace(/\s+/g, ' ');
  if (text === '') return { ok: false, error: 'The command is empty.' };
  if (text.length > MAX_TEST_COMMAND_LENGTH)
    return { ok: false, error: 'The command is too long.' };
  const words = text.split(' ');
  if (words.length > MAX_WORDS) return { ok: false, error: 'The command has too many words.' };
  const bad = words.find((w) => !SAFE_WORD.test(w));
  if (bad !== undefined) {
    return {
      ok: false,
      error: `"${bad.slice(0, 40)}" has a character a Check cannot run without a shell. Use plain words (letters, digits and ./-_:=@+,%).`,
    };
  }
  const [file, ...args] = words as [string, ...string[]];
  if (file.startsWith('-'))
    return { ok: false, error: 'The command must start with a program name.' };
  return { ok: true, file, args, text };
}

const norm = (command: string) => command.trim().replace(/\s+/g, ' ');

/** The `workflows.checkCommands` map shape: { "<workspace folder>": ["<command>", ...] } */
export type CheckCommandMap = Record<string, string[]>;

const sameFolder = (a: string, b: string) =>
  a.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase() ===
  b.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();

/** the stored list for a workspace (exact folder, ignoring case and slash style) */
function storedFor(map: CheckCommandMap, workspace: string): string[] {
  for (const [folder, list] of Object.entries(map)) {
    if (sameFolder(folder, workspace)) return list;
  }
  return [];
}

export function allowedCheckCommands(
  settings: { checkCommands: CheckCommandMap; testCommand: string },
  workspace: string,
): string[] {
  const out: string[] = [];
  for (const c of [settings.testCommand, ...storedFor(settings.checkCommands, workspace)]) {
    const n = norm(c);
    if (n !== '' && !out.includes(n)) out.push(n);
  }
  return out;
}

export type ResolvedCheck = { ok: true; command: string } | { ok: false; error: string };

export function resolveCheckCommand(
  stepCommand: string,
  allowed: readonly string[],
  testCommand: string,
): ResolvedCheck {
  const wanted = norm(stepCommand);
  if (wanted === '') {
    const test = norm(testCommand);
    if (test === '') {
      return {
        ok: false,
        error: "This room has no test command set. Add one in the room's settings.",
      };
    }
    return { ok: true, command: test };
  }
  if (!allowed.includes(wanted)) {
    return { ok: false, error: `"${wanted}" is not in this room's allowed commands.` };
  }
  return { ok: true, command: wanted };
}

const isCommandList = (v: unknown): v is string[] =>
  Array.isArray(v) &&
  v.length <= MAX_CHECK_COMMANDS_PER_ROOM &&
  v.every(
    (c) =>
      typeof c === 'string' &&
      c.length <= MAX_TEST_COMMAND_LENGTH &&
      ![...c].some((ch) => ch.charCodeAt(0) < 32),
  );

export function isCheckCommandMap(v: unknown): v is CheckCommandMap {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return false;
  const entries = Object.entries(v);
  return (
    entries.length <= MAX_CHECK_ROOMS &&
    entries.every(([folder, list]) => folder !== '' && folder.length <= 1000 && isCommandList(list))
  );
}

export function tailOf(output: string, lines: number, maxChars = 16_000): string {
  // eslint-disable-next-line no-control-regex
  const clean = output.replace(/\u001b\[[0-9;?]*[ -/]*[@-~]/g, '').replace(/\r\n?/g, '\n');
  const all = clean.split('\n');
  while (all.length > 0 && all[all.length - 1] === '') all.pop();
  const text = all.slice(-lines).join('\n');
  return text.length > maxChars ? text.slice(text.length - maxChars) : text;
}

export function storedCheckCommands(map: CheckCommandMap, workspace: string): string[] {
  return [...storedFor(map, workspace)];
}

export function checkCommandProblem(existing: readonly string[], command: string): string | null {
  const parsed = parseCheckCommand(command);
  if (!parsed.ok) return parsed.error;
  if (existing.some((c) => norm(c) === parsed.text)) return 'That command is already allowed.';
  if (existing.length >= MAX_CHECK_COMMANDS_PER_ROOM) {
    return `A room can allow at most ${MAX_CHECK_COMMANDS_PER_ROOM} commands.`;
  }
  return null;
}

export function withCheckCommands(
  map: CheckCommandMap,
  workspace: string,
  list: readonly string[],
): CheckCommandMap {
  const cleaned = list.map(norm).filter((c, i, all) => c !== '' && all.indexOf(c) === i);
  const next: CheckCommandMap = {};
  let placed = false;
  for (const [folder, commands] of Object.entries(map)) {
    if (sameFolder(folder, workspace)) {
      if (cleaned.length > 0) next[folder] = cleaned;
      placed = true;
    } else next[folder] = [...commands];
  }
  if (!placed && cleaned.length > 0) next[workspace] = cleaned;
  return next;
}
